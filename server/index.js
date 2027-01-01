#!/usr/bin/env node
'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { spawnSync } = require('child_process');
const Audio = require('./audio-intelligence');
const { createCoverArtApi } = require('./cover-art-api');
const { runAstraAudioAnalysis } = require('./openai-astra-audio');
const { createPersianMusicApi, catalogSnapshot: pimiCatalogSnapshot } = require('./persian-music-intelligence');
const { publicDemoDb } = require('./public-demo-data');
const News = require('./news-hub');

const PORT = Number(process.env.PORT || 4173);
const HOST = process.env.HOST || '127.0.0.1';
const ROOT = path.resolve(__dirname, '..');
const STATIC_ROOT = path.join(ROOT, 'v6');
const RUNTIME = path.resolve(process.env.MILAD_RUNTIME_DIR || path.join(ROOT, '.runtime'));
const DB_FILE = path.join(RUNTIME, 'v7-db.json');
const BACKUP_FILE = path.join(RUNTIME, 'v7-db.json.bak');
const AUDIT_FILE = path.join(RUNTIME, 'audit.jsonl');
const AUDIO_DIR = path.join(RUNTIME, 'audio-assets');
const COVER_DIR = path.join(RUNTIME, 'cover-assets');
const MAX_BODY = 2 * 1024 * 1024;
const SYNTHETIC_MODE = process.env.MILAD_V7_MODE === 'synthetic' && process.env.NODE_ENV === 'development';
const PUBLIC_DEMO_MODE = process.env.MILAD_V7_MODE === 'public-demo' && process.env.NODE_ENV === 'production';
const SYNTHETIC_TOKEN = process.env.MILAD_SYNTHETIC_TOKEN || '';
const REAL_TOKEN = process.env.MILAD_AUTH_TOKEN || '';
const OWNER_TOKEN = process.env.MILAD_OWNER_TOKEN || '';
let writeTail = Promise.resolve();

const SCHEMA = 'milad-v7-server/2';
const SCOPES = Object.freeze({ read: 'registry:read', write: 'registry:write', mission: 'missions:write', stop: 'gateway:stop', audio: 'audio:analyze', covers: 'music:covers' });

function now() { return new Date().toISOString(); }
function id(prefix) { return `${prefix}_${crypto.randomUUID()}`; }
function canonical(value) { return JSON.stringify(value); }
function sha(value) { return crypto.createHash('sha256').update(typeof value === 'string' ? value : canonical(value)).digest('hex'); }
function emptyDb() { return { schema: SCHEMA, revision: 0, projects: [], tasks: [], projectAliases: {}, missions: [], receipts: [], audioAssets: [], audioAnalyses: [], audioOperations: [], smartCoverPlans: [], coverAssets: [], coverCandidates: [], coverApplications: [], persianPreflights: [], persianEvaluations: [], pimiIdempotency: {}, idempotency: {}, taskUpdateIdempotency: {}, emergencyStop: false }; }
function normalizeDb(db) { if (!Array.isArray(db.tasks)) db.tasks = []; if (!Array.isArray(db.audioAssets)) db.audioAssets = []; if (!Array.isArray(db.audioAnalyses)) db.audioAnalyses = []; if (!Array.isArray(db.audioOperations)) db.audioOperations = []; if (!Array.isArray(db.smartCoverPlans)) db.smartCoverPlans = []; if (!Array.isArray(db.coverAssets)) db.coverAssets = []; if (!Array.isArray(db.coverCandidates)) db.coverCandidates = []; if (!Array.isArray(db.coverApplications)) db.coverApplications = []; if (!Array.isArray(db.persianPreflights)) db.persianPreflights = []; if (!Array.isArray(db.persianEvaluations)) db.persianEvaluations = []; if (!db.pimiIdempotency || typeof db.pimiIdempotency !== 'object' || Array.isArray(db.pimiIdempotency)) db.pimiIdempotency = {}; if (!db.projectAliases || typeof db.projectAliases !== 'object' || Array.isArray(db.projectAliases)) db.projectAliases = {}; if (!db.taskUpdateIdempotency || typeof db.taskUpdateIdempotency !== 'object' || Array.isArray(db.taskUpdateIdempotency)) db.taskUpdateIdempotency = {}; return db; }
function error(code, message, status = 400, details = {}) { const e = new Error(message); e.code = code; e.status = status; e.details = details; return e; }
function apiError(res, e) { return json(res, e.status || 500, { error: e.code || 'internal_error', message: e.status ? e.message : 'Internal server error', ...(e.details || {}) }); }
function json(res, status, value, headers = {}) { const body = JSON.stringify(value); res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...headers }); res.end(body); }
function text(res, status, value, headers = {}) { res.writeHead(status, { 'content-type': 'text/plain; charset=utf-8', ...headers }); res.end(value); }
function audit(event, details = {}) { fs.mkdirSync(RUNTIME, { recursive: true }); fs.appendFileSync(AUDIT_FILE, JSON.stringify({ at: now(), event, ...details }) + '\n', { mode: 0o600 }); }
function atomicWrite(file, text) {
  fs.mkdirSync(RUNTIME, { recursive: true, mode: 0o700 });
  const tmp = `${file}.${process.pid}.${crypto.randomUUID()}.tmp`;
  const fd = fs.openSync(tmp, 'w', 0o600);
  try {
    try { fs.writeFileSync(fd, text, 'utf8'); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
    fs.renameSync(tmp, file);
  } catch (err) {
    // Never leave a private partial registry behind after an interrupted write.
    try { fs.unlinkSync(tmp); } catch {}
    throw err;
  }
}
function envelope(db) { return { schema: SCHEMA, checksum: sha(db), payload: db }; }
function validEnvelope(value) { return value && value.schema === SCHEMA && value.payload && value.checksum === sha(value.payload) && value.payload.schema === SCHEMA; }
function readEnvelope(file) { return JSON.parse(fs.readFileSync(file, 'utf8')); }
let reconciled = false;
function loadDb() {
  const snapshot = readRegistry();
  if (PUBLIC_DEMO_MODE || (reconciled && !snapshot.recovered)) return snapshot;
  const { db } = snapshot;
  const unfinished = (db.studioEntries || []).filter(entry =>
    (entry.type === 'version' && entry.status === 'dispatching') ||
    (entry.type === 'render' && entry.status === 'rendering'));
  if (unfinished.length) {
    db.revision++;
    for (const entry of unfinished) {
      // An interrupted response may have been billed. Preserve the hold and
      // request identity. Only local film jobs may be explicitly rendered again.
      entry.status = entry.type === 'render' ? 'interrupted' : 'needs_review';
      entry.interruptedAt = now();
      if (entry.reservation) entry.reservation.state = 'needs_review';
      receipt(db, {id:entry.id,type:'studio.interrupted'}, {hash:entry.hash}, entry.status);
    }
    persistDb(db);
    audit('studio.interrupted', {count:unfinished.length,revision:db.revision});
  }
  reconciled = true;
  return snapshot;
}
function readRegistry() {
  if (PUBLIC_DEMO_MODE) return { db: publicDemoDb(), recovered: false };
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
  if (PUBLIC_DEMO_MODE) throw error('demo_read_only', 'The public demo never persists user data.', 405);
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
    req.setEncoding('utf8');req.on('data', chunk => { size += Buffer.byteLength(chunk); if (size > MAX_BODY && !ended) { ended = true; reject(error('body_too_large', 'Request body exceeds the maximum size.', 413)); req.destroy(); } else if (!ended) raw += chunk; });
    req.on('end', () => { if (ended) return; try { resolve(raw ? JSON.parse(raw) : {}); } catch (_) { reject(error('invalid_json', 'Request body must be valid JSON.', 400)); } });
    req.on('error', e => { if (!ended) reject(e); });
  });
}
function safePath(urlPath) {
  let decoded;
  try { decoded = decodeURIComponent(urlPath.split('?')[0]); } catch (_) { return null; }
  const rel = decoded === '/' ? 'index.html' : decoded.replace(/^\/+/, '');
  const target = path.resolve(STATIC_ROOT, rel);
  return target.startsWith(STATIC_ROOT + path.sep) ? target : null;
}
function applySecurityHeaders(res) {
  res.setHeader('x-content-type-options', 'nosniff');
  res.setHeader('referrer-policy', 'strict-origin-when-cross-origin');
  res.setHeader('permissions-policy', PUBLIC_DEMO_MODE ? 'camera=(), microphone=(), geolocation=()' : 'camera=(), microphone=(self), geolocation=()');
  if (PUBLIC_DEMO_MODE) res.setHeader('content-security-policy', "default-src 'self'; base-uri 'self'; object-src 'none'; form-action 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; media-src 'self' blob:; font-src 'self' data:; connect-src 'self'");
}
function servePublicDemoIndex(res, target) {
  fs.readFile(target, 'utf8', (err, html) => {
    if (err) return text(res, 404, 'not found', { 'cache-control': 'no-store' });
    const injected = html
      .replace('<head>', '<head>\n<script>window.__PORTAL_PUBLIC_DEMO__=true;</script>')
      .replace('<script src="assets/js/data.js"></script>', '<script src="assets/js/public-demo-data.js"></script>')
      .replace('<script defer src="assets/js/provider-tools.js"></script>', '')
      .replace('<link rel="stylesheet" href="assets/css/provider-tools.css">', '')
      .replace('<script src="assets/js/production-outputs.js"></script>', '')
      .replace('<script src="assets/js/accounting.js"></script>', '')
      .replace('<script src="assets/js/atelier-bridge.js"></script>', '')
      .replace('<link rel="stylesheet" href="assets/css/accounting.css">', '')
      .replace(/<a href="#\/accounting" data-v7-nav="accounting">.*?<\/a>/, '')
      .replace(/<a href="kami.html".*?<\/a>/, '')
      .replace(/<a href="team-chat.html".*?<\/a>/, '')
      .replace(/<a href="council.html".*?<\/a>/, '')
      .replaceAll('assets/brand/logo-256.png', 'assets/public-demo/portal-mark.svg')
      .replaceAll('assets/brand/logo.png', 'assets/public-demo/portal-mark.svg')
      .replace('<body class="route-home">', '<body class="route-home"><div class="public-demo-banner" role="status">دموی عمومی Portal V7 · همهٔ رکوردها ساختگی‌اند · تغییرات فقط در حافظهٔ موقت این صفحه می‌مانند · آپلود و تماس بیرونی غیرفعال است.</div>')
      .replace('پورتال ایده پردازی  برنامه‌ریزی مدیریت پروژه مالی میلاد سعادت', 'پورتال عمومی V7 — نسخهٔ نمایشی')
      .replace('مرکز فرماندهی شخصی میلاد سعادت', 'دموی عمومی پورتال')
      .replace('MILAD AI COMMAND PORTAL', 'PORTAL V7 PUBLIC DEMO')
      .replace('MILAD AI TEAM · نسخهٔ ۷٫۰ · integration candidate', 'PORTAL V7 · PUBLIC DEMO')
      .replaceAll('میلاد سعادت', 'نمونهٔ عمومی')
      .replaceAll('MILAD AI TEAM', 'PORTAL V7')
      .replaceAll('میلاد', 'نمونه');
    if (!injected.includes('assets/js/public-demo-data.js') || injected.includes('<script src="assets/js/data.js"></script>')) return text(res, 500, 'public demo shell is not safe', { 'cache-control': 'no-store' });
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
    res.end(injected);
  });
}
function publicDemoStaticAllowed(target) {
  const rel = path.relative(STATIC_ROOT, target).split(path.sep).join('/');
  const safeAssets = new Set([
    'assets/css/portal.css','assets/css/studio.css','assets/js/library.js','assets/js/listening.js','assets/js/folders.js','assets/public-demo/vinyl.webp','assets/css/ph.css','assets/fonts/Phosphor.woff2','assets/public-demo/sky.webp','assets/public-demo/folder-insert.webp',
    'assets/fonts/Vazirmatn.ttf',
    'assets/fonts/Orbitron.ttf',
    'assets/js/app.js',
    'assets/js/cover-art-lab.js',
    'assets/js/persian-music-intelligence.js',
    'assets/js/public-demo-data.js',
    'assets/public-demo/portal-mark.svg',
  ]);
  return rel === 'index.html' || rel === 'manus-routes.json' || safeAssets.has(rel);
}
function serveStatic(req, res) {
  const target = safePath(req.url || '/'); if (!target) return text(res, 400, 'bad path');
  if (PUBLIC_DEMO_MODE && !publicDemoStaticAllowed(target)) return text(res, 404, 'not found', { 'cache-control': 'no-store' });
  if (PUBLIC_DEMO_MODE && target === path.join(STATIC_ROOT, 'index.html')) return servePublicDemoIndex(res, target);
  const sendFile = file => fs.stat(file, (err, stat) => { if (err || !stat.isFile()) return text(res, 404, 'not found'); const ext = path.extname(file).toLowerCase(); const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.png': 'image/png', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.mp4': 'video/mp4', '.webm': 'video/webm', '.ttf': 'font/ttf', '.woff2':'font/woff2', '.mp3':'audio/mpeg' }; res.writeHead(200, { 'content-type': types[ext] || 'application/octet-stream', ...(PUBLIC_DEMO_MODE ? { 'cache-control': 'no-cache' } : {}) }); fs.createReadStream(file).pipe(res); });
  if (PUBLIC_DEMO_MODE) return fs.realpath(target, (err, realTarget) => { if (err || realTarget !== target) return text(res, 404, 'not found', { 'cache-control': 'no-store' }); return sendFile(realTarget); });
  return sendFile(target);
}
function secureEqual(a, b) { const aa = Buffer.from(a || ''); const bb = Buffer.from(b || ''); return aa.length === bb.length && aa.length > 0 && crypto.timingSafeEqual(aa, bb); }
function bearer(req) { const raw = req.headers.authorization || ''; return raw.startsWith('Bearer ') ? raw.slice(7) : ''; }
function authenticate(req, res) {
  if (req.url.startsWith('/api/v1/openapi.json') || req.url.startsWith('/api/v1/health')) return { id: 'anonymous', role: 'anonymous', scopes: [] };
  if (PUBLIC_DEMO_MODE) return { id: 'public-demo-visitor', role: 'public-demo', scopes: [SCOPES.read, SCOPES.audio, SCOPES.covers], synthetic: true };
  const token = bearer(req);
  if (!SYNTHETIC_MODE && session(req)) return {id:'configured-owner',role:'owner',scopes:Object.values(SCOPES),synthetic:false};
  if (SYNTHETIC_MODE && SYNTHETIC_TOKEN && secureEqual(token, SYNTHETIC_TOKEN)) return { id: 'synthetic-tester', role: 'synthetic-tester', scopes: [SCOPES.read, SCOPES.write, SCOPES.mission, SCOPES.stop, SCOPES.audio, SCOPES.covers], synthetic: true };
  if (!SYNTHETIC_MODE && OWNER_TOKEN && secureEqual(token, OWNER_TOKEN)) return { id: 'configured-owner', role: 'owner', scopes: [SCOPES.read, SCOPES.write, SCOPES.mission, SCOPES.stop, SCOPES.audio, SCOPES.covers], synthetic: false };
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
  if (!['draft', 'referred', 'accepted', 'assigned', 'progress', 'done', 'blocked', 'cancelled', 'archived'].includes(status)) throw error('invalid_status', 'status is invalid.', 422);
  return { id: taskId, title, projectId, sourceProjectId: sourceProjectId || (requestedProjectId && requestedProjectId !== projectId ? requestedProjectId : null), kind, category: stringField(input, 'category', 80) || 'general', priority, responsibleAgent: stringField(input, 'responsibleAgent', 80), source, dueDate, attachments: validateAttachments(input.attachments), notes: stringField(input, 'notes', 2000) || '', status };
}
function validateTaskPatch(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw error('invalid_request', 'Request body must be a JSON object.', 422);
  const allowed = new Set(['expectedRevision', 'status', 'responsibleAgent', 'title', 'category', 'priority', 'dueDate', 'notes']);
  const unknown = Object.keys(input).filter(key => !allowed.has(key));
  if (unknown.length) throw error('invalid_field', `Task update contains unsupported field(s): ${unknown.join(', ')}.`, 422);
  if (!Object.keys(input).some(key => key !== 'expectedRevision')) throw error('empty_patch', 'At least one task field must be supplied.', 422);
  const patch = {};
  if (Object.prototype.hasOwnProperty.call(input, 'status')) {
    const value = stringField(input, 'status', 20, true);
    if (!['draft', 'referred', 'accepted', 'assigned', 'progress', 'done', 'blocked', 'cancelled', 'archived'].includes(value)) throw error('invalid_status', 'status is invalid.', 422);
    patch.status = value;
  }
  if (Object.prototype.hasOwnProperty.call(input, 'responsibleAgent')) patch.responsibleAgent = stringField(input, 'responsibleAgent', 80);
  if (Object.prototype.hasOwnProperty.call(input, 'title')) patch.title = stringField(input, 'title', 300, true);
  if (Object.prototype.hasOwnProperty.call(input, 'category')) patch.category = stringField(input, 'category', 80, true);
  if (Object.prototype.hasOwnProperty.call(input, 'priority')) {
    const value = stringField(input, 'priority', 20, true);
    if (!['low', 'normal', 'high', 'urgent'].includes(value)) throw error('invalid_priority', 'priority is invalid.', 422);
    patch.priority = value;
  }
  if (Object.prototype.hasOwnProperty.call(input, 'dueDate')) {
    const value = input.dueDate == null ? null : stringField(input, 'dueDate', 40, true);
    if (value && !/^\d{4}-\d{2}-\d{2}$/.test(value)) throw error('invalid_due_date', 'dueDate must be YYYY-MM-DD.', 422);
    patch.dueDate = value;
  }
  if (Object.prototype.hasOwnProperty.call(input, 'notes')) patch.notes = stringField(input, 'notes', 2000) || '';
  return patch;
}
function validateMissionInput(input, db) { const title = stringField(input, 'title', 500, true); const projectId = safeId(input.projectId, 'projectId'); if (projectId && !db.projects.some(p => p.id === projectId)) throw error('project_not_found', 'projectId must reference an existing project.', 422); const missionId = safeId(input.id, 'id') || id('msn'); uniqueId(db, missionId, 'missions', 'mission id'); return { id: missionId, projectId, taskId: safeId(input.taskId, 'taskId'), title, destinationAgent: stringField(input, 'destinationAgent', 100) || 'manual', skill: stringField(input, 'skill', 120) || 'unselected', workflow: stringField(input, 'workflow', 80) || 'prepare_only', deliverables: validateList(input.deliverables, 'deliverables', 20), attachments: validateAttachments(input.attachments), referenceUrls: validateList(input.referenceUrls, 'referenceUrls', 20), engineeringPrompt: stringField(input, 'engineeringPrompt', 10000) || '' }; }

function audioFilename(req) {
  let value = String(req.headers['x-audio-filename'] || '');
  try { value = decodeURIComponent(value); } catch (_) { throw error('invalid_audio_filename', 'Audio filename header is not valid URL encoding.', 422); }
  return value;
}
function probeAudio(filePath) {
  const result = spawnSync('ffprobe', ['-v', 'error', '-select_streams', 'a:0', '-show_entries', 'stream=sample_rate,channels,bits_per_sample,bits_per_raw_sample:format=duration', '-of', 'json', filePath], { encoding: 'utf8', timeout: 8000, maxBuffer: 64 * 1024 });
  if (result.error || result.status !== 0) throw error('audio_decode_failed', 'The audio could not be decoded by the installed ffprobe; no analysis was created.', 422);
  let data; try { data = JSON.parse(result.stdout); } catch (_) { throw error('audio_probe_invalid', 'ffprobe returned invalid metadata.', 422); }
  const stream = (data.streams || [])[0]; const durationSec = Number(data.format?.duration || stream?.duration);
  const sampleRate = Number(stream?.sample_rate); const channels = Number(stream?.channels);
  const rawBits = Number(stream?.bits_per_raw_sample || stream?.bits_per_sample || 32);
  const bytesPerSample = rawBits === 16 ? 2 : 4;
  if (!Number.isFinite(durationSec) || durationSec <= 0 || !Number.isInteger(sampleRate) || !Number.isInteger(channels)) throw error('audio_probe_incomplete', 'Audio duration, sample rate, or channel count is unavailable.', 422);
  const segments = Audio.planSegments({ durationSec, sampleRate, channels, bytesPerSample });
  return { durationSec, sampleRate, channels, bytesPerSample, segments };
}
async function readAudioUpload(req) {
  const declared = Number(req.headers['content-length'] || 0);
  if (declared > Audio.LIMITS.uploadBytes) { req.resume(); throw error('audio_too_large', 'Audio file exceeds the 100 MiB upload limit.', 413, { maxBytes: Audio.LIMITS.uploadBytes }); }
  fs.mkdirSync(AUDIO_DIR, { recursive: true, mode: 0o700 }); fs.chmodSync(AUDIO_DIR, 0o700);
  const tempPath = path.join(AUDIO_DIR, `upload-${crypto.randomUUID()}.tmp`); const out = fs.createWriteStream(tempPath, { flags: 'wx', mode: 0o600 });
  let size = 0; const hash = crypto.createHash('sha256'); let oversized = false;
  try {
    for await (const chunk of req) {
      size += chunk.length;
      if (size > Audio.LIMITS.uploadBytes) { oversized = true; break; }
      hash.update(chunk);
      if (!out.write(chunk)) await require('node:events').once(out,'drain');
    }
    out.end(); await new Promise((resolve, reject) => { out.once('finish', resolve); out.once('error', reject); });
  } catch (e) { out.destroy(); try { fs.unlinkSync(tempPath); } catch (_) {} throw e; }
  if (oversized) { try { fs.unlinkSync(tempPath); } catch (_) {} throw error('audio_too_large', 'Audio file exceeds the 100 MiB upload limit.', 413, { maxBytes: Audio.LIMITS.uploadBytes }); }
  if (!size) { try { fs.unlinkSync(tempPath); } catch (_) {} throw error('audio_missing', 'A non-empty audio file is required.', 422); }
  const fd = await fs.promises.open(tempPath, 'r'); const header = Buffer.alloc(Math.min(64, size)); try { await fd.read(header, 0, header.length, 0); } finally { await fd.close(); }
  return { tempPath, size, sha256: hash.digest('hex'), header };
}
function checkAudioBinding(db, projectId, audioVersionId, kind = 'music') {
  const project = db.projects.find(x => x.id === projectId);
  if (!project) throw error('project_not_found', 'Audio projectId must reference the canonical shared registry.', 422);
  if (project.kind !== kind) throw error('project_kind_mismatch', 'The audio operation must match its project type.', 422);
  if (!audioVersionId) throw error('audio_version_required', 'A stable audioVersionId is required.', 422);
  return project;
}
const audioGrants = require('./miladpass')();
function audioProviderConfiguration(req) {
  return Audio.capabilitySnapshot({
    openAIKeyConfigured: !!process.env.MILAD_OPENAI_RESPONSES_API_KEY || audioGrants.has(session(req)),
    livePolicyEnabled: !fs.existsSync(path.join(RUNTIME,'reconcile-before-dispatch')) && process.env.MILAD_AUDIO_LIVE_APPROVED === 'true',
    sunoToolSchemaLoaded: false,
  });
}

async function createAudioAsset(req, res, user) {
  requireScope(user, SCOPES.audio);
  const projectId = safeId(req.headers['x-project-id'], 'projectId');
  const audioVersionId = safeId(req.headers['x-audio-version-id'], 'audioVersionId');
  const key = requireIdempotency(req);
  const filename = audioFilename(req);
  const kind = req.headers['x-audio-purpose'] === 'film_voice' ? 'film' : 'music';
  let storageConsentFilename = String(req.headers['x-audio-storage-consent-filename'] || '');
  try { storageConsentFilename = decodeURIComponent(storageConsentFilename); } catch (_) { throw error('audio_storage_consent_required', 'Storage-consent filename is not valid URL encoding.', 403); }
  const storageConsentAt = String(req.headers['x-audio-storage-consent-at'] || '');
  const storageConsentAtMs = Date.parse(storageConsentAt);
  const consentSize = Number(req.headers['x-audio-storage-consent-size-bytes']);
  if (req.headers['x-audio-local-consent'] !== 'yes' || req.headers['x-audio-storage-consent-project-id'] !== projectId || req.headers['x-audio-storage-consent-version-id'] !== audioVersionId || storageConsentFilename !== filename || !Number.isSafeInteger(consentSize) || consentSize < 0 || !Number.isFinite(storageConsentAtMs) || Math.abs(Date.now() - storageConsentAtMs) > 5 * 60 * 1000) throw error('audio_storage_consent_required', 'Recent storage consent must match this exact project, version, filename, and declared file size.', 403);
  const initial = loadDb().db; checkAudioBinding(initial, projectId, audioVersionId, kind);
  const upload = await readAudioUpload(req);
  try {
    const confirmedHash=req.headers['x-audio-storage-consent-sha256'];
    if((!SYNTHETIC_MODE||confirmedHash)&&confirmedHash!==upload.sha256)throw error('audio_storage_consent_mismatch','The recording has changed.',403);
    if (consentSize !== upload.size) throw error('audio_storage_consent_mismatch', 'Stored file size differs from the item covered by the storage consent.', 403);
    const claim = Audio.validateUpload({ filename, mimeType: req.headers['x-audio-mime-type'], size: upload.size, header: upload.header });
    const probe = probeAudio(upload.tempPath);
    const assetId = `aud_${sha(`${projectId}\n${audioVersionId}\n${upload.sha256}`).slice(0, 40)}`;
    const consent = { scope: 'portal_private_storage', confirmed: true, actorId: user.id, confirmedAt: storageConsentAt, receiptVersion: 'audio-storage-consent/1', projectId, audioVersionId, filename, sizeBytes: upload.size };
    const payload = { actor:user.id, projectId, audioVersionId, checksum: upload.sha256, size: upload.size, consentVersion: consent.receiptVersion };
    const result = await withWriteLock(async () => {
      const x = loadDb(); const replay = idempotent(x.db, key, payload); if (replay) return { response: replay, status: 200, replayed: true };
      expectedRevision({ expectedRevision: Number(req.headers['x-expected-revision']) }, x.db);
      checkAudioBinding(x.db, projectId, audioVersionId, kind);
      const previous = x.db.audioAssets.find(a => a.id === assetId);
      const asset = previous || { id: assetId, projectId, audioVersionId, sourceSha256: upload.sha256, sizeBytes: upload.size, filename: claim.filename, mimeType: claim.mimeType, container: claim.container, durationSec: probe.durationSec, sampleRate: probe.sampleRate, channels: probe.channels, segments: probe.segments, immutable: true, consent, createdAt: now() };
      if (!previous) {
        fs.mkdirSync(AUDIO_DIR, { recursive: true, mode: 0o700 }); fs.chmodSync(AUDIO_DIR, 0o700);
        const finalPath = path.join(AUDIO_DIR, `${upload.sha256}.blob`);
        if (!fs.existsSync(finalPath)) fs.renameSync(upload.tempPath, finalPath); else fs.unlinkSync(upload.tempPath);
        x.db.audioAssets.push(asset); x.db.revision += 1;
        const r = receipt(x.db, { id: id('op'), type: 'music.audio.asset.store' }, { assetId, projectId, audioVersionId, sourceSha256: upload.sha256, sizeBytes: upload.size }, 'completed');
        const response = { asset, receipt: r, revision: x.db.revision };
        saveIdempotency(x.db, key, payload, response); audit('music.audio.asset_stored', { actor: user.id, assetId, projectId, audioVersionId, sourceSha256: upload.sha256, sizeBytes: upload.size });
        persistDb(x.db); return { response, status: 201, replayed: false };
      }
      try { fs.unlinkSync(upload.tempPath); } catch (_) {}
      const response = { asset: previous, revision: x.db.revision, unchanged: true };
      saveIdempotency(x.db, key, payload, response); persistDb(x.db); return { response, status: 200, replayed: false };
    });
    return json(res, result.status, result.response);
  } catch (e) { try { fs.unlinkSync(upload.tempPath); } catch (_) {} throw e; }
}

function audioAssetById(db, assetId) {
  const asset = db.audioAssets.find(x => x.id === assetId);
  if (!asset) throw error('audio_asset_not_found', 'Audio asset was not found in the private registry.', 404);
  return asset;
}

async function createAudioAnalysis(req, res, user) {
  requireScope(user, SCOPES.audio);
  const input = await readJsonBody(req); const key = requireIdempotency(req);
  const projectId = safeId(input.projectId, 'projectId'); const audioVersionId = safeId(input.audioVersionId, 'audioVersionId'); const assetId = safeId(input.assetId, 'assetId');
  const mode = stringField(input, 'mode', 40, true);
  if (!['direct_astra', 'manual_work_codex', 'hybrid_astra_suno_dsp', 'mock'].includes(mode)) throw error('audio_mode_unsupported', 'Unsupported audio analysis mode.', 422);
  const bodyHash = { ...input, projectId, audioVersionId, assetId };
  let dispatch, providerKey;
  const prepared = await withWriteLock(async () => {
    const x = loadDb(); const replay = idempotent(x.db, key, bodyHash); if (replay) return { replay };
    expectedRevision(input, x.db);
    if (x.db.emergencyStop) throw error('emergency_stop', 'Gateway emergency stop is active.', 423);
    checkAudioBinding(x.db, projectId, audioVersionId);
    const asset = audioAssetById(x.db, assetId);
    if (asset.projectId !== projectId || asset.audioVersionId !== audioVersionId) throw error('audio_binding_mismatch', 'Audio asset does not belong to the requested project and version.', 409);
    if (!fs.existsSync(path.join(AUDIO_DIR, `${asset.sourceSha256}.blob`))) throw error('audio_missing', 'The original private audio file is not present; no analysis can be approved.', 409);
    if (mode === 'mock' && (!user.synthetic || input.testFixture !== true)) throw error('mock_provider_test_only', 'Mock audio analysis is restricted to explicitly labelled synthetic test requests.', 403);
    const operationId = safeId(input.operationId, 'operationId') || id('audioop');
    if (x.db.audioOperations.some(o => o.id === operationId)) throw error('audio_operation_exists', 'This operationId was already used; a second submission is blocked.', 409);
    const operation = { id: operationId, type: 'music.audio.analysis', mode, projectId, audioVersionId, assetId, sourceSha256: asset.sourceSha256, status: 'prepared', responsesRequestsUsed: 0, maxResponsesRequests: Math.max(1, asset.segments.length), generationRequestsUsed: 0, maxGenerationRequests: 0, createdAt: now(), actorId: user.id };
    if (mode === 'direct_astra') {
      if (input.modelId !== Audio.MODEL_ID) throw error('native_audio_model_unsupported', 'Native audio understanding is only enabled for GPT-6.3 Astra.', 422);
      if (user.synthetic || user.role !== 'owner') throw error('owner_scope_required', 'Live Astra analysis requires configured owner authorization.', 403);
      if (fs.existsSync(path.join(RUNTIME,'reconcile-before-dispatch')) || (!process.env.MILAD_OPENAI_RESPONSES_API_KEY && !audioGrants.has(session(req),projectId)) || process.env.MILAD_AUDIO_LIVE_APPROVED !== 'true') throw error('provider_not_configured', 'Direct Astra is blocked until a dedicated server credential and explicit server-side live policy are configured.', 503);
      const consent = input.consentReceipt || {};
      const externalAtMs = typeof consent.externalConfirmedAt === 'string' ? Date.parse(consent.externalConfirmedAt) : NaN;
      const paidAtMs = typeof consent.paidConfirmedAt === 'string' ? Date.parse(consent.paidConfirmedAt) : NaN;
      const consentBudget = consent.budget || {};
      const consentBound = consent.version === 'audio-third-party/1' && consent.projectId === projectId && consent.audioVersionId === audioVersionId && consent.assetId === assetId && consent.sourceSha256 === asset.sourceSha256;
      const budgetBound = consentBudget.inputTokens === input.budget?.inputTokens && consentBudget.outputTokens === input.budget?.outputTokens && consentBudget.maxCostUsd === input.budget?.maxCostUsd;
      const consentRecent = [externalAtMs, paidAtMs].every(t => Number.isFinite(t) && Math.abs(Date.now() - t) <= 5 * 60 * 1000);
      if (input.externalAudioConsent !== true || input.paidCallConsent !== true || input.consentVersion !== 'audio-third-party/1' || !consentBound || !budgetBound || !consentRecent) throw error('provider_consent_required', 'Two recent consent receipts must match the exact project, version, asset checksum, and request budget.', 403);
      if (!input.budget || !Number.isInteger(input.budget.inputTokens) || !Number.isInteger(input.budget.outputTokens) || !Number.isFinite(input.budget.maxCostUsd)) throw error('budget_required', 'Input-token, output-token, and maximum USD budgets are required.', 422);
      const rateDate = now().slice(0, 10);
      const maxOutputTokens = asset.segments.length * Audio.LIMITS.maxOutputTokens;
      const estimate = Audio.estimateTotalCostUsd({ durationSec: asset.durationSec, segmentCount: asset.segments.length, outputTokens: maxOutputTokens, rateDate });
      if (estimate.estimateStatus !== 'estimated' || estimate.estimatedTotalCostUsd == null) throw error('pricing_unavailable', 'A date-applicable rate card is unavailable; cost is unknown, not zero, so no provider request was dispatched.', 503, { rateDate, requestedModelId: Audio.MODEL_ID, estimatedTotalCostUsd: null });
      const maxTotalUsd = estimate.estimatedTotalCostUsd;
      if (input.budget.inputTokens < estimate.inputTokens || input.budget.outputTokens < maxOutputTokens || input.budget.maxCostUsd < maxTotalUsd) throw error('budget_exceeded', 'Approved budget is below the server-side conservative total token estimate.', 422, { inputTokensRequired: estimate.inputTokens, outputTokensRequired: maxOutputTokens, maxEstimatedCostUsd: maxTotalUsd, rateCardRevision: estimate.rateCardRevision, rateDate });
      operation.status = 'submitted'; operation.responsesRequestsUsed = 0; operation.modelId = Audio.MODEL_ID;
      operation.costEstimate = estimate;
      operation.reservedMaxCostUsd = input.budget.maxCostUsd;
      operation.costStatus = 'reserved_estimate_not_actual';
      operation.consentReceipt = { version: consent.version, actorId: user.id, projectId, audioVersionId, assetId, sourceSha256: asset.sourceSha256, externalConfirmedAt: consent.externalConfirmedAt, paidConfirmedAt: consent.paidConfirmedAt, allowExternalAudioTransfer: true, allowPaidInference: true, approvedMaxCostUsd: input.budget.maxCostUsd, budget: input.budget, estimate: { rateCardRevision: estimate.rateCardRevision, rateDate, inputTokens: estimate.inputTokens, outputTokens: estimate.outputTokens, estimatedTotalCostUsd: estimate.estimatedTotalCostUsd } };
      dispatch = { asset, operation, mode };
      // Keep the secret outside serializable operation and dispatch objects.
      providerKey = audioGrants.consume(session(req),projectId) || process.env.MILAD_OPENAI_RESPONSES_API_KEY;
      if (!providerKey) throw error('grant_expired','Audio authorization expired.',403);
    } else if (mode === 'mock') {
      operation.status = 'completed_mock'; operation.provider = 'deterministic-mock'; operation.responsesRequestsUsed = 0;
    } else if (mode === 'manual_work_codex') {
      operation.status = 'manual_required'; operation.reason = 'No authorized Work/Codex dispatch connector is available; a private Markdown/JSON handoff can be exported.';
    } else {
      operation.status = 'blocked_manual_required'; operation.reason = 'Suno MCP runtime tool schema is not loaded; hybrid dispatch is unavailable.';
    }
    x.db.audioOperations.push(operation); x.db.revision += 1;
    const operationReceipt = receipt(x.db, { id: operationId, type: operation.type }, { projectId, audioVersionId, assetId, sourceSha256: asset.sourceSha256, mode, status: operation.status, responsesRequestsUsed: operation.responsesRequestsUsed, maxResponsesRequests: operation.maxResponsesRequests }, operation.status);
    operation.receiptId = operationReceipt.id;
    let analysis = null;
    if (mode === 'mock') {
      const binding = { projectId, audioVersionId, assetId, sourceSha256: asset.sourceSha256, modelId: Audio.MODEL_ID, durationSec: asset.durationSec };
      const mock = Audio.buildMockResult(binding);
      analysis = { id: id('analysis'), ...binding, status: 'mock', provider: mock.provider, requestedModelId: mock.requestedModelId, effectiveModelId: mock.effectiveModelId, effectiveModelSource: mock.effectiveModelSource, runtimeStatus: mock.runtimeStatus, registrySchemaId: mock.registrySchemaId, registryRevision: mock.registryRevision, rateCardRevision: mock.rateCardRevision, provenance: mock.provenance, nativeListening: false, source: 'synthetic-fixture-only', summary: mock.summary, measurements: [], findings: [], schemaVersion: Audio.RESULT_SCHEMA, operationId, receiptId: operationReceipt.id, createdAt: now() };
      x.db.audioAnalyses.push(analysis);
    }
    const response = { operation, analysis, receipt: operationReceipt, revision: x.db.revision };
    saveIdempotency(x.db, key, bodyHash, response); audit('music.audio.analysis_prepared', { actor: user.id, operationId, mode, status: operation.status, projectId, audioVersionId, assetId, sourceSha256: asset.sourceSha256 });
    persistDb(x.db); return { response, replay: null };
  });
  if (prepared.replay) return json(res, 200, { ...prepared.replay, replayed: true });
  if (!dispatch) return json(res, 201, prepared.response);
  const storedPath = path.join(AUDIO_DIR, `${dispatch.asset.sourceSha256}.blob`);
  try {
    if (dispatch.asset.durationSec > Audio.LIMITS.secondsPerFile || dispatch.asset.segments.length !== 1 || dispatch.asset.segments[0].estimatedDecodedBytes > Audio.LIMITS.decodedBytesPerRequest) throw error('audio_segmentation_dispatch_unavailable', 'This recording requires segmented analysis; this provider adapter currently blocks dispatch rather than dropping timestamp offsets.', 422, { plannedSegments: dispatch.asset.segments.length });
    const binding = { projectId, audioVersionId, assetId, sourceSha256: dispatch.asset.sourceSha256, modelId: Audio.MODEL_ID, durationSec: dispatch.asset.durationSec };
    const result = await runAstraAudioAnalysis({ apiKey: providerKey, filePath: storedPath, mimeType: dispatch.asset.mimeType, filename: dispatch.asset.filename, binding });
    const completed = await withWriteLock(async () => {
      const x = loadDb(); const op = x.db.audioOperations.find(o => o.id === dispatch.operation.id);
      if (!op || op.status !== 'submitted') throw error('audio_operation_state_conflict', 'Operation state changed before the provider result was saved.', 409);
      op.status = 'completed'; op.responsesRequestsUsed = result.inferenceRequested ? 1 : 0; op.providerResponseId = result.providerResponseId; op.remoteFileId = result.remoteFileId; op.remoteCleanupComplete = result.cleanupComplete; op.completedAt = now();
      const analysis = { id: id('analysis'), ...result.analysis, status: 'verified', provider: 'openai-responses', nativeListening: true, nativeInputType: result.nativeInputType, operationId: op.id, receiptId: op.receiptId, createdAt: now(), remoteCleanupComplete: result.cleanupComplete };
      x.db.audioAnalyses.push(analysis); x.db.revision += 1;
      const r = receipt(x.db, { id: op.id, type: 'music.audio.analysis' }, { analysisId: analysis.id, sourceSha256: analysis.sourceSha256, providerResponseId: result.providerResponseId, nativeInputType: result.nativeInputType, responsesRequestsUsed: op.responsesRequestsUsed, remoteCleanupComplete: result.cleanupComplete }, 'completed');
      op.resultReceiptId = r.id; const response = { operation: op, analysis, receipt: r, revision: x.db.revision };
      const entry = x.db.idempotency[key]; if (entry) entry.response = response;
      audit('music.audio.analysis_completed', { actor: user.id, operationId: op.id, analysisId: analysis.id, modelId: analysis.modelId, nativeInputType: result.nativeInputType, responsesRequestsUsed: op.responsesRequestsUsed, sourceSha256: analysis.sourceSha256, remoteCleanupComplete: result.cleanupComplete });
      persistDb(x.db); return response;
    });
    return json(res, 200, completed);
  } catch (e) {
    const failed = await withWriteLock(async () => {
      const x = loadDb(); const op = x.db.audioOperations.find(o => o.id === dispatch.operation.id);
      if (op) op.responsesRequestsUsed = Audio.responsesRequestWasUsed(e) ? 1 : 0;
      if (op) {
        op.outcome = e.outcome || null;
        op.status = ['unknown_after_request', 'unknown_after_upload'].includes(e.outcome) || e.remoteCleanupComplete === false ? 'review_needed' : 'failed';
        op.retryAllowed = false; op.errorCode = e.code || 'provider_error'; op.providerStatus = e.details?.providerStatus || null;
        op.remoteFileId = e.remoteFileId || null; op.remoteCleanupComplete = e.remoteCleanupComplete ?? null; op.providerResponseId = e.providerResponseId || null; op.failedAt = now();
        x.db.revision += 1;
        const r = receipt(x.db, { id: op.id, type: 'music.audio.analysis' }, { status: op.status, outcome: op.outcome, errorCode: op.errorCode, retryAllowed: false, responsesRequestsUsed: op.responsesRequestsUsed, remoteCleanupComplete: op.remoteCleanupComplete, sourceSha256: op.sourceSha256 }, op.status);
        op.failureReceiptId = r.id; const entry = x.db.idempotency[key];
        if (entry) entry.response = { operation: op, analysis: null, receipt: r, revision: x.db.revision };
        audit('music.audio.analysis_failed', { actor: user.id, operationId: op.id, status: op.status, outcome: op.outcome, errorCode: op.errorCode, providerStatus: op.providerStatus, responsesRequestsUsed: op.responsesRequestsUsed, remoteCleanupComplete: op.remoteCleanupComplete });
        persistDb(x.db);
      }
      return op;
    });
    return json(res, e.status || 502, { error: e.code || 'provider_error', message: e.status ? e.message : 'Astra analysis failed. The operation was not retried.', operation: failed, retryAllowed: false });
  }
}

async function createSmartCoverPlan(req, res, user) {
  requireScope(user, SCOPES.audio);
  const input = await readJsonBody(req); const key = requireIdempotency(req);
  const planInput = { projectId: safeId(input.projectId, 'projectId'), audioVersionId: safeId(input.audioVersionId, 'audioVersionId'), analysisId: safeId(input.analysisId, 'analysisId'), mode: input.mode, correctionMethod: input.correctionMethod, preserve: input.preserve, approvedLyrics: input.approvedLyrics, stylePrompt: input.stylePrompt, modelPreference: input.modelPreference };
  const result = await withWriteLock(async () => {
    const x = loadDb(); const replay = idempotent(x.db, key, input); if (replay) return { response: replay, status: 200 };
    expectedRevision(input, x.db); checkAudioBinding(x.db, planInput.projectId, planInput.audioVersionId);
    const analysis = x.db.audioAnalyses.find(a => a.id === planInput.analysisId && a.projectId === planInput.projectId && a.audioVersionId === planInput.audioVersionId);
    if (!analysis) throw error('analysis_not_found', 'A saved analysis for this exact project and audio version is required.', 409);
    if (!x.db.audioAssets.some(a => a.id === analysis.assetId && a.sourceSha256 === analysis.sourceSha256)) throw error('audio_binding_mismatch', 'The source audio asset is missing or has a different checksum.', 409);
    const plan = Audio.makeSmartCoverPlan({ analysis, correctionMethod: planInput.correctionMethod, preserve: planInput.preserve, approvedLyrics: planInput.approvedLyrics, stylePrompt: planInput.stylePrompt, modelPreference: planInput.modelPreference || 'v6.1', mode: planInput.mode });
    const stored = { id: id('coverplan'), projectId: planInput.projectId, audioVersionId: planInput.audioVersionId, assetId: analysis.assetId, sourceSha256: analysis.sourceSha256, plan, generationRequestsUsed: 0, maxGenerationRequests: 1, finalVersionSelected: false, createdAt: now(), actorId: user.id };
    x.db.smartCoverPlans.push(stored); x.db.revision += 1;
    const r = receipt(x.db, { id: id('op'), type: 'music.astra-smart-cover.prepare' }, { planId: stored.id, projectId: stored.projectId, audioVersionId: stored.audioVersionId, sourceSha256: stored.sourceSha256, dispatch: 'manual_required', generationRequestsUsed: 0 }, 'prepared');
    const response = { plan: stored, receipt: r, revision: x.db.revision };
    saveIdempotency(x.db, key, input, response); audit('music.astra_smart_cover_prepared', { actor: user.id, planId: stored.id, projectId: stored.projectId, audioVersionId: stored.audioVersionId, sourceSha256: stored.sourceSha256, generationDispatch: 'manual_required' });
  persistDb(x.db); return { response, status: 201 };
  });
  return json(res, result.status, result.response);
}

async function updateTask(req, res, user, taskId) {
  requireScope(user, SCOPES.write);
  const input = await readJsonBody(req);
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw error('invalid_request', 'Request body must be a JSON object.', 422);
  const key = requireIdempotency(req);
  const targetPath = String(req.url || `/api/v1/tasks/${taskId}`);
  const fingerprint = sha({ actorId: user.id, method: req.method, targetPath, payload: input });
  const result = await withWriteLock(async () => {
    const x = loadDb();
    const previous = x.db.taskUpdateIdempotency[key];
    if (previous) {
      if (previous.fingerprint !== fingerprint) throw error('idempotency_conflict', 'The same Idempotency-Key was used with a different actor, method, target, or payload.', 409);
      return { response: { ...previous.response, replayed: true }, status: 200 };
    }
    expectedRevision(input, x.db);
    if (x.db.emergencyStop) throw error('emergency_stop', 'Gateway emergency stop is active.', 423);
    const patch = validateTaskPatch(input);
    const taskIndex = x.db.tasks.findIndex(task => task.id === taskId);
    if (taskIndex < 0) throw error('not_found', 'Task not found.', 404);
    const current = x.db.tasks[taskIndex];
    const operation = { id: id('op'), type: 'task.update', taskId, actorId: user.id };
    const timestamp = now();
    const task = {
      ...current,
      ...patch,
      revision: x.db.revision + 1,
      updatedAt: timestamp,
      history: [...(Array.isArray(current.history) ? current.history : []), {
        at: timestamp,
        event: 'task.updated',
        actorId: user.id,
        operationId: operation.id,
        changedFields: Object.keys(patch),
      }],
    };
    x.db.tasks[taskIndex] = task;
    x.db.revision += 1;
    const r = receipt(x.db, operation, { taskId, changedFields: Object.keys(patch) }, 'completed');
    const response = { task, receipt: r, revision: x.db.revision };
    x.db.taskUpdateIdempotency[key] = { fingerprint, response, savedAt: now() };
    audit('task.updated', { actor: user.id, taskId, changedFields: Object.keys(patch), receiptId: r.id });
    persistDb(x.db);
    return { response, status: 200 };
  });
  return json(res, result.status, result.response);
}

const coverArtApi = createCoverArtApi({ COVER_DIR, AUDIO_DIR, loadDb, withWriteLock, requireScope, SCOPES, requireIdempotency, expectedRevision, idempotent, saveIdempotency, receipt, persistDb, audit, now, id, json, error, safeId, readJsonBody, publicDemo: PUBLIC_DEMO_MODE });
const persianMusicApi = createPersianMusicApi({ AUDIO_DIR, loadDb, withWriteLock, requireScope, SCOPES, requireIdempotency, expectedRevision, persistDb, audit, receipt, now, id, json, error, safeId, readJsonBody });

const studio=require('./studio').createStudio({runtime:RUNTIME,loadDb,persistDb,withWriteLock,readJsonBody,requireIdempotency,expectedRevision,
  stringField,safeId,json,error,now,id,sha,audit,receipt,validateTaskInput,validateProjectInput});
const kami=require('./kami')(RUNTIME,()=>PUBLIC_DEMO_MODE||SYNTHETIC_MODE||fs.existsSync(path.join(RUNTIME,'reconcile-before-dispatch'))||!!loadDb().db.emergencyStop);
const sessions=new Map();
const sara=require('./sara')({blocked:()=>SYNTHETIC_MODE||fs.existsSync(path.join(RUNTIME,'reconcile-before-dispatch')),loadDb,persistDb,withWriteLock,readJsonBody,requireIdempotency,validateTaskInput,validateTaskPatch,receipt,sha,id,now,json,error});
function session(req) {
  const match=/(?:^|; *)portal_session=([a-f0-9]{64})(?:;|$)/.exec(req.headers.cookie||'');
  if(match&&sessions.get(sha(match[1]))>Date.now())return sha(match[1]);
  return null;
}
function privateLogin(req,res,logout){
  const local=['127.0.0.1','::1','::ffff:127.0.0.1'].includes(req.socket.remoteAddress);
  const secure=!!req.socket.encrypted||(local&&req.headers['x-forwarded-proto']==='https');
  if(!secure&&!local)return json(res,403,{error:'tls_required'});
  if(!logout&&(!OWNER_TOKEN||!secureEqual(bearer(req),OWNER_TOKEN)))return json(res,401,{error:'unauthorized'});
  for(const [k,exp] of sessions)if(exp<=Date.now())sessions.delete(k);
  audioGrants.revoke(session(req));
  sessions.delete(session(req));
  if(!logout&&sessions.size>=32)return json(res,429,{error:'session_limit'});
  const sid=crypto.randomBytes(32).toString('hex');
  if(!logout)sessions.set(sha(sid),Date.now()+3600000);
  return json(res,200,{ok:true},{'set-cookie':'portal_session='+(logout?'':sid)+'; HttpOnly; SameSite=Strict; Path=/; Max-Age='+(logout?0:3600)+(secure?'; Secure':'')});
}
function createRegistryRecord(db, mode, input, key, actor, onCreate) {
  const isTask = mode === 'task';
  const fields = isTask ? validateTaskInput(input, db) : validateProjectInput(input, db);
  const createdAt = now();
  const record = {
    ...fields, ...(isTask ? { revision: db.revision + 1 } : { source: 'v7-server' }),
    ...(input.toopItemId && key === 'toop-' + mode + '-' + input.toopItemId
      ? { toopItemId: input.toopItemId, ...(!isTask ? { notes: stringField(input, 'notes', 2000) || '' } : {}) } : {}),
    createdAt, updatedAt: createdAt,
  };
  db[mode + 's'].push(record);
  db.revision += 1;
  const r = receipt(db, { id: id('op'), type: mode + '.create' }, record, 'completed');
  const response = { [mode]: record, receipt: r, revision: db.revision };
  onCreate?.(response);
  saveIdempotency(db, key, input, response);
  audit(mode + '.created', { actor, [mode + 'Id']: record.id, ...(isTask ? { source: record.source } : {}), receiptId: r.id });
  persistDb(db);
  return response;
}

function convertToopItem(mode, draft, linkedId, actor) {
  return withWriteLock(() => {
    const { db } = loadDb();
    const key = 'toop-' + mode + '-' + draft.toopItemId;
    const records = db[mode + 's'];
    const previous = db.idempotency[key]?.response;
    if (previous) {
      const live = records.find(record => record.id === previous[mode]?.id);
      if (!live || !previous.receipt) throw error('toop_conversion_conflict', 'رسید تبدیل با رجیستری سازگار نیست.', 409);
      return { ...previous, [mode]: live, replayed: true };
    }
    if (linkedId) {
      const linked = records.find(record => record.id === linkedId);
      if (linked) return { [mode]: linked, replayed: true };
      throw error('toop_conversion_conflict', 'پیوند پیشین در رجیستری پیدا نشد؛ ابتدا آن را بررسی کنید.', 409);
    }
    if (db.emergencyStop) throw error('emergency_stop', 'Gateway emergency stop is active.', 423);
    return createRegistryRecord(db, mode, draft, key, actor);
  });
}

const providerProbes = require('./toop-provider-probes').createToopProviderProbes(SYNTHETIC_MODE || PUBLIC_DEMO_MODE ? {} : process.env);
const toopBox = require('./toop-box').createToopBox({ runtime: RUNTIME, readJsonBody, json, error, portal: { convert: convertToopItem }, providerProbes });
const outputs = require('./production-outputs').createOutputs({
  runtime: RUNTIME, loadDb, persistDb, withWriteLock, json, error, now, id, safeId, receipt
});
const atelierBridge = require('./atelier-bridge').createAtelierBridge({loadDb,json});
const accounting = require('./accounting').createAccounting({runtime:RUNTIME,readJsonBody,json,error,withWriteLock});
const providerRegistry = require('./provider-capability-registry').createProviderCapabilityRegistry({
  loadDb, persistDb, withWriteLock, readJsonBody, json, error, now, id, sha
});
const acceptance = require('./acceptance').createAcceptance({ loadDb, persistDb, withWriteLock, readJsonBody, json, error });
const stickers = require('./stickers').createStickerBoard({
  loadDb, persistDb, withWriteLock, readJsonBody, json, error, now,
  createTask: (db, input, key, actor, onCreate) => createRegistryRecord(db, 'task', input, key, actor, onCreate),
});
const teamOptions = {
  projects:()=>loadDb().db.projects.map(({id,title})=>({id,title})),
  runtime:RUNTIME, session, secureEqual, bearer, withWriteLock, readJsonBody,
  requireIdempotency, error, json,
  stopped:()=>fs.existsSync(path.join(RUNTIME,'reconcile-before-dispatch')) || loadDb().db.emergencyStop
};
const teamChat = require('./team-chat')(teamOptions);
const council = require('./council')(teamOptions);
async function api(req, res) {
  const url = new URL(req.url, `http://${HOST}:${PORT}`); const p = url.pathname;
  if (PUBLIC_DEMO_MODE && req.method !== 'GET') { res.setHeader('allow', 'GET'); req.resume(); return json(res, 405, { error: 'demo_read_only', message: 'This public demo is read-only; no data is submitted or stored.' }); }
  if (PUBLIC_DEMO_MODE && p === '/api/v1/openapi.json') return json(res, 404, { error: 'not_found' });
  if (p === '/api/v1/openapi.json' && req.method === 'GET') return json(res, 200, openapi);
  if (p === '/api/v1/health' && req.method === 'GET') { try { const x = loadDb(); return json(res, 200, { ok: true, schema: x.db.schema, revision: x.db.revision, emergencyStop: x.db.emergencyStop, storageRecovered: x.recovered, serverTime: now(),
    ...(!PUBLIC_DEMO_MODE && (SYNTHETIC_MODE || session(req)) && fs.existsSync(path.join(STATIC_ROOT,'assets/media/art-mode.mp3')) ? {customUiSound:true} : {}), ...(SYNTHETIC_MODE?{mode:'synthetic'}:{}), ...(PUBLIC_DEMO_MODE ? { mode: 'public-demo', readOnly: true, syntheticDataOnly: true } : {}) }); } catch (e) { return apiError(res, e); } }
  if (p === '/api/v1/news/snapshot' && req.method === 'GET') {
    if (PUBLIC_DEMO_MODE) return json(res, 200, News.makeDemoSnapshot(now()));
  }
  if (p === '/api/v1/auth/session' && req.method === 'POST') { if (!SYNTHETIC_MODE || !SYNTHETIC_TOKEN) throw error('auth_not_configured', 'Synthetic sessions are disabled. Configure explicit development mode for tests.', 503); const input = await readJsonBody(req); if (input.purpose !== 'automated-test' || req.headers['x-milad-synthetic'] !== '1') throw error('synthetic_auth_proof_required', 'Synthetic authentication requires an explicit test proof header and purpose.', 401); return json(res, 200, { token: SYNTHETIC_TOKEN, user: { id: 'synthetic-tester', role: 'synthetic-tester', scopes: [SCOPES.read, SCOPES.write, SCOPES.mission, SCOPES.stop, SCOPES.audio, SCOPES.covers] }, expiresIn: 900, synthetic: true }); }
  if(!PUBLIC_DEMO_MODE&&!SYNTHETIC_MODE&&req.method==='POST'&&['/api/v1/auth/login','/api/v1/auth/logout'].includes(p))
    return privateLogin(req,res,p.endsWith('logout'));
  if (p === '/api/v1/team-chat'||p === '/api/v1/council') {
    if(PUBLIC_DEMO_MODE || SYNTHETIC_MODE) return json(res,404,{error:'not_found'});
    return p.endsWith('/council')?council(req,res):teamChat(req,res);
  }
  const deviceToken=bearer(req);
  if(!PUBLIC_DEMO_MODE&&p==='/api/v1/sara'){
    const local=['127.0.0.1','::1','::ffff:127.0.0.1'].includes(req.socket.remoteAddress);
    if(!local&&!req.socket.encrypted)return json(res,403,{error:'private_tls_required'});
    const actor=deviceToken.startsWith('sara_')?{role:'companion',digest:sha(deviceToken)}:
      req.headers['x-sara-pair']==='1'?{role:'exchange'}:authenticate(req,res);
    if(actor)return sara.route(req,res,actor);
    return;
  }
  if(!PUBLIC_DEMO_MODE&&p==='/api/v1/studio'&&/^device_[a-f0-9]{64}$/.test(deviceToken)){
    const digest=sha(deviceToken);
    return studio(req,res,{role:'device',id:'device:'+digest.slice(0,16),digest});
  }
  const user = authenticate(req, res); if (!user) return;
  if (p === '/api/provider-registry' || p.startsWith('/api/provider-registry/')) {
    const local = ['127.0.0.1','::1','::ffff:127.0.0.1'].includes(req.socket.remoteAddress);
    if (PUBLIC_DEMO_MODE || SYNTHETIC_MODE || user.role !== 'owner' || (!local && !req.socket.encrypted) ||
        (session(req) && req.headers['sec-fetch-site'] !== 'same-origin')) {
      return json(res,403,{error:'private_owner_required'});
    }
    requireScope(user,SCOPES.read);
    return providerRegistry(req,res,url);
  }
  if (p === '/api/v1/kami') {
    const local=['127.0.0.1','::1','::ffff:127.0.0.1'].includes(req.socket.remoteAddress);
    if(PUBLIC_DEMO_MODE||SYNTHETIC_MODE||user.role!=='owner'||!session(req)||(!local&&!req.socket.encrypted)||
       req.headers['sec-fetch-site']!=='same-origin'||req.headers['x-kami']!=='1'||!['GET','POST'].includes(req.method))
      return json(res,403,{error:'private_owner_required'});
    if(req.method==='POST'){
      const input=await readJsonBody(req);
      try{kami.action(input)}catch{return json(res,422,{error:'invalid_input_or_state'})}
    }
    return json(res,200,kami.view());
  }
  if (p === '/api/v1/miladpass/audio' && req.method === 'POST') {
    const sid=session(req);
    const local=['127.0.0.1','::1','::ffff:127.0.0.1'].includes(req.socket.remoteAddress);
    if (!sid || PUBLIC_DEMO_MODE || SYNTHETIC_MODE || user.synthetic || user.role!=='owner' ||
        (!req.socket.encrypted && !local) || req.headers['x-miladpass']!=='audio' ||
        req.headers['sec-fetch-site']!=='same-origin') throw error('forbidden','Private owner only.',403);
    requireScope(user,SCOPES.audio);
    const data=await readJsonBody(req);
    if (!data || typeof data!=='object' || Object.keys(data).some(k=>!['revoke','project','scope'].includes(k)))
      throw error('invalid_grant','Only scoped permission metadata is accepted.',422);
    if (data.revoke===true) audioGrants.revoke(sid);
    else {
      if(process.env.MILAD_AUDIO_LIVE_APPROVED!=='true'||fs.existsSync(path.join(RUNTIME,'reconcile-before-dispatch')))
        throw error('live_disabled','Live policy disabled.',403);
      const project=safeId(data.project,'projectId');
      const {db}=loadDb();
      if(data.scope!=='music.audio.analysis'||db.emergencyStop||!db.projects.some(x=>x.id===project&&x.kind==='music')||
          !audioGrants.put(sid,project,process.env.MILADPASS_AUDIO_KEY))
        throw error('invalid_grant','Grant rejected.',422);
    }
    res.setHeader('cache-control','no-store');
    return json(res,200,{ok:true});
  }
  if (p.startsWith('/api/v1/atelier/')) {
    if (PUBLIC_DEMO_MODE) return json(res,404,{error:'not_found'});
    if (user.role !== 'owner' && !user.synthetic) return json(res,403,{error:'private_owner_required'});
    return atelierBridge(req,res,p);
  }
  if (!PUBLIC_DEMO_MODE && (p === '/api/v1/production-outputs' || p.startsWith('/api/v1/production-outputs/'))) {
    if (user.role !== 'owner' && !user.synthetic) throw error('forbidden', 'Owner access is required.', 403);
    return outputs(req, res, url);
  }
  if (!PUBLIC_DEMO_MODE && p === '/api/v1/stickers') {
    if (user.role !== 'owner' && !user.synthetic) throw error('forbidden', 'Owner access is required.', 403);
    return stickers(req, res, user.id);
  }
  if (p === '/api/v1/accounting') {
    if (PUBLIC_DEMO_MODE || (user.role !== 'owner' && !user.synthetic)) throw error('forbidden', 'Owner access is required.', 403);
    const local=['127.0.0.1','::1','::ffff:127.0.0.1'].includes(req.socket.remoteAddress);
    if(SYNTHETIC_MODE||user.synthetic||(!local&&!req.socket.encrypted))throw error('forbidden','Private owner only.',403);
    return accounting(req,res,url);
  }
  if (!PUBLIC_DEMO_MODE && p === '/api/v1/acceptance') {
    if (user.role !== 'owner' && !user.synthetic) throw error('forbidden', 'Owner access is required.', 403);
    return acceptance(req, res);
  }
  if(!PUBLIC_DEMO_MODE&&(p==='/api/v1/toop-box'||p.startsWith('/api/v1/toop-box/'))){
    // Personal inbox: owner sessions only, never the service token.
    if(user.role==='service')return json(res,403,{error:'forbidden'});
    requireScope(user,SCOPES.read);
    return toopBox.route(req,res,p,user.scopes.includes(SCOPES.write),user.id);
  }
  if(!PUBLIC_DEMO_MODE&&p==='/api/v1/clients'&&req.method==='GET'){
    requireScope(user,SCOPES.read);return json(res,200,require('./client-contracts').adapters);
  }
  if((p==='/api/v1/studio'||p.startsWith('/api/v1/studio/film/')||p.startsWith('/api/v1/studio/package/')||p.startsWith('/api/v1/studio/file/')||p.startsWith('/api/v1/studio/library/')||p.startsWith('/api/v1/studio/wave/'))&&!PUBLIC_DEMO_MODE)return studio(req,res,user);
  if (p === '/api/v1/news/snapshot' && req.method === 'GET') {
    requireScope(user, SCOPES.read);
    return json(res, 200, News.current(loadDb().db,now()));
  }
  if (PUBLIC_DEMO_MODE && p === '/api/v1/music/persian-intelligence/catalog' && req.method === 'GET') return json(res, 200, { version: 'public-demo-catalog/1', sourceSha256: null, styles: [], criteria: [], sections: {}, sample: true });
  if (p.startsWith('/api/v1/music/covers')) { const handled = await coverArtApi.handle(req, res, user, p, url); if (handled) return; }
  if (p.startsWith('/api/v1/music/persian-intelligence')) { const handled = await persianMusicApi.handle(req, res, user, p, url); if (handled) return; }
  const taskPatchMatch = p.match(/^\/api\/v1\/tasks\/([A-Za-z0-9][A-Za-z0-9_-]{0,79})$/);
  if (req.method === 'PATCH' && taskPatchMatch) return updateTask(req, res, user, taskPatchMatch[1]);
  if (p === '/api/v1/music/audio/capabilities' && req.method === 'GET') { requireScope(user, SCOPES.audio); return json(res, 200, audioProviderConfiguration(req)); }
  if (p === '/api/v1/music/audio/assets' && req.method === 'POST') return createAudioAsset(req, res, user);
  if (p === '/api/v1/music/audio/assets' && req.method === 'GET') { requireScope(user, SCOPES.audio); const x = loadDb(); const projectId = url.searchParams.get('projectId') ? safeId(url.searchParams.get('projectId'), 'projectId') : null; return json(res, 200, { revision: x.db.revision, assets: x.db.audioAssets.filter(a => !projectId || a.projectId === projectId) }); }
  const audioContentMatch = p.match(/^\/api\/v1\/music\/audio\/assets\/([A-Za-z0-9_-]+)\/content$/);
  if (audioContentMatch && req.method === 'GET') {
    requireScope(user, SCOPES.audio); const x = loadDb(); const asset = audioAssetById(x.db, audioContentMatch[1]);
    const target = path.join(AUDIO_DIR, `${asset.sourceSha256}.blob`);
    if (!fs.existsSync(target)) throw error('audio_missing', 'Audio file is not present in private storage.', 404);
    const stat = fs.statSync(target); res.writeHead(200, { 'content-type': asset.mimeType, 'content-length': String(stat.size), 'content-disposition': 'inline; filename="audio.bin"', 'cache-control': 'private, no-store', 'x-content-type-options': 'nosniff', 'x-audio-sha256': asset.sourceSha256 });
    return fs.createReadStream(target).pipe(res);
  }
  if (p === '/api/v1/music/audio/analyses' && req.method === 'GET') {
    requireScope(user, SCOPES.audio); const x = loadDb(); const projectId = url.searchParams.get('projectId') ? safeId(url.searchParams.get('projectId'), 'projectId') : null;
    const analyses = x.db.audioAnalyses.filter(a => !projectId || a.projectId === projectId);
    return json(res, 200, { revision: x.db.revision, schemaVersion: Audio.RESULT_SCHEMA, analyses, operations: x.db.audioOperations.filter(o => !projectId || o.projectId === projectId), smartCoverPlans: x.db.smartCoverPlans.filter(o => !projectId || o.projectId === projectId) });
  }
  if (p === '/api/v1/music/audio/analyses' && req.method === 'POST') return createAudioAnalysis(req, res, user);
  if (p === '/api/v1/music/audio/smart-cover-plans' && req.method === 'POST') return createSmartCoverPlan(req, res, user);
  if (req.method === 'GET' && (p === '/api/v1/projects' || p === '/api/v1/tasks' || p === '/api/v1/missions')) { requireScope(user, SCOPES.read); const x = loadDb(); if (p.endsWith('projects')) return json(res, 200, { revision: x.db.revision, projects: x.db.projects.map(({folderCover,...p})=>p), projectAliases: x.db.projectAliases }); if (p.endsWith('tasks')) return json(res, 200, { revision: x.db.revision, tasks: x.db.tasks }); return json(res, 200, { revision: x.db.revision, missions: x.db.missions, receipts: x.db.receipts.slice(-50) }); }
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
      if (p.endsWith('/projects') || p.endsWith('/tasks')) {
        const mode = p.endsWith('/projects') ? 'project' : 'task';
        return json(res, 201, createRegistryRecord(x.db, mode, input, key, user.id));
      }
      const v = validateMissionInput(input, x.db); const operation = { id: id('op'), type: 'mission.prepare' }; const mission = { ...v, status: 'prepared', operationId: operation.id, createdAt: now(), updatedAt: now() }; x.db.missions.push(mission); x.db.revision += 1; const r = receipt(x.db, operation, mission, 'prepared'); const response = { mission, receipt: r, revision: x.db.revision }; saveIdempotency(x.db, key, input, response); audit('mission.prepared', { actor: user.id, missionId: mission.id, receiptId: r.id }); persistDb(x.db); return json(res, 201, response);
    });
  }
  throw error('not_found', 'Route not found.', 404);
}

const schema = { type: 'object', required: ['title', 'expectedRevision'], additionalProperties: true };
const errorResponses = { '400': { description: 'Invalid request or idempotency key' }, '401': { description: 'Unauthorized' }, '403': { description: 'Missing scope' }, '409': { description: 'Revision or idempotency conflict' }, '422': { description: 'Schema validation failed' }, '423': { description: 'Emergency stop active' }, '503': { description: 'Storage or authentication unavailable' } };
const openapi = { openapi: '3.0.3', info: { title: 'Milad Unified Workspace V7 API', version: '2.0.0', description: 'Fail-closed integration contract. Synthetic sessions exist only in explicit development mode.' }, servers: [{ url: '/' }], security: [{ bearerAuth: [] }], components: { securitySchemes: { bearerAuth: { type: 'http', scheme: 'bearer' } }, schemas: { ProjectCreate: { ...schema, properties: { title: { type: 'string', maxLength: 200 }, expectedRevision: { type: 'integer', minimum: 0 }, id: { type: 'string' }, kind: { type: 'string' }, specialtyId: { type: 'string' }, status: { type: 'string' } } }, MissionCreate: { ...schema, properties: { title: { type: 'string', maxLength: 500 }, projectId: { type: 'string' }, expectedRevision: { type: 'integer', minimum: 0 }, attachments: { type: 'array', maxItems: 20, items: { type: 'object', required: ['name', 'size'], properties: { name: { type: 'string', maxLength: 255 }, size: { type: 'integer', minimum: 0, maximum: 26214400 }, type: { type: 'string' }, sha256: { type: 'string', pattern: '^[a-f0-9]{64}$' } } } } } } } }, paths: { '/api/v1/health': { get: { security: [], responses: { '200': { description: 'Health', content: { 'application/json': {} } }, '503': errorResponses['503'] } } }, '/api/v1/auth/session': { post: { security: [], parameters: [{ in: 'header', name: 'X-Milad-Synthetic', required: true, schema: { type: 'string', enum: ['1'] } }], requestBody: { required: true, content: { 'application/json': { schema: { type: 'object', required: ['purpose'], properties: { purpose: { type: 'string', enum: ['automated-test'] } } } } } }, responses: { '200': { description: 'Explicit development-only synthetic session' }, '401': errorResponses['401'], '503': errorResponses['503'] } } }, '/api/v1/projects': { get: { responses: { '200': { description: 'Projects' }, '401': errorResponses['401'], '403': errorResponses['403'] } }, post: { parameters: [{ in: 'header', name: 'Idempotency-Key', required: true, schema: { type: 'string', minLength: 8, maxLength: 128 } }], requestBody: { required: true, content: { 'application/json': { schema: { $ref: '#/components/schemas/ProjectCreate' } } } }, responses: { '201': { description: 'Project plus receipt' }, ...errorResponses } } }, '/api/v1/missions': { get: { responses: { '200': { description: 'Missions and receipts' }, '401': errorResponses['401'], '403': errorResponses['403'] } }, post: { parameters: [{ in: 'header', name: 'Idempotency-Key', required: true, schema: { type: 'string', minLength: 8, maxLength: 128 } }], requestBody: { required: true, content: { 'application/json': { schema: { $ref: '#/components/schemas/MissionCreate' } } } }, responses: { '201': { description: 'Prepared mission plus receipt' }, ...errorResponses } } }, '/api/v1/missions/{id}': { get: { parameters: [{ in: 'path', name: 'id', required: true, schema: { type: 'string' } }], responses: { '200': { description: 'Mission and receipt' }, '401': errorResponses['401'], '404': { description: 'Not found' } } } }, '/api/v1/gateway/emergency-stop': { post: { parameters: [{ in: 'header', name: 'Idempotency-Key', required: true, schema: { type: 'string', minLength: 8, maxLength: 128 } }], requestBody: { required: true, content: { 'application/json': { schema } } }, responses: { '200': { description: 'Server enforced emergency stop' }, ...errorResponses } } } } };
openapi.components.securitySchemes.ownerBearer = { type: 'http', scheme: 'bearer', description: 'Explicit owner token required for emergency stop; service token is insufficient.' };
openapi.components.schemas.TaskCreate = { type: 'object', required: ['title', 'expectedRevision'], properties: { id: { type: 'string', pattern: '^[A-Za-z0-9][A-Za-z0-9_-]{0,79}$' }, title: { type: 'string', maxLength: 300 }, expectedRevision: { type: 'integer', minimum: 0 }, projectId: { type: 'string', nullable: true }, sourceProjectId: { type: 'string', nullable: true, description: 'Original local ID; accepted only when an explicit server alias maps it to projectId.' }, kind: { type: 'string', enum: ['task', 'note', 'event'] }, status: { type: 'string', enum: ['draft', 'referred', 'accepted', 'assigned', 'progress', 'done', 'blocked', 'cancelled', 'archived'] }, category: { type: 'string', maxLength: 80 }, priority: { type: 'string', enum: ['low', 'normal', 'high', 'urgent'] }, responsibleAgent: { type: 'string', maxLength: 80, nullable: true }, source: { type: 'string', enum: ['calendar', 'quick_capture'] }, dueDate: { type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$', nullable: true }, attachments: { type: 'array', maxItems: 20, items: { type: 'object', required: ['name', 'size'], properties: { name: { type: 'string', maxLength: 255 }, size: { type: 'integer', minimum: 0, maximum: 26214400 }, type: { type: 'string' }, sha256: { type: 'string', pattern: '^[a-f0-9]{64}$' } } } }, notes: { type: 'string', maxLength: 2000, nullable: true } } };
openapi.paths['/api/v1/tasks'] = { get: { responses: { '200': { description: 'Persistent shared task registry' }, '401': errorResponses['401'], '403': errorResponses['403'] } }, post: { parameters: [{ in: 'header', name: 'Idempotency-Key', required: true, schema: { type: 'string', minLength: 8, maxLength: 128 } }], requestBody: { required: true, content: { 'application/json': { schema: { $ref: '#/components/schemas/TaskCreate' } } } }, responses: { '201': { description: 'Task plus receipt' }, ...errorResponses } } };
openapi.paths['/api/v1/news/snapshot'] = { get: { description: 'Canonical read-only daily snapshot. Live feeds and recurring scheduler are disabled until authorized and configured; public-demo returns labelled synthetic fixtures only.', security: [{ bearerAuth: [] }], responses: { '200': { description: 'Snapshot with source state, categories, freshness, and the disabled 23:00 Asia/Tehran schedule contract' }, '401': errorResponses['401'], '403': errorResponses['403'] } } };

openapi.components.schemas.TaskUpdate = { type: 'object', required: ['expectedRevision'], minProperties: 2, additionalProperties: false, properties: { expectedRevision: { type: 'integer', minimum: 0 }, status: { type: 'string', enum: ['draft', 'referred', 'accepted', 'assigned', 'progress', 'done', 'blocked', 'cancelled', 'archived'] }, responsibleAgent: { type: 'string', maxLength: 80, nullable: true }, title: { type: 'string', minLength: 1, maxLength: 300 }, category: { type: 'string', minLength: 1, maxLength: 80 }, priority: { type: 'string', enum: ['low', 'normal', 'high', 'urgent'] }, dueDate: { type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$', nullable: true }, notes: { type: 'string', maxLength: 2000, nullable: true } } };
openapi.components.schemas.TaskUpdateResponse = { type: 'object', required: ['task', 'receipt', 'revision'], properties: { task: { type: 'object' }, receipt: { type: 'object' }, revision: { type: 'integer', minimum: 0 }, replayed: { type: 'boolean' } } };
openapi.paths['/api/v1/tasks/{id}'] = { patch: { description: 'Requires registry:write. Applies only allowlisted task fields; recording a referral does not execute or dispatch the task.', parameters: [{ in: 'path', name: 'id', required: true, schema: { type: 'string', pattern: '^[A-Za-z0-9][A-Za-z0-9_-]{0,79}$' } }, { in: 'header', name: 'Idempotency-Key', required: true, schema: { type: 'string', minLength: 8, maxLength: 128 } }], requestBody: { required: true, content: { 'application/json': { schema: { $ref: '#/components/schemas/TaskUpdate' } } } }, responses: { '200': { description: 'Updated task and operation receipt', content: { 'application/json': { schema: { $ref: '#/components/schemas/TaskUpdateResponse' } } } }, ...errorResponses, '404': { description: 'Task not found' } } } };
openapi.paths['/api/v1/project-aliases'] = { post: { parameters: [{ in: 'header', name: 'Idempotency-Key', required: true, schema: { type: 'string', minLength: 8, maxLength: 128 } }], requestBody: { required: true, content: { 'application/json': { schema: { type: 'object', required: ['localProjectId','projectId','expectedRevision'], properties: { localProjectId: { type: 'string' }, projectId: { type: 'string' }, expectedRevision: { type: 'integer', minimum: 0 } } } } } }, responses: { '201': { description: 'Explicit project ID reconciliation receipt' }, ...errorResponses } } };
openapi.paths['/api/v1/gateway/emergency-stop'].post.security = [{ ownerBearer: [] }];
openapi.info.version = '2.2.0';
openapi.info.description += ' Music audio capabilities, immutable private audio assets, scoped analysis records and prepare-only ASTRA SMART COVER are included; live provider execution remains opt-in and separately authorized.';
openapi.info.description += ' Cover Art Lab uses the central project registry, private consent-bound image storage, append-only approval/application receipts and an explicitly disconnected Suno Visuals provider; it exposes no generation endpoint.';
openapi.components.schemas.AudioAnalysisRequest = {
  type: 'object', required: ['projectId', 'audioVersionId', 'assetId', 'mode', 'expectedRevision'],
  properties: {
    projectId: { type: 'string', pattern: '^[A-Za-z0-9][A-Za-z0-9_-]{0,79}$' },
    audioVersionId: { type: 'string', pattern: '^[A-Za-z0-9][A-Za-z0-9_-]{0,79}$' },
    assetId: { type: 'string', pattern: '^[A-Za-z0-9][A-Za-z0-9_-]{0,79}$' },
    mode: { type: 'string', enum: ['direct_astra', 'manual_work_codex', 'hybrid_astra_suno_dsp', 'mock'] },
    modelId: { type: 'string', enum: [Audio.MODEL_ID] }, operationId: { type: 'string' },
    externalAudioConsent: { type: 'boolean' }, paidCallConsent: { type: 'boolean' }, consentVersion: { type: 'string', enum: ['audio-third-party/1'] },
    consentReceipt: { type: 'object', description: 'For direct_astra, two recent confirmations bound to the exact project, audio version, asset checksum, and budget.', properties: { version: { type: 'string', enum: ['audio-third-party/1'] }, projectId: { type: 'string' }, audioVersionId: { type: 'string' }, assetId: { type: 'string' }, sourceSha256: { type: 'string', pattern: '^[a-f0-9]{64}$' }, externalConfirmedAt: { type: 'string', format: 'date-time' }, paidConfirmedAt: { type: 'string', format: 'date-time' }, budget: { type: 'object', properties: { inputTokens: { type: 'integer' }, outputTokens: { type: 'integer' }, maxCostUsd: { type: 'number' } } } } },
    budget: { type: 'object', properties: { inputTokens: { type: 'integer', minimum: 0 }, outputTokens: { type: 'integer', minimum: 0 }, maxCostUsd: { type: 'number', minimum: 0 } } },
    testFixture: { type: 'boolean' }, expectedRevision: { type: 'integer', minimum: 0 },
  },
};
openapi.components.schemas.AudioAsset = { type: 'object', required: ['id', 'projectId', 'audioVersionId', 'sourceSha256', 'durationSec', 'immutable'], properties: { id: { type: 'string' }, projectId: { type: 'string' }, audioVersionId: { type: 'string' }, sourceSha256: { type: 'string', pattern: '^[a-f0-9]{64}$' }, sizeBytes: { type: 'integer', maximum: Audio.LIMITS.uploadBytes }, durationSec: { type: 'number', maximum: 21600 }, immutable: { type: 'boolean', enum: [true] }, segments: { type: 'array', items: { type: 'object', required: ['index', 'offsetSec', 'durationSec'] } } } };
openapi.components.schemas.AudioCostEstimate = { type: 'object', required: ['provider', 'requestedModelId', 'inputTokens', 'outputTokens', 'estimateStatus', 'totalCostStatus'], properties: { provider: { type: 'string' }, requestedModelId: { type: 'string' }, effectiveModelId: { type: 'string', nullable: true }, effectiveModelSource: { type: 'string', enum: ['observed_response', 'documented_redirect'], nullable: true }, inputTokens: { type: 'integer', minimum: 0 }, outputTokens: { type: 'integer', minimum: 0 }, context: { type: 'string', enum: ['shortContext', 'longContext'] }, rateDate: { type: 'string', format: 'date' }, rateCardRevision: { type: 'string', nullable: true }, estimatedInputCostUsd: { type: 'number', nullable: true }, estimatedOutputCostUsd: { type: 'number', nullable: true }, estimatedTotalCostUsd: { type: 'number', nullable: true, description: 'Null when a valid date-applicable rate card is unavailable; unknown price is never treated as zero.' }, estimateStatus: { type: 'string', enum: ['estimated', 'unknown_rate_card'] }, totalCostStatus: { type: 'string' }, accountAdjustments: { type: 'string', enum: ['unknown_not_zero'] } } };
openapi.components.schemas.AudioAnalysisMetadata = { type: 'object', properties: { provider: { type: 'string' }, requestedModelId: { type: 'string' }, effectiveModelId: { type: 'string', nullable: true, description: 'Set only from provider response metadata; otherwise null.' }, effectiveModelSource: { type: 'string', enum: ['observed_response', 'documented_redirect'], nullable: true }, providerResponseId: { type: 'string', nullable: true }, runtimeStatus: { type: 'string' }, registrySchemaId: { type: 'string' }, registryRevision: { type: 'string' }, rateCardRevision: { type: 'string', nullable: true }, usage: { type: 'object', nullable: true, properties: { inputTokens: { type: 'integer', nullable: true }, outputTokens: { type: 'integer', nullable: true } } }, actualUsageCost: { allOf: [{ $ref: '#/components/schemas/AudioCostEstimate' }], nullable: true } } };
openapi.paths['/api/v1/music/audio/capabilities'] = { get: { security: [{ bearerAuth: [] }], description: 'Server-side provider capability discovery; no network probe is performed.', responses: { '200': { description: 'Astra, Suno MCP, mode and audio-limit capability snapshot' }, '401': errorResponses['401'], '403': errorResponses['403'] } } };
openapi.paths['/api/v1/music/audio/assets'] = { post: { description: 'Store an authorized audio file privately; this operation does not upload to a provider.', parameters: [
  { in: 'header', name: 'Idempotency-Key', required: true, schema: { type: 'string', minLength: 8, maxLength: 128 } },
  { in: 'header', name: 'X-Project-ID', required: true, schema: { type: 'string' } }, { in: 'header', name: 'X-Audio-Version-ID', required: true, schema: { type: 'string' } },
  { in: 'header', name: 'X-Expected-Revision', required: true, schema: { type: 'integer', minimum: 0 } }, { in: 'header', name: 'X-Audio-Local-Consent', required: true, schema: { type: 'string', enum: ['yes'] } },
  { in: 'header', name: 'X-Audio-Storage-Consent-At', required: true, schema: { type: 'string', format: 'date-time' } }, { in: 'header', name: 'X-Audio-Storage-Consent-Project-ID', required: true, schema: { type: 'string' } }, { in: 'header', name: 'X-Audio-Storage-Consent-Version-ID', required: true, schema: { type: 'string' } }, { in: 'header', name: 'X-Audio-Storage-Consent-Filename', required: true, schema: { type: 'string', maxLength: 255 } }, { in: 'header', name: 'X-Audio-Storage-Consent-Size-Bytes', required: true, schema: { type: 'integer', minimum: 0 } },
  { in: 'header', name: 'X-Audio-Purpose', required: false, schema: { type: 'string', enum: ['film_voice'] }, description: 'Store a voice track bound to a film project. The default accepts music projects.' },
  { in: 'header', name: 'X-Audio-Filename', required: true, schema: { type: 'string', maxLength: 255 } }, { in: 'header', name: 'X-Audio-Mime-Type', required: false, schema: { type: 'string' } },
], requestBody: { required: true, content: { 'application/octet-stream': { schema: { type: 'string', format: 'binary' } } } }, responses: { '201': { description: 'Private immutable asset, measurement metadata and audit receipt' }, '413': { description: '100 MiB upload limit exceeded' }, ...errorResponses } } };
openapi.paths['/api/v1/music/audio/assets/{assetId}/content'] = { get: { parameters: [{ in: 'path', name: 'assetId', required: true, schema: { type: 'string' } }], responses: { '200': { description: 'Private audio content; requires audio:analyze scope' }, '401': errorResponses['401'], '403': errorResponses['403'], '404': { description: 'Asset or content missing' } } } };
openapi.paths['/api/v1/music/audio/analyses'] = {
  get: { parameters: [{ in: 'query', name: 'projectId', required: false, schema: { type: 'string' } }], responses: { '200': { description: 'Scoped analysis/operation history, model/schema versions and audit states' }, '401': errorResponses['401'], '403': errorResponses['403'] } },
  post: { parameters: [{ in: 'header', name: 'Idempotency-Key', required: true, schema: { type: 'string', minLength: 8, maxLength: 128 } }], requestBody: { required: true, content: { 'application/json': { schema: { $ref: '#/components/schemas/AudioAnalysisRequest' } } } }, responses: { ...errorResponses, '201': { description: 'Mock/manual/block receipt or submitted owner-authorized Astra operation; cost is estimated from the current date-applicable rate card, and model metadata is retained from the server/provider response.', content: { 'application/json': { schema: { type: 'object', properties: { operation: { type: 'object', properties: { costEstimate: { $ref: '#/components/schemas/AudioCostEstimate' }, reservedMaxCostUsd: { type: 'number' }, costStatus: { type: 'string' } } }, analysis: { allOf: [{ $ref: '#/components/schemas/AudioAnalysisMetadata' }], nullable: true } } } } } }, '503': { description: 'Pricing unavailable; cost is unknown and the request is not dispatched' } } },
};
openapi.paths['/api/v1/music/audio/smart-cover-plans'] = {
  post: {
    description: 'Persist SMART COVER stages and handoff plan; never dispatches Suno generation.',
    parameters: [{ in: 'header', name: 'Idempotency-Key', required: true, schema: { type: 'string', minLength: 8, maxLength: 128 } }],
    requestBody: { required: true, content: { 'application/json': { schema: {
      type: 'object', required: ['projectId', 'audioVersionId', 'analysisId', 'correctionMethod', 'expectedRevision'],
      properties: {
        projectId: { type: 'string' }, audioVersionId: { type: 'string' }, analysisId: { type: 'string' },
        correctionMethod: { type: 'string', enum: ['no_generation', 'local_processing', 'replace_section', 'full_cover'] },
        mode: { type: 'string', enum: ['production_only', 'full_songcraft'] },
        preserve: { type: 'array', items: { type: 'string' } }, approvedLyrics: { type: 'string' },
        stylePrompt: { type: 'string', maxLength: 999 }, modelPreference: { type: 'string', enum: ['v6.1'] },
        expectedRevision: { type: 'integer', minimum: 0 },
      },
    } } } },
    responses: { '201': { description: 'Prepared workflow and manual_required receipt; no generation sent' }, ...errorResponses },
  },
};

openapi.components.schemas.CoverTarget = { type: 'object', required: ['canonicalSongId', 'audioVersionId', 'audioAssetId', 'audioSha256', 'providerId'], properties: { canonicalSongId: { type: 'string', description: 'Stable song ID distinct from its parent music project.' }, audioVersionId: { type: 'string' }, audioAssetId: { type: 'string' }, audioSha256: { type: 'string', pattern: '^[a-f0-9]{64}$' }, providerId: { type: 'string' }, providerAccountId: { type: 'string', nullable: true }, providerSongId: { type: 'string', nullable: true } } };
openapi.components.schemas.CoverCandidate = {
  type: 'object', required: ['projectId', 'target', 'prompt', 'mode', 'aspectRatio', 'generationType', 'expectedRevision'],
  properties: {
    projectId: { type: 'string', pattern: '^[A-Za-z0-9][A-Za-z0-9_-]{0,79}$' }, target: { $ref: '#/components/schemas/CoverTarget' }, songId: { type: 'string', readOnly: true, description: 'Canonical song ID copied from target.canonicalSongId.' }, audioVersionId: { type: 'string', readOnly: true }, targetKey: { type: 'string', readOnly: true, pattern: '^[a-f0-9]{64}$' }, title: { type: 'string', maxLength: 200 },
    prompt: { type: 'string', maxLength: 4000 }, refinedPrompt: { type: 'string', maxLength: 4000 }, promptParts: { type: 'object' }, mode: { type: 'string', enum: ['Fast', 'Standard', 'Max'] }, aspectRatio: { type: 'string', enum: ['1:1', '9:16', '16:9'] }, generationType: { type: 'string', enum: ['new', 'edit', 'song-context', 'reference-based'] },
    references: { type: 'array', maxItems: 4, items: { type: 'object', required: ['assetId', 'role'], properties: { assetId: { type: 'string' }, role: { type: 'string', enum: ['subject', 'style', 'color_lighting', 'composition'] } } } }, coverAssetId: { type: 'string', nullable: true }, parentCoverId: { type: 'string', nullable: true }, importedFrom: { type: 'string', enum: ['suno-visuals'], nullable: true }, notes: { type: 'string', maxLength: 1200 }, expectedRevision: { type: 'integer', minimum: 0 },
  },
};
openapi.components.schemas.CoverAsset = { type: 'object', required: ['id', 'projectId', 'assetKind', 'sourceSha256', 'sizeBytes', 'mimeType', 'immutable'], properties: { id: { type: 'string' }, projectId: { type: 'string' }, assetKind: { type: 'string', enum: ['reference', 'candidate'] }, sourceSha256: { type: 'string', pattern: '^[a-f0-9]{64}$' }, sizeBytes: { type: 'integer', maximum: 15728640 }, mimeType: { type: 'string', enum: ['image/png', 'image/jpeg', 'image/webp'] }, immutable: { type: 'boolean', enum: [true] }, contentPath: { type: 'string' } } };
openapi.paths['/api/v1/music/covers/capabilities'] = { get: { description: 'Reports local capabilities; does not probe or call Suno. Credit balances remain unavailable until connection.', responses: { '200': { description: 'Disconnected provider, verified image modes/ratios/references and unavailable credit balances' }, '401': errorResponses['401'], '403': errorResponses['403'] } } };
openapi.paths['/api/v1/music/covers'] = {
  get: { parameters: [{ in: 'query', name: 'projectId', required: false, schema: { type: 'string' } }], responses: { '200': { description: 'Central cover candidates, assets, exact audio version targets, and target-scoped application history' }, '401': errorResponses['401'], '403': errorResponses['403'] } },
  post: { description: 'Creates a local draft or records an already-uploaded private manual candidate; never generates or dispatches to Suno.', parameters: [{ in: 'header', name: 'Idempotency-Key', required: true, schema: { type: 'string', minLength: 8, maxLength: 128 } }], requestBody: { required: true, content: { 'application/json': { schema: { $ref: '#/components/schemas/CoverCandidate' } } } }, responses: { '201': { description: 'Central cover record and audit receipt' }, ...errorResponses } },
};
openapi.paths['/api/v1/music/covers/assets'] = {
  get: { parameters: [{ in: 'query', name: 'projectId', required: false, schema: { type: 'string' } }], responses: { '200': { description: 'Private project-bound cover image metadata' }, '401': errorResponses['401'], '403': errorResponses['403'] } },
  post: { description: 'Consent-bound private Portal storage only; images are not sent to Suno.', parameters: [
    { in: 'header', name: 'Idempotency-Key', required: true, schema: { type: 'string', minLength: 8, maxLength: 128 } }, { in: 'header', name: 'X-Cover-Project-ID', required: true, schema: { type: 'string' } }, { in: 'header', name: 'X-Cover-Asset-Kind', required: true, schema: { type: 'string', enum: ['reference', 'candidate'] } },
    { in: 'header', name: 'X-Expected-Revision', required: true, schema: { type: 'integer', minimum: 0 } }, { in: 'header', name: 'X-Cover-Local-Consent', required: true, schema: { type: 'string', enum: ['yes'] } }, { in: 'header', name: 'X-Cover-Storage-Consent-At', required: true, schema: { type: 'string', format: 'date-time' } }, { in: 'header', name: 'X-Cover-Storage-Consent-Project-ID', required: true, schema: { type: 'string' } }, { in: 'header', name: 'X-Cover-Storage-Consent-Target-Key', required: true, schema: { type: 'string', pattern: '^[a-f0-9]{64}$' } }, { in: 'header', name: 'X-Cover-Target', required: true, schema: { $ref: '#/components/schemas/CoverTarget' } }, { in: 'header', name: 'X-Cover-Storage-Consent-Filename', required: true, schema: { type: 'string', maxLength: 180 } }, { in: 'header', name: 'X-Cover-Storage-Consent-Size-Bytes', required: true, schema: { type: 'integer', minimum: 1, maximum: 15728640 } }, { in: 'header', name: 'X-Cover-Storage-Consent-Sha256', required: true, schema: { type: 'string', pattern: '^[a-f0-9]{64}$' } }, { in: 'header', name: 'X-Cover-Filename', required: true, schema: { type: 'string', maxLength: 180 } }, { in: 'header', name: 'X-Cover-Mime-Type', required: true, schema: { type: 'string', enum: ['image/png', 'image/jpeg', 'image/webp'] } },
  ], requestBody: { required: true, content: { 'application/octet-stream': { schema: { type: 'string', format: 'binary' } } } }, responses: { '201': { description: 'Immutable private image asset and storage receipt' }, '413': { description: '15 MiB limit exceeded' }, ...errorResponses } },
};
openapi.paths['/api/v1/music/covers/assets/{assetId}/content'] = { get: { parameters: [{ in: 'path', name: 'assetId', required: true, schema: { type: 'string' } }], responses: { '200': { description: 'Private image bytes; requires music:covers scope' }, '401': errorResponses['401'], '403': errorResponses['403'], '404': { description: 'Asset or bytes missing' } } } };
openapi.paths['/api/v1/music/covers/{coverId}'] = { patch: { description: 'Updates drafts only. Candidate images and approved/applied records are immutable; create an edit child instead.', parameters: [{ in: 'path', name: 'coverId', required: true, schema: { type: 'string' } }, { in: 'header', name: 'Idempotency-Key', required: true, schema: { type: 'string', minLength: 8, maxLength: 128 } }], requestBody: { required: true, content: { 'application/json': { schema: { type: 'object', required: ['expectedRevision'], properties: { expectedRevision: { type: 'integer', minimum: 0 }, prompt: { type: 'string', maxLength: 4000 }, refinedPrompt: { type: 'string', maxLength: 4000 }, promptParts: { type: 'object' }, mode: { type: 'string', enum: ['Fast', 'Standard', 'Max'] }, aspectRatio: { type: 'string', enum: ['1:1', '9:16', '16:9'] }, generationType: { type: 'string', enum: ['new', 'edit', 'song-context', 'reference-based'] }, references: { type: 'array', maxItems: 4 } } } } } }, responses: { '200': { description: 'Updated draft and revision receipt' }, ...errorResponses } } };
openapi.paths['/api/v1/music/covers/{coverId}/approve'] = { post: { description: 'Explicitly approves an image candidate bound to its exact song/account/version target and checksum-verified image/audio assets.', parameters: [{ in: 'path', name: 'coverId', required: true, schema: { type: 'string' } }, { in: 'header', name: 'Idempotency-Key', required: true, schema: { type: 'string', minLength: 8, maxLength: 128 } }], requestBody: { required: true, content: { 'application/json': { schema: { type: 'object', required: ['expectedRevision', 'targetKey'], properties: { expectedRevision: { type: 'integer', minimum: 0 }, targetKey: { type: 'string', pattern: '^[a-f0-9]{64}$' } } } } } }, responses: { '200': { description: 'Approved candidate and receipt' }, ...errorResponses } } };
openapi.paths['/api/v1/music/covers/{coverId}/apply'] = { post: { description: 'Applies only approved candidates to the exact targetKey. Replacement is scoped to the same song/account/version target; history is retained.', parameters: [{ in: 'path', name: 'coverId', required: true, schema: { type: 'string' } }, { in: 'header', name: 'Idempotency-Key', required: true, schema: { type: 'string', minLength: 8, maxLength: 128 } }], requestBody: { required: true, content: { 'application/json': { schema: { type: 'object', required: ['expectedRevision', 'targetKey'], properties: { expectedRevision: { type: 'integer', minimum: 0 }, targetKey: { type: 'string', pattern: '^[a-f0-9]{64}$' }, replaceCurrentCoverId: { type: 'string' } } } } } }, responses: { '200': { description: 'Target-bound application event and receipt' }, ...errorResponses } } };

openapi.info.description += ' Persian Music Intelligence uses the shared versioned catalog and project-scoped preflight/QA registry; v0.1 imports preserve exact raw UTF-8 text and never carry production authorization.';
openapi.components.schemas.PersianMusicPreflight = { type: 'object', required: ['projectId', 'workflow', 'stylePrompt', 'approvedLyrics', 'expectedRevision'], properties: { projectId: { type: 'string' }, audioVersionId: { type: 'string', nullable: true }, workflow: { type: 'string', enum: ['full_songcraft', 'production_only'] }, title: { type: 'string', maxLength: 200 }, approvedLyrics: { type: 'string', maxLength: 30000 }, approvedLyricsSha256: { type: 'string', readOnly: true }, styleId: { type: 'integer', minimum: 1, maximum: 16, nullable: true }, catalogVersion: { type: 'string', readOnly: true }, stylePrompt: { type: 'string', maxLength: 999, description: 'Maximum measured in Unicode code points; enforced server-side.' }, genreFamily: { type: 'string' }, form: { type: 'string' }, dastgah: { type: 'string' }, avaz: { type: 'string' }, region: { type: 'string' }, language: { type: 'string' }, meter: { type: 'string' }, tempo: { type: 'number', nullable: true }, vocalStyle: { type: 'string' }, arrangement: { type: 'string' }, energyArc: { type: 'string' }, instrumentRoles: { type: 'array', items: { type: 'string' } }, referenceRights: { type: 'array', items: { type: 'object' } }, manualChecks: { type: 'array', items: { type: 'object' } }, expectedRevision: { type: 'integer', minimum: 0 } } };
openapi.paths['/api/v1/music/persian-intelligence/catalog'] = { get: { description: `Single versioned knowledge catalog; source checksum ${pimiCatalogSnapshot().sourceSha256}; catalog is proposed and not audio-tested.`, responses: { '200': { description: '16 styles, knowledge sections, sources and QA rubric' }, '401': errorResponses['401'], '403': errorResponses['403'] } } };
openapi.paths['/api/v1/music/persian-intelligence/preflights'] = { get: { parameters: [{ in: 'query', name: 'projectId', required: false, schema: { type: 'string' } }], responses: { '200': { description: 'Project-scoped preflight and QA records' }, ...errorResponses } }, post: { parameters: [{ in: 'header', name: 'Idempotency-Key', required: true, schema: { type: 'string', minLength: 8, maxLength: 128 } }], requestBody: { required: true, content: { 'application/json': { schema: { $ref: '#/components/schemas/PersianMusicPreflight' } } } }, responses: { '201': { description: 'Saved preflight in the shared music registry' }, ...errorResponses } } };
openapi.paths['/api/v1/music/persian-intelligence/import-v0.1'] = { post: { description: 'Adapts exact miladsuno.persian-intelligence.v0.1 UTF-8 source text; imported production authorization is rejected.', parameters: [{ in: 'header', name: 'Idempotency-Key', required: true, schema: { type: 'string', minLength: 8, maxLength: 128 } }], requestBody: { required: true, content: { 'application/json': { schema: { type: 'object', required: ['raw', 'expectedRevision'], properties: { raw: { type: 'string', maxLength: 1048576 }, expectedRevision: { type: 'integer', minimum: 0 } } } } } }, responses: { '201': { description: 'Imported record with exact source retained privately' }, ...errorResponses } } };
openapi.paths['/api/v1/music/persian-intelligence/evaluations'] = { post: { description: 'Stores manual evaluation bound to an immutable project/version/audio checksum; missing listening or scores remain incomplete and unknown.', parameters: [{ in: 'header', name: 'Idempotency-Key', required: true, schema: { type: 'string', minLength: 8, maxLength: 128 } }], requestBody: { required: true, content: { 'application/json': { schema: { type: 'object', required: ['projectId', 'preflightId', 'audioVersionId', 'audioSha256', 'expectedRevision'], properties: { projectId: { type: 'string' }, preflightId: { type: 'string' }, audioVersionId: { type: 'string' }, audioSha256: { type: 'string', pattern: '^[a-f0-9]{64}$' }, scores: { type: 'array', minItems: 5, maxItems: 5, items: { type: 'integer', nullable: true } }, listened: { type: 'boolean' }, critical: { type: 'boolean' }, expectedRevision: { type: 'integer', minimum: 0 } } } } } }, responses: { '201': { description: 'Manual QA assessment with incomplete/unknown state preserved' }, ...errorResponses } } };
openapi.paths['/api/v1/music/persian-intelligence/preflights/{id}/export-v0.1'] = { get: { parameters: [{ in: 'path', name: 'id', required: true, schema: { type: 'string', pattern: '^[A-Za-z0-9][A-Za-z0-9_-]{0,79}$' } }], responses: { '200': { description: 'v0.1 JSON export; imported original UTF-8 text is returned byte-for-byte when its stored checksum matches' }, '401': errorResponses['401'], '403': errorResponses['403'], '404': { description: 'Preflight not found' } } } };


openapi.components.securitySchemes.ownerSession={type:'apiKey',in:'cookie',name:'portal_session'};
const outputSecurity = [{ownerSession:[]},{ownerBearer:[]}];
openapi.paths['/api/v1/atelier/projects/{id}'] = {
  get:{
    summary:'Read live Music and Music Video status for an explicitly linked local Atelier project',
    security:outputSecurity,
    parameters:[{in:'path',name:'id',required:true,schema:{type:'string'}}],
    responses:{200:{description:'Connection state and optional project status'},401:errorResponses['401'],
      403:errorResponses['403'],404:{description:'Eligible portal project not found'},503:{description:'Atelier unavailable or credentials rejected'}}
  }
};
for(const preview of [true,false]){
  const required=['x-project-id','x-library-rights'];
  if(!preview)required.push('x-batch-hash');
  openapi.paths['/api/v1/production-outputs/batch'+(preview?'/preview':'')]={post:{
    security:outputSecurity,summary:preview?'Inspect a flat ZIP and its schema 1 manifest':'Archive a reviewed ZIP with one receipt',
    parameters:required.map(name=>({in:'header',name,required:true,schema:{type:'string'}})),
    requestBody:{required:true,content:{'application/zip':{schema:{type:'string',format:'binary'}}}},
    responses:{200:{description:'Preview or existing receipt'},201:{description:'Batch committed'},409:{description:'Conflict'},422:{description:'Invalid ZIP, media or manifest'}}
  }};
}
openapi.paths['/api/v1/production-outputs'] = {
  get:{summary:'Private project media index and production totals',security:outputSecurity,responses:{200:{description:'Registry output metadata and aggregate counts'},403:{description:'Owner access required'}}},
  post:{
    summary:'Archive owner-authorized media with a durable receipt',security:outputSecurity,
    requestBody:{required:true,content:{'application/octet-stream':{schema:{type:'string',format:'binary'}}}},
    parameters:[
      ...['x-project-id','x-output-source','x-output-type','x-library-mime','x-library-name','x-library-sha256','x-library-rights'].map(name=>({in:'header',name,required:true,schema:{type:'string'}})),
      ...['x-output-parent','x-output-prompt','x-output-job'].map(name=>({in:'header',name,schema:{type:'string'}}))
    ],
    responses:{200:{description:'Original artifact and receipt returned'},201:{description:'Artifact and receipt committed'},409:{description:'Metadata or checksum conflict'},422:{description:'Invalid metadata or media'}}
  }
};
openapi.paths['/api/v1/production-outputs/{id}/{action}'] = {
  get:{summary:'Verify and serve a private artifact or its thumbnail',security:outputSecurity,parameters:[
    {in:'path',name:'id',required:true,schema:{type:'string'}},
    {in:'path',name:'action',required:true,schema:{enum:['preview','download','thumbnail']}}
  ],responses:{200:{description:'Verified bytes'},206:{description:'Byte range'},404:{description:'File unavailable'},409:{description:'Checksum mismatch'}}}
};
for(const [kind,extension] of [['film','/{id}/{file}'],['package','/{id}'],['file','/{id}']]){
  openapi.paths['/api/v1/studio/'+kind+extension]={get:{
    security:[{ownerSession:[]},{ownerBearer:[]}],summary:'Authenticated '+kind+' bytes with server digest check',
    parameters:[{name:'id',in:'path',required:true,schema:{type:'string'}},...(kind==='film'?[{name:'file',in:'path',required:true,schema:{type:'string',enum:['movie.mp4','cover.png']}}]:[])],
    responses:{200:{description:'Verified bytes'},403:{description:'Forbidden'},404:{description:'Missing resource'},409:{description:'Digest mismatch'}}
  }};
}
openapi.paths['/api/v1/clients']={get:{summary:'Authenticated capability and route discovery',responses:{200:{description:'milad-client/1'}}}};
for(const op of ['login','logout'])openapi.paths['/api/v1/auth/'+op]={post:{summary:'Private owner session '+op,responses:{200:{description:'Session updated'},401:{description:'Invalid credentials'}}}};
openapi.paths['/api/v1/studio']={
  get:{summary:'Owner registry, asset metadata, shared tasks and version ledger',responses:{200:{description:'Studio snapshot'}}},
  post:{summary:'Revision-bound studio command',parameters:[{in:'header',name:'Idempotency-Key',required:true,schema:{type:'string'}}],responses:{201:{description:'Committed'},200:{description:'Replay'},409:{description:'Stale or conflicting request'},403:{description:'Not authorized'}}}
};
for(const operation of Object.values(openapi.paths['/api/v1/studio']))operation.security=[{ownerSession:[]},{ownerBearer:[]}];
openapi.paths['/api/v1/studio'].post.requestBody={required:true,content:{'application/json':{schema:{
  type:'object',required:['action','projectId','expectedRevision'],
  properties:{action:{type:'string',enum:['create','progress','cover','task','note','draft','approve','import','pair','revoke','captureBatch','previewBatch','newsImport','registerManifest','prompt','catalogReview','catalogMedia','catalogRefer','catalogAssign','catalogConsult','catalogDiscuss','catalogSupervise','catalogConfirm','engineering','timeline','render','cancelFilm','takeMap','songStart','songEdit','songLyrics','songDirection','songApprove','songExport','songLink','review','reviewTasks','measure','chooseAudio']},
    projectId:{type:'string'},expectedRevision:{type:'integer'},entryId:{type:'string'},hash:{type:'string'},dispatch:{type:'boolean',default:false},
    policyHash:{type:'string'},maxMicroUSD:{type:'integer',minimum:1},consent:{type:'boolean',default:false}}
}}}};
openapi.paths['/api/v1/studio/wave/{id}']={get:{security:[{ownerSession:[]},{ownerBearer:[]}],summary:'Verified PCM peak envelopes by channel',parameters:[{name:'id',in:'path',required:true,schema:{type:'string'}}],responses:{200:{description:'Per-channel unsigned peaks, seconds, asset hash'},422:{description:'Invalid or unavailable audio'}}}};
openapi.paths['/api/v1/studio/library/{id}']={get:{security:[{ownerSession:[]},{ownerBearer:[]}],summary:'Download private library attachment',parameters:[{name:'id',in:'path',required:true,schema:{type:'string'}}],responses:{200:{description:'Hash-checked original'},404:{description:'Missing attachment'}}}};
const uploadOp=openapi.paths['/api/v1/studio'].post;
uploadOp.requestBody.content['application/octet-stream']={schema:{type:'string',format:'binary'}};
for(const name of ['X-Project-ID','X-Expected-Revision','X-Film-In','X-Film-Out','X-Film-Role','X-Film-Rights','X-Film-SHA256']){
  uploadOp.parameters.push({name,in:'header',description:'Required for binary film uploads',schema:{type:'string'}});
}
for(const name of ['X-Project-ID','X-Expected-Revision','X-Library-Name','X-Library-Mime','X-Library-Rights','X-Library-Sha256']){
  const existing=uploadOp.parameters.find(h=>h.name===name);
  if(existing)existing.description='Required for binary film and library uploads';
  else uploadOp.parameters.push({name,in:'header',description:'Required for library files',schema:{type:'string'}});
}
// A reviewed, date-specific local feed only. No outbound fetch or account access.
function scheduledNews(at=now()) {
  const hosts=(process.env.MILAD_NEWS_HOSTS||'').split(',').map(h=>h.trim()).filter(Boolean);
  if(PUBLIC_DEMO_MODE||process.env.MILAD_NEWS_SCHEDULE!=='reviewed-files'||!hosts.length)return null;
  const day=News.scheduledDate(at);
  if(!day)return null;
  return withWriteLock(()=>{
    const {db}=loadDb();
    const key=News.scheduleKey(day);
    const prev=db.newsAttempts?.[key];
    if(db.emergencyStop||db.newsRuns?.[key]||prev?.final||prev?.retryAt>Date.parse(at))return null;
    const filename=path.join(RUNTIME,'news-inbox',day+'.json');
    let rows;
    try{
      const meta=fs.lstatSync(filename);
      if(meta.isFile()&&meta.size<=2*1024*1024&&fs.realpathSync(filename)===filename)
        rows=JSON.parse(fs.readFileSync(filename,'utf8'));
    }catch(err){
      // A late drop is not a failed import. Check again within the catch-up window.
      if(err.code==='ENOENT')return null;
    }
    const result=News.tick(db,{at,rows,hosts,authorized:true});
    if(result){
      if(db.newsRuns?.[key]){
        db.newsSnapshot.generatedBy='reviewed-schedule';
        db.newsSnapshot.message='ورودی زمان‌بندی‌شده از منابع مجاز';
      }
      db.revision++;
      persistDb(db);
    }
    return result;
  });
}
function start() {
  const server = http.createServer((req, res) => {
    applySecurityHeaders(res);
    if(!PUBLIC_DEMO_MODE){
      res.setHeader('cache-control','private, no-store');
      if(process.env.MILAD_LOOPBACK_ONLY==='1'&&req.headers.host!=='127.0.0.1:'+PORT)
        return json(res,403,{error:'loopback_required'});
      res.setHeader('x-frame-options','DENY');
      res.setHeader('content-security-policy',"frame-ancestors 'none'; frame-src 'none'");
      // Browser return from the separate Studio origin. No session, response
      // data, query parameters or redirects are accepted on this boundary.
      if(req.method==='GET'&&req.url==='/'&&req.headers['sec-fetch-site']==='cross-site'&&
          req.headers['sec-fetch-mode']==='navigate'&&req.headers['sec-fetch-dest']==='document'&&!req.headers.origin){
        res.writeHead(200,{'content-type':'text/html; charset=utf-8','referrer-policy':'no-referrer'});
        return res.end('<!doctype html><meta charset="utf-8"><a href="/">خانه پورتال</a><script>location.replace("/")</script>');
      }
      if(req.headers['sec-fetch-site']==='cross-site'||
         (req.headers.origin&&![`http://${req.headers.host}`,`https://${req.headers.host}`].includes(req.headers.origin)))
        return json(res,403,{error:'cross_origin_denied'});
      if(!SYNTHETIC_MODE&&!req.url.startsWith('/api/')&&!session(req)){
        if(!['/','/index.html'].includes(req.url.split('?')[0]))return text(res,401,'Private portal');
        res.writeHead(200,{'content-type':'text/html; charset=utf-8'});
        return res.end(`<!doctype html><html dir="rtl" lang="fa"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>ورود به پورتال</title>
          <style>body{background:#061224;color:#ecf7ff;display:grid;place-items:center;min-height:90vh;font:16px Tahoma}form{background:#102239;padding:32px;border-radius:22px;display:grid;gap:18px}button,input{padding:12px;border:0;border-radius:12px}button{background:#5ef0cf}</style>
          <form><h1>ورود به پورتال</h1><label for="key">کلید مالک</label><input id="key" dir="ltr" type="password" autocomplete="current-password" required><button>ورود</button><output role="alert"></output></form>
          <script>document.querySelector('form').onsubmit=async e=>{e.preventDefault();const k=document.querySelector('#key');const r=await fetch('/api/v1/auth/login',{method:'POST',headers:{Authorization:'Bearer '+k.value}});k.value='';if(r.ok)location.reload();else document.querySelector('output').textContent='ورود انجام نشد'}</script></html>`);
      }
    }
    if ((req.url || '').startsWith('/api/')) return api(req, res).catch(e => { if (res.headersSent) { if (SYNTHETIC_MODE) console.error('API handler failed after headers were sent:', e.stack || e); res.destroy(e); return; } apiError(res, e); });
    return serveStatic(req, res);
  });
  if(!PUBLIC_DEMO_MODE&&process.env.MILAD_NEWS_SCHEDULE==='reviewed-files'){
    server.once('listening',()=>{
      const check=()=>Promise.resolve().then(()=>scheduledNews()).catch(()=>console.warn('Scheduled news unavailable'));
      check();
      const timer=setInterval(check,30000);
      timer.unref();
      server.once('close',()=>clearInterval(timer));
    });
  }
  if(!PUBLIC_DEMO_MODE&&!SYNTHETIC_MODE&&process.env.KAMI_ENABLED==='1'){
    const timer=setInterval(()=>kami.tick().catch(()=>console.warn('Kami worker unavailable')),10000);
    timer.unref();
    server.once('close',()=>clearInterval(timer));
  }
  if(!PUBLIC_DEMO_MODE){
    server.once('close',require('./runtime-guard').advertise(RUNTIME,'host'));
    sara.attach(server);
  }
  if(process.env.MILAD_MANAGED==='1'&&require.main===module){
    process.stdin.on('data',b=>{if(b.toString().trim()==='stop')server.close(()=>process.exit(0))});
    process.stdin.on('end',()=>server.close(()=>process.exit(0)));
  }
  server.listen(PORT, HOST, () => console.log(`Milad V7 server listening at http://${HOST}:${PORT}`));
  return server;
}
if (require.main === module) start();
module.exports = { start, scheduledNews, loadDb, persistDb, emptyDb, openapi, RUNTIME, DB_FILE, BACKUP_FILE };
