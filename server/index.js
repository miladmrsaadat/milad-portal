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
const RUNTIME = path.join(ROOT, '.runtime');
const DB_FILE = path.join(RUNTIME, 'v7-db.json');
const AUDIT_FILE = path.join(RUNTIME, 'audit.jsonl');
const TOKEN = process.env.MILAD_DEV_TOKEN || 'milad-v7-synthetic-owner-token';
const MAX_BODY = 2 * 1024 * 1024;

function now() { return new Date().toISOString(); }
function id(prefix) { return `${prefix}_${crypto.randomUUID()}`; }
function sha(value) { return crypto.createHash('sha256').update(JSON.stringify(value)).digest('hex'); }
function emptyDb() { return { schema: 'milad-v7-server/1', revision: 0, projects: [], missions: [], receipts: [], idempotency: {}, emergencyStop: false }; }
function readDb() {
  try { return JSON.parse(fs.readFileSync(DB_FILE, 'utf8')); } catch (_) { return emptyDb(); }
}
function writeDb(db) {
  fs.mkdirSync(RUNTIME, { recursive: true });
  const tmp = `${DB_FILE}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(db, null, 2));
  fs.renameSync(tmp, DB_FILE);
}
function audit(event, details = {}) {
  fs.mkdirSync(RUNTIME, { recursive: true });
  fs.appendFileSync(AUDIT_FILE, JSON.stringify({ at: now(), event, ...details }) + '\n');
}
function json(res, status, value, headers = {}) {
  const body = JSON.stringify(value);
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...headers });
  res.end(body);
}
function text(res, status, value, headers = {}) { res.writeHead(status, { 'content-type': 'text/plain; charset=utf-8', ...headers }); res.end(value); }
function safePath(urlPath) {
  const decoded = decodeURIComponent(urlPath.split('?')[0]);
  const rel = decoded === '/' ? 'index.html' : decoded.replace(/^\/+/, '');
  const target = path.resolve(STATIC_ROOT, rel);
  return target.startsWith(STATIC_ROOT + path.sep) ? target : null;
}
function serveStatic(req, res) {
  const target = safePath(req.url || '/');
  if (!target) return text(res, 400, 'bad path');
  fs.stat(target, (err, stat) => {
    if (err || !stat.isFile()) return text(res, 404, 'not found');
    const ext = path.extname(target).toLowerCase();
    const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.png': 'image/png', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.mp4': 'video/mp4', '.webm': 'video/webm', '.ttf': 'font/ttf' };
    res.writeHead(200, { 'content-type': types[ext] || 'application/octet-stream' });
    fs.createReadStream(target).pipe(res);
  });
}
function body(req) {
  return new Promise((resolve, reject) => {
    let data = ''; let size = 0;
    req.on('data', chunk => { size += chunk.length; if (size > MAX_BODY) { reject(new Error('body too large')); req.destroy(); } else data += chunk; });
    req.on('end', () => { try { resolve(data ? JSON.parse(data) : {}); } catch (_) { reject(new Error('invalid json')); } });
    req.on('error', reject);
  });
}
function auth(req, res) {
  if (req.url === '/api/v1/auth/session' && req.method === 'POST') return true;
  if (req.headers.authorization !== `Bearer ${TOKEN}`) { json(res, 401, { error: 'unauthorized', message: 'Synthetic development session required.' }); return false; }
  return true;
}
function revisionGuard(db, input, res) {
  if (input.expectedRevision != null && Number(input.expectedRevision) !== db.revision) {
    json(res, 409, { error: 'stale_revision', expectedRevision: input.expectedRevision, currentRevision: db.revision });
    return false;
  }
  return true;
}
function receipt(db, operation, payload, status = 'completed') {
  const r = { id: id('rcpt'), operationId: operation.id, operation, status, payloadHash: sha(payload), createdAt: now(), revision: db.revision };
  db.receipts.push(r); return r;
}
function idempotent(db, key, payload, res) {
  if (!key) return null;
  const hash = sha(payload); const old = db.idempotency[key];
  if (!old) return null;
  if (old.payloadHash !== hash) { json(res, 409, { error: 'idempotency_conflict', key }); return false; }
  json(res, 200, { ...old.response, replayed: true }); return true;
}
function storeIdempotent(db, key, payload, response) { if (key) db.idempotency[key] = { payloadHash: sha(payload), response }; }

async function api(req, res) {
  const url = new URL(req.url, `http://${HOST}:${PORT}`);
  const p = url.pathname; const db = readDb();
  if (p === '/api/v1/openapi.json' && req.method === 'GET') return json(res, 200, openapi);
  if (p === '/api/v1/health' && req.method === 'GET') return json(res, 200, { ok: true, schema: db.schema, revision: db.revision, emergencyStop: db.emergencyStop, serverTime: now() });
  if (!auth(req, res)) return;
  if (p === '/api/v1/auth/session' && req.method === 'POST') return json(res, 200, { token: TOKEN, user: { id: 'owner-synthetic', role: 'owner', scope: ['registry:read', 'registry:write', 'missions:write', 'gateway:stop'] }, expiresIn: 3600 });
  if (p === '/api/v1/projects' && req.method === 'GET') return json(res, 200, { revision: db.revision, projects: db.projects });
  if (p === '/api/v1/projects' && req.method === 'POST') {
    let input; try { input = await body(req); } catch (e) { return json(res, 400, { error: e.message }); }
    const key = req.headers['idempotency-key']; const replay = idempotent(db, key, input, res); if (replay !== null) return;
    if (!revisionGuard(db, input, res)) return;
    if (!input.title || typeof input.title !== 'string') return json(res, 422, { error: 'title_required' });
    const project = { id: input.id || id('prj'), title: input.title.trim().slice(0, 200), kind: input.kind || 'project', specialtyId: input.specialtyId || 'tech', status: input.status || 'idea', source: 'v7-server', createdAt: now(), updatedAt: now() };
    db.projects.push(project); db.revision += 1;
    const r = receipt(db, { id: id('op'), type: 'project.create' }, project);
    const response = { project, receipt: r, revision: db.revision }; storeIdempotent(db, key, input, response); audit('project.created', { projectId: project.id, receiptId: r.id }); writeDb(db); return json(res, 201, response);
  }
  if (p === '/api/v1/missions' && req.method === 'GET') return json(res, 200, { revision: db.revision, missions: db.missions, receipts: db.receipts.slice(-50) });
  if (p === '/api/v1/missions' && req.method === 'POST') {
    let input; try { input = await body(req); } catch (e) { return json(res, 400, { error: e.message }); }
    const key = req.headers['idempotency-key']; const replay = idempotent(db, key, input, res); if (replay !== null) return;
    if (!revisionGuard(db, input, res)) return;
    if (!input.title || typeof input.title !== 'string') return json(res, 422, { error: 'title_required' });
    if (db.emergencyStop) return json(res, 423, { error: 'emergency_stop', message: 'Gateway emergency stop is active.' });
    const operation = { id: id('op'), type: 'mission.prepare' };
    const mission = { id: input.id || id('msn'), projectId: input.projectId || null, taskId: input.taskId || null, title: input.title.trim().slice(0, 500), destinationAgent: input.destinationAgent || 'manual', skill: input.skill || 'unselected', workflow: input.workflow || 'prepare_only', deliverables: Array.isArray(input.deliverables) ? input.deliverables.slice(0, 20) : [], attachments: Array.isArray(input.attachments) ? input.attachments.slice(0, 20) : [], referenceUrls: Array.isArray(input.referenceUrls) ? input.referenceUrls.slice(0, 20) : [], engineeringPrompt: input.engineeringPrompt || '', status: 'prepared', createdAt: now(), updatedAt: now() };
    db.missions.push(mission); db.revision += 1;
    const r = receipt(db, operation, mission, 'prepared');
    mission.operationId = operation.id;
    const response = { mission, receipt: r, revision: db.revision }; storeIdempotent(db, key, input, response); audit('mission.prepared', { missionId: mission.id, receiptId: r.id }); writeDb(db); return json(res, 201, response);
  }
  const missionMatch = p.match(/^\/api\/v1\/missions\/([^/]+)$/);
  if (missionMatch && req.method === 'GET') { const m = db.missions.find(x => x.id === missionMatch[1]); return m ? json(res, 200, { mission: m, receipts: db.receipts.filter(r => r.operationId && r.operationId === m.operationId) }) : json(res, 404, { error: 'not_found' }); }
  if (p === '/api/v1/gateway/emergency-stop' && req.method === 'POST') {
    db.emergencyStop = true; db.revision += 1; const r = receipt(db, { id: id('op'), type: 'gateway.emergency-stop' }, { emergencyStop: true }, 'completed'); audit('gateway.emergency_stop', { receiptId: r.id }); writeDb(db); return json(res, 200, { emergencyStop: true, receipt: r, revision: db.revision });
  }
  return json(res, 404, { error: 'not_found' });
}

const openapi = { openapi: '3.0.3', info: { title: 'Milad Unified Workspace V7 API', version: '1.0.0' }, paths: { '/api/v1/health': { get: { responses: { 200: { description: 'health' } } } }, '/api/v1/projects': { get: { responses: { 200: { description: 'projects' } } }, post: { responses: { 201: { description: 'project plus server receipt' }, 409: { description: 'revision/idempotency conflict' } } } }, '/api/v1/missions': { get: { responses: { 200: { description: 'missions and receipts' } } }, post: { responses: { 201: { description: 'prepared mission plus server receipt' } } } }, '/api/v1/gateway/emergency-stop': { post: { responses: { 200: { description: 'server-enforced emergency stop' } } } } } };

const server = http.createServer((req, res) => { if ((req.url || '').startsWith('/api/')) return api(req, res).catch(e => json(res, 500, { error: 'internal_error', message: e.message })); return serveStatic(req, res); });
server.listen(PORT, HOST, () => console.log(`Milad V7 server listening at http://${HOST}:${PORT}`));
