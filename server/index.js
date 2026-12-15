#!/usr/bin/env node
'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const PORT = Number(process.env.PORT || 4173);
const HOST = process.env.HOST || '127.0.0.1';
const ROOT = path.resolve(__dirname, '..');
const STATIC_ROOT = path.join(ROOT, 'v6');
const RUNTIME = path.resolve(process.env.MILAD_RUNTIME_DIR || path.join(ROOT, '.runtime'));
const DB_FILE = path.join(RUNTIME, 'v7-db.json');
const BACKUP_FILE = path.join(RUNTIME, 'v7-db.json.bak');
const AUDIT_FILE = path.join(RUNTIME, 'audit.jsonl');
const MAX_BODY = 2 * 1024 * 1024;
const SYNTHETIC_MODE = process.env.MILAD_V7_MODE === 'synthetic' && process.env.NODE_ENV === 'development';
const SYNTHETIC_TOKEN = process.env.MILAD_SYNTHETIC_TOKEN || '';
const REAL_TOKEN = process.env.MILAD_AUTH_TOKEN || '';
const OWNER_TOKEN = process.env.MILAD_OWNER_TOKEN || '';
let writeTail = Promise.resolve();

const SCHEMA = 'milad-v7-server/2';
const SCOPES = Object.freeze({ read: 'registry:read', write: 'registry:write', mission: 'missions:write', stop: 'gateway:stop' });

function now() { return new Date().toISOString(); }
function id(prefix) { return `${prefix}_${crypto.randomUUID()}`; }
function canonical(value) { return JSON.stringify(value); }
function sha(value) { return crypto.createHash('sha256').update(typeof value === 'string' ? value : canonical(value)).digest('hex'); }
function emptyDb() { return { schema: SCHEMA, revision: 0, projects: [], tasks: [], projectAliases: {}, missions: [], receipts: [], idempotency: {}, emergencyStop: false }; }
function normalizeDb(db) { if (!Array.isArray(db.tasks)) db.tasks = []; if (!db.projectAliases || typeof db.projectAliases !== 'object' || Array.isArray(db.projectAliases)) db.projectAliases = {}; return db; }
function error(code, message, status = 400, details = {}) { const e = new Error(message); e.code = code; e.status = status; e.details = details; return e; }
function apiError(res, e) { return json(res, e.status || 500, { error: e.code || 'internal_error', message: e.status ? e.message : 'Internal server error', ...(e.details || {}) }); }
function json(res, status, value, headers = {}) { const body = JSON.stringify(value); res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...headers }); res.end(body); }
function text(res, status, value, headers = {}) { res.writeHead(status, { 'content-type': 'text/plain; charset=utf-8', ...headers }); res.end(value); }
function audit(event, details = {}) { fs.mkdirSync(RUNTIME, { recursive: true }); fs.appendFileSync(AUDIT_FILE, JSON.stringify({ at: now(), event, ...details }) + '\n', { mode: 0o600 }); }
function atomicWrite(file, text) {
  fs.mkdirSync(RUNTIME, { recursive: true, mode: 0o700 });
  const tmp = `${file}.${process.pid}.${crypto.randomUUID()}.tmp`;
  const fd = fs.openSync(tmp, 'w', 0o600);
  try { fs.writeFileSync(fd, text, 'utf8'); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
  fs.renameSync(tmp, file);
}
function envelope(db) { return { schema: SCHEMA, checksum: sha(db), payload: db }; }
function validEnvelope(value) { return value && value.schema === SCHEMA && value.payload && value.checksum === sha(value.payload) && value.payload.schema === SCHEMA; }
function readEnvelope(file) { return JSON.parse(fs.readFileSync(file, 'utf8')); }
function loadDb() {
  if (!fs.existsSync(DB_FILE) && fs.existsSync(BACKUP_FILE)) {
    try { const backup = readEnvelope(BACKUP_FILE); if (!validEnvelope(backup)) throw new Error('invalid backup'); const db = normalizeDb(backup.payload); atomicWrite(DB_FILE, JSON.stringify(envelope(db), null, 2)); audit('storage.recovered_missing_primary', { revision: db.revision }); return { db, recovered: true }; } catch (_) { throw error('storage_corrupt', 'Primary registry is missing and its backup is unreadable; recovery is stopped.', 503); }
  }
  if (!fs.existsSync(DB_FILE)) { const db = emptyDb(); persistDb(db, false); return { db, recovered: false }; }
  try { const value = readEnvelope(DB_FILE); if (validEnvelope(value)) return { db: normalizeDb(value.payload), recovered: false }; } catch (_) {}
  try {
    const backup = readEnvelope(BACKUP_FILE);
    if (!validEnvelope(backup)) throw new Error('invalid backup');
    const db = normalizeDb(backup.payload);
    atomicWrite(DB_FILE, JSON.stringify(envelope(db), null, 2));
    audit('storage.recovered_from_backup', { revision: db.revision });
    return { db, recovered: true };
  } catch (_) {
    throw error('storage_corrupt', 'Persistent registry is unreadable; writes and reads are stopped until recovery.', 503);
  }
}
function persistDb(db, makeBackup = true) {
  const next = JSON.stringify(envelope(db), null, 2);
  if (makeBackup && fs.existsSync(DB_FILE)) {
    const previous = fs.readFileSync(DB_FILE);
    atomicWrite(BACKUP_FILE, previous);
  }
  atomicWrite(DB_FILE, next);
}
function withWriteLock(task) { const run = writeTail.then(task, task); writeTail = run.catch(() => undefined); return run; }
function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    let raw = ''; let size = 0; let ended = false;
    req.on('data', chunk => { size += chunk.length; if (size > MAX_BODY && !ended) { ended = true; reject(error('body_too_large', 'Request body exceeds the maximum size.', 413)); req.destroy(); } else if (!ended) raw += chunk; });
    req.on('end', () => { if (ended) return; try { resolve(raw ? JSON.parse(raw) : {}); } catch (_) { reject(error('invalid_json', 'Request body must be valid JSON.', 400)); } });
    req.on('error', e => { if (!ended) reject(e); });
  });
}
function safePath(urlPath) { const decoded = decodeURIComponent(urlPath.split('?')[0]); const rel = decoded === '/' ? 'index.html' : decoded.replace(/^\/+/, ''); const target = path.resolve(STATIC_ROOT, rel); return target.startsWith(STATIC_ROOT + path.sep) ? target : null; }
function serveStatic(req, res) {
  const target = safePath(req.url || '/'); if (!target) return text(res, 400, 'bad path');
  fs.stat(target, (err, stat) => { if (err || !stat.isFile()) return text(res, 404, 'not found'); const ext = path.extname(target).toLowerCase(); const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.png': 'image/png', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.mp4': 'video/mp4', '.webm': 'video/webm', '.ttf': 'font/ttf' }; res.writeHead(200, { 'content-type': types[ext] || 'application/octet-stream' }); fs.createReadStream(target).pipe(res); });
}
function secureEqual(a, b) { const aa = Buffer.from(a || ''); const bb = Buffer.from(b || ''); return aa.length === bb.length && aa.length > 0 && crypto.timingSafeEqual(aa, bb); }
function bearer(req) { const raw = req.headers.authorization || ''; return raw.startsWith('Bearer ') ? raw.slice(7) : ''; }
function authenticate(req, res) {
  if (req.url.startsWith('/api/v1/openapi.json') || req.url.startsWith('/api/v1/health')) return { id: 'anonymous', role: 'anonymous', scopes: [] };
  const token = bearer(req);
  if (SYNTHETIC_MODE && SYNTHETIC_TOKEN && secureEqual(token, SYNTHETIC_TOKEN)) return { id: 'synthetic-tester', role: 'synthetic-tester', scopes: [SCOPES.read, SCOPES.write, SCOPES.mission, SCOPES.stop], synthetic: true };
  if (!SYNTHETIC_MODE && OWNER_TOKEN && secureEqual(token, OWNER_TOKEN)) return { id: 'configured-owner', role: 'owner', scopes: [SCOPES.read, SCOPES.write, SCOPES.mission, SCOPES.stop], synthetic: false };
  if (!SYNTHETIC_MODE && REAL_TOKEN && secureEqual(token, REAL_TOKEN)) return { id: 'configured-service', role: 'service', scopes: [SCOPES.read, SCOPES.write, SCOPES.mission], synthetic: false };
  json(res, 401, { error: 'unauthorized', message: 'A configured authorization token is required.' }); return null;
}
function requireScope(user, scope) { if (!user || !user.scopes.includes(scope)) throw error('forbidden', `Required scope: ${scope}`, 403); }
function requireIdempotency(req) { const key = String(req.headers['idempotency-key'] || ''); if (!/^[A-Za-z0-9][A-Za-z0-9._:-]{7,127}$/.test(key)) throw error('invalid_idempotency_key', 'A valid Idempotency-Key (8-128 safe characters) is required.', 400); return key; }
function expectedRevision(input, db) { if (!Object.prototype.hasOwnProperty.call(input, 'expectedRevision') || !Number.isInteger(input.expectedRevision) || input.expectedRevision !== db.revision) throw error('stale_revision', 'expectedRevision does not match the current server revision.', 409, { currentRevision: db.revision }); }
function stringField(input, name, max, required = false) { if (input[name] == null && !required) return null; if (typeof input[name] !== 'string' || !input[name].trim() || input[name].length > max) throw error('invalid_field', `${name} must be a non-empty string of at most ${max} characters.`, 422); return input[name].trim(); }
function safeId(value, name) { if (value == null) return null; if (typeof value !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9_-]{0,79}$/.test(value)) throw error('invalid_id', `${name} has an invalid format.`, 422); return value; }
function uniqueId(db, value, collection, name) { const existing = db[collection].some(x => x.id === value); if (existing) throw error('duplicate_id', `${name} already exists.`, 409); }
function validateAttachments(value) { if (value == null) return []; if (!Array.isArray(value) || value.length > 20) throw error('invalid_attachments', 'attachments must be an array of at most 20 metadata objects.', 422); return value.map((a, i) => { if (!a || typeof a !== 'object' || typeof a.name !== 'string' || !/^[^\\/]{1,255}$/.test(a.name) || a.name === '.' || a.name === '..' || !Number.isSafeInteger(a.size) || a.size < 0 || a.size > 25 * 1024 * 1024 || (a.type != null && (typeof a.type !== 'string' || a.type.length > 127)) || (a.sha256 != null && !/^[a-f0-9]{64}$/.test(a.sha256))) throw error('invalid_attachment_metadata', `attachments[${i}] is invalid.`, 422); return { name: a.name, size: a.size, type: a.type || 'application/octet-stream', ...(a.sha256 ? { sha256: a.sha256 } : {}) }; }); }
function validateList(value, name, max) { if (value == null) return []; if (!Array.isArray(value) || value.length > max || value.some(x => typeof x !== 'string' || x.length > 200)) throw error('invalid_list', `${name} must be an array of short strings.`, 422); return [...new Set(value.map(x => x.trim()).filter(Boolean))]; }
function idempotent(db, key, input) { const hash = sha(input); const old = db.idempotency[key]; if (!old) return null; if (old.payloadHash !== hash) throw error('idempotency_conflict', 'The same idempotency key was used with a different payload.', 409); return { ...old.response, replayed: true }; }
function saveIdempotency(db, key, input, response) { db.idempotency[key] = { payloadHash: sha(input), response, savedAt: now() }; }
function receipt(db, operation, payload, status) { const r = { id: id('rcpt'), operationId: operation.id, operation, status, payloadHash: sha(payload), createdAt: now(), revision: db.revision }; db.receipts.push(r); return r; }
function validateProjectInput(input, db) { const title = stringField(input, 'title', 200, true); const projectId = safeId(input.id, 'id') || id('prj'); uniqueId(db, projectId, 'projects', 'project id'); return { title, id: projectId, kind: stringField(input, 'kind', 80) || 'project', specialtyId: stringField(input, 'specialtyId', 80) || 'tech', status: stringField(input, 'status', 40) || 'idea' }; }
function validateTaskInput(input, db) {
  const title = stringField(input, 'title', 300, true);
  const taskId = safeId(input.id, 'id') || id('tsk'); uniqueId(db, taskId, 'tasks', 'task id');
  const requestedProjectId = safeId(input.projectId, 'projectId');
  const projectId = requestedProjectId && (db.projects.some(p => p.id === requestedProjectId) ? requestedProjectId : db.projectAliases[requestedProjectId] || null);
  if (requestedProjectId && !projectId) throw error('project_reconciliation_required', 'projectId is not in the canonical registry; create an explicit project alias before syncing this task.', 409, { localProjectId: requestedProjectId });
  if (projectId && !db.projects.some(p => p.id === projectId)) throw error('project_not_found', 'The reconciled projectId does not reference an existing project.', 422);
  const sourceProjectId = safeId(input.sourceProjectId, 'sourceProjectId');
  if (sourceProjectId && (sourceProjectId === projectId || db.projectAliases[sourceProjectId] !== projectId)) throw error('project_reconciliation_required', 'sourceProjectId must have an explicit alias to the canonical projectId.', 409, { localProjectId: sourceProjectId });
  const priority = stringField(input, 'priority', 20) || 'normal';
  if (!['low', 'normal', 'high', 'urgent'].includes(priority)) throw error('invalid_priority', 'priority is invalid.', 422);
  const source = stringField(input, 'source', 40) || 'quick_capture';
  if (!['calendar', 'quick_capture'].includes(source)) throw error('invalid_source', 'source must be calendar or quick_capture.', 422);
  const dueDate = input.dueDate == null ? null : stringField(input, 'dueDate', 40);
  if (dueDate && !/^\d{4}-\d{2}-\d{2}$/.test(dueDate)) throw error('invalid_due_date', 'dueDate must be YYYY-MM-DD.', 422);
  const kind = stringField(input, 'kind', 20) || 'task';
  if (!['task', 'note', 'event'].includes(kind)) throw error('invalid_kind', 'kind is invalid.', 422);
  const status = stringField(input, 'status', 20) || 'draft';
  if (!['draft', 'referred', 'accepted', 'assigned', 'progress', 'done', 'blocked', 'cancelled'].includes(status)) throw error('invalid_status', 'status is invalid.', 422);
  return { id: taskId, title, projectId, sourceProjectId: sourceProjectId || (requestedProjectId && requestedProjectId !== projectId ? requestedProjectId : null), kind, category: stringField(input, 'category', 80) || 'general', priority, responsibleAgent: stringField(input, 'responsibleAgent', 80), source, dueDate, attachments: validateAttachments(input.attachments), notes: stringField(input, 'notes', 2000) || '', status };
}
function validateMissionInput(input, db) { const title = stringField(input, 'title', 500, true); const projectId = safeId(input.projectId, 'projectId'); if (projectId && !db.projects.some(p => p.id === projectId)) throw error('project_not_found', 'projectId must reference an existing project.', 422); const missionId = safeId(input.id, 'id') || id('msn'); uniqueId(db, missionId, 'missions', 'mission id'); return { id: missionId, projectId, taskId: safeId(input.taskId, 'taskId'), title, destinationAgent: stringField(input, 'destinationAgent', 100) || 'manual', skill: stringField(input, 'skill', 120) || 'unselected', workflow: stringField(input, 'workflow', 80) || 'prepare_only', deliverables: validateList(input.deliverables, 'deliverables', 20), attachments: validateAttachments(input.attachments), referenceUrls: validateList(input.referenceUrls, 'referenceUrls', 20), engineeringPrompt: stringField(input, 'engineeringPrompt', 10000) || '' }; }

async function api(req, res) {
  const url = new URL(req.url, `http://${HOST}:${PORT}`); const p = url.pathname;
  if (p === '/api/v1/openapi.json' && req.method === 'GET') return json(res, 200, openapi);
  if (p === '/api/v1/health' && req.method === 'GET') { try { const x = loadDb(); return json(res, 200, { ok: true, schema: x.db.schema, revision: x.db.revision, emergencyStop: x.db.emergencyStop, storageRecovered: x.recovered, serverTime: now() }); } catch (e) { return apiError(res, e); } }
  if (p === '/api/v1/auth/session' && req.method === 'POST') { if (!SYNTHETIC_MODE || !SYNTHETIC_TOKEN) throw error('auth_not_configured', 'Synthetic sessions are disabled. Configure explicit development mode for tests.', 503); const input = await readJsonBody(req); if (input.purpose !== 'automated-test' || req.headers['x-milad-synthetic'] !== '1') throw error('synthetic_auth_proof_required', 'Synthetic authentication requires an explicit test proof header and purpose.', 401); return json(res, 200, { token: SYNTHETIC_TOKEN, user: { id: 'synthetic-tester', role: 'synthetic-tester', scopes: [SCOPES.read, SCOPES.write, SCOPES.mission, SCOPES.stop] }, expiresIn: 900, synthetic: true }); }
  const user = authenticate(req, res); if (!user) return;
  if (req.method === 'GET' && (p === '/api/v1/projects' || p === '/api/v1/tasks' || p === '/api/v1/missions')) { requireScope(user, SCOPES.read); const x = loadDb(); if (p.endsWith('projects')) return json(res, 200, { revision: x.db.revision, projects: x.db.projects, projectAliases: x.db.projectAliases }); if (p.endsWith('tasks')) return json(res, 200, { revision: x.db.revision, tasks: x.db.tasks }); return json(res, 200, { revision: x.db.revision, missions: x.db.missions, receipts: x.db.receipts.slice(-50) }); }
  if (req.method === 'GET' && /^\/api\/v1\/missions\/[A-Za-z0-9_-]+$/.test(p)) { requireScope(user, SCOPES.read); const x = loadDb(); const m = x.db.missions.find(v => v.id === p.split('/').pop()); if (!m) throw error('not_found', 'Mission not found.', 404); return json(res, 200, { mission: m, receipts: x.db.receipts.filter(r => r.operationId === m.operationId) }); }
  if (req.method === 'POST' && (p === '/api/v1/projects' || p === '/api/v1/tasks' || p === '/api/v1/missions' || p === '/api/v1/project-aliases' || p === '/api/v1/gateway/emergency-stop')) {
    return withWriteLock(async () => { requireScope(user, p.includes('emergency-stop') ? SCOPES.stop : p.endsWith('/missions') ? SCOPES.mission : SCOPES.write); const input = await readJsonBody(req); const key = requireIdempotency(req); const x = loadDb(); const replay = idempotent(x.db, key, input); if (replay) return json(res, 200, replay); expectedRevision(input, x.db);
      if (p === '/api/v1/gateway/emergency-stop') { x.db.emergencyStop = true; x.db.revision += 1; const r = receipt(x.db, { id: id('op'), type: 'gateway.emergency-stop' }, { emergencyStop: true }, 'completed'); const response = { emergencyStop: true, receipt: r, revision: x.db.revision }; saveIdempotency(x.db, key, input, response); audit('gateway.emergency_stop', { actor: user.id, receiptId: r.id }); persistDb(x.db); return json(res, 200, response); }
      if (x.db.emergencyStop) throw error('emergency_stop', 'Gateway emergency stop is active.', 423);
      if (p === '/api/v1/project-aliases') {
        const localProjectId = safeId(input.localProjectId, 'localProjectId'); const projectId = safeId(input.projectId, 'projectId');
        if (!localProjectId || !projectId) throw error('invalid_project_alias', 'localProjectId and projectId are required.', 422);
        if (!x.db.projects.some(project => project.id === projectId)) throw error('project_not_found', 'The canonical project must exist before reconciliation.', 422);
        const current = x.db.projectAliases[localProjectId];
        if (current && current !== projectId) throw error('project_alias_conflict', 'This local project ID is already mapped; explicit review is required.', 409, { currentProjectId: current });
        if (current === projectId) return json(res, 200, { localProjectId, projectId, revision: x.db.revision, unchanged: true });
        x.db.projectAliases[localProjectId] = projectId; x.db.revision += 1;
        const r = receipt(x.db, { id: id('op'), type: 'project.reconcile' }, { localProjectId, projectId }, 'completed');
        const response = { localProjectId, projectId, receipt: r, revision: x.db.revision }; saveIdempotency(x.db, key, input, response);
        audit('project.reconciled', { actor: user.id, localProjectId, projectId, receiptId: r.id }); persistDb(x.db); return json(res, 201, response);
      }
      if (p.endsWith('/projects')) { const v = validateProjectInput(input, x.db); const project = { ...v, source: 'v7-server', createdAt: now(), updatedAt: now() }; x.db.projects.push(project); x.db.revision += 1; const r = receipt(x.db, { id: id('op'), type: 'project.create' }, project, 'completed'); const response = { project, receipt: r, revision: x.db.revision }; saveIdempotency(x.db, key, input, response); audit('project.created', { actor: user.id, projectId: project.id, receiptId: r.id }); persistDb(x.db); return json(res, 201, response); }
      if (p.endsWith('/tasks')) { const v = validateTaskInput(input, x.db); const task = { ...v, revision: x.db.revision + 1, createdAt: now(), updatedAt: now() }; x.db.tasks.push(task); x.db.revision += 1; const r = receipt(x.db, { id: id('op'), type: 'task.create' }, task, 'completed'); const response = { task, receipt: r, revision: x.db.revision }; saveIdempotency(x.db, key, input, response); audit('task.created', { actor: user.id, taskId: task.id, source: task.source, receiptId: r.id }); persistDb(x.db); return json(res, 201, response); }
      const v = validateMissionInput(input, x.db); const operation = { id: id('op'), type: 'mission.prepare' }; const mission = { ...v, status: 'prepared', operationId: operation.id, createdAt: now(), updatedAt: now() }; x.db.missions.push(mission); x.db.revision += 1; const r = receipt(x.db, operation, mission, 'prepared'); const response = { mission, receipt: r, revision: x.db.revision }; saveIdempotency(x.db, key, input, response); audit('mission.prepared', { actor: user.id, missionId: mission.id, receiptId: r.id }); persistDb(x.db); return json(res, 201, response);
    });
  }
  throw error('not_found', 'Route not found.', 404);
}

const schema = { type: 'object', required: ['title', 'expectedRevision'], additionalProperties: true };
const errorResponses = { '400': { description: 'Invalid request or idempotency key' }, '401': { description: 'Unauthorized' }, '403': { description: 'Missing scope' }, '409': { description: 'Revision or idempotency conflict' }, '422': { description: 'Schema validation failed' }, '423': { description: 'Emergency stop active' }, '503': { description: 'Storage or authentication unavailable' } };
const openapi = { openapi: '3.0.3', info: { title: 'Milad Unified Workspace V7 API', version: '2.0.0', description: 'Fail-closed integration contract. Synthetic sessions exist only in explicit development mode.' }, servers: [{ url: '/' }], security: [{ bearerAuth: [] }], components: { securitySchemes: { bearerAuth: { type: 'http', scheme: 'bearer' } }, schemas: { ProjectCreate: { ...schema, properties: { title: { type: 'string', maxLength: 200 }, expectedRevision: { type: 'integer', minimum: 0 }, id: { type: 'string' }, kind: { type: 'string' }, specialtyId: { type: 'string' }, status: { type: 'string' } } }, MissionCreate: { ...schema, properties: { title: { type: 'string', maxLength: 500 }, projectId: { type: 'string' }, expectedRevision: { type: 'integer', minimum: 0 }, attachments: { type: 'array', maxItems: 20, items: { type: 'object', required: ['name', 'size'], properties: { name: { type: 'string', maxLength: 255 }, size: { type: 'integer', minimum: 0, maximum: 26214400 }, type: { type: 'string' }, sha256: { type: 'string', pattern: '^[a-f0-9]{64}$' } } } } } } } }, paths: { '/api/v1/health': { get: { security: [], responses: { '200': { description: 'Health', content: { 'application/json': {} } }, '503': errorResponses['503'] } } }, '/api/v1/auth/session': { post: { security: [], parameters: [{ in: 'header', name: 'X-Milad-Synthetic', required: true, schema: { type: 'string', enum: ['1'] } }], requestBody: { required: true, content: { 'application/json': { schema: { type: 'object', required: ['purpose'], properties: { purpose: { type: 'string', enum: ['automated-test'] } } } } } }, responses: { '200': { description: 'Explicit development-only synthetic session' }, '401': errorResponses['401'], '503': errorResponses['503'] } } }, '/api/v1/projects': { get: { responses: { '200': { description: 'Projects' }, '401': errorResponses['401'], '403': errorResponses['403'] } }, post: { parameters: [{ in: 'header', name: 'Idempotency-Key', required: true, schema: { type: 'string', minLength: 8, maxLength: 128 } }], requestBody: { required: true, content: { 'application/json': { schema: { $ref: '#/components/schemas/ProjectCreate' } } } }, responses: { '201': { description: 'Project plus receipt' }, ...errorResponses } } }, '/api/v1/missions': { get: { responses: { '200': { description: 'Missions and receipts' }, '401': errorResponses['401'], '403': errorResponses['403'] } }, post: { parameters: [{ in: 'header', name: 'Idempotency-Key', required: true, schema: { type: 'string', minLength: 8, maxLength: 128 } }], requestBody: { required: true, content: { 'application/json': { schema: { $ref: '#/components/schemas/MissionCreate' } } } }, responses: { '201': { description: 'Prepared mission plus receipt' }, ...errorResponses } } }, '/api/v1/missions/{id}': { get: { parameters: [{ in: 'path', name: 'id', required: true, schema: { type: 'string' } }], responses: { '200': { description: 'Mission and receipt' }, '401': errorResponses['401'], '404': { description: 'Not found' } } } }, '/api/v1/gateway/emergency-stop': { post: { parameters: [{ in: 'header', name: 'Idempotency-Key', required: true, schema: { type: 'string', minLength: 8, maxLength: 128 } }], requestBody: { required: true, content: { 'application/json': { schema } } }, responses: { '200': { description: 'Server enforced emergency stop' }, ...errorResponses } } } } };
openapi.components.securitySchemes.ownerBearer = { type: 'http', scheme: 'bearer', description: 'Explicit owner token required for emergency stop; service token is insufficient.' };
openapi.components.schemas.TaskCreate = { type: 'object', required: ['title', 'expectedRevision'], properties: { id: { type: 'string', pattern: '^[A-Za-z0-9][A-Za-z0-9_-]{0,79}$' }, title: { type: 'string', maxLength: 300 }, expectedRevision: { type: 'integer', minimum: 0 }, projectId: { type: 'string', nullable: true }, sourceProjectId: { type: 'string', nullable: true, description: 'Original local ID; accepted only when an explicit server alias maps it to projectId.' }, kind: { type: 'string', enum: ['task', 'note', 'event'] }, status: { type: 'string', enum: ['draft', 'referred', 'accepted', 'assigned', 'progress', 'done', 'blocked', 'cancelled'] }, category: { type: 'string', maxLength: 80 }, priority: { type: 'string', enum: ['low', 'normal', 'high', 'urgent'] }, responsibleAgent: { type: 'string', maxLength: 80, nullable: true }, source: { type: 'string', enum: ['calendar', 'quick_capture'] }, dueDate: { type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$', nullable: true }, attachments: { type: 'array', maxItems: 20, items: { type: 'object', required: ['name', 'size'], properties: { name: { type: 'string', maxLength: 255 }, size: { type: 'integer', minimum: 0, maximum: 26214400 }, type: { type: 'string' }, sha256: { type: 'string', pattern: '^[a-f0-9]{64}$' } } } }, notes: { type: 'string', maxLength: 2000, nullable: true } } };
openapi.paths['/api/v1/tasks'] = { get: { responses: { '200': { description: 'Persistent shared task registry' }, '401': errorResponses['401'], '403': errorResponses['403'] } }, post: { parameters: [{ in: 'header', name: 'Idempotency-Key', required: true, schema: { type: 'string', minLength: 8, maxLength: 128 } }], requestBody: { required: true, content: { 'application/json': { schema: { $ref: '#/components/schemas/TaskCreate' } } } }, responses: { '201': { description: 'Task plus receipt' }, ...errorResponses } } };
openapi.paths['/api/v1/project-aliases'] = { post: { parameters: [{ in: 'header', name: 'Idempotency-Key', required: true, schema: { type: 'string', minLength: 8, maxLength: 128 } }], requestBody: { required: true, content: { 'application/json': { schema: { type: 'object', required: ['localProjectId','projectId','expectedRevision'], properties: { localProjectId: { type: 'string' }, projectId: { type: 'string' }, expectedRevision: { type: 'integer', minimum: 0 } } } } } }, responses: { '201': { description: 'Explicit project ID reconciliation receipt' }, ...errorResponses } } };
openapi.paths['/api/v1/gateway/emergency-stop'].post.security = [{ ownerBearer: [] }];


function start() { const server = http.createServer((req, res) => { if ((req.url || '').startsWith('/api/')) return api(req, res).catch(e => apiError(res, e)); return serveStatic(req, res); }); server.listen(PORT, HOST, () => console.log(`Milad V7 server listening at http://${HOST}:${PORT}`)); return server; }
if (require.main === module) start();
module.exports = { start, loadDb, persistDb, emptyDb, openapi, RUNTIME, DB_FILE, BACKUP_FILE };
