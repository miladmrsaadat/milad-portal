'use strict';
const assert = require('assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');

const SERVER = path.join(__dirname, 'index.js');
const { openapi } = require(SERVER);
const TOKEN = 'synthetic-quality-gate-token-2026';
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'milad-v7-qg-'));
let port = 45100 + Math.floor(Math.random() * 500);

async function request(base, route, options = {}) {
  const response = await fetch(base + route, options);
  const data = await response.json().catch(() => ({}));
  return { status: response.status, data };
}
async function start(mode = true, real = false) {
  const runtime = path.join(root, `runtime-${Date.now()}-${Math.random()}`);
  fs.mkdirSync(runtime, { recursive: true });
  const child = spawn(process.execPath, [SERVER], { env: { ...process.env, PORT: String(port), MILAD_RUNTIME_DIR: runtime, ...(mode ? { NODE_ENV: 'development', MILAD_V7_MODE: 'synthetic', MILAD_SYNTHETIC_TOKEN: TOKEN } : { NODE_ENV: 'production', MILAD_V7_MODE: '', MILAD_SYNTHETIC_TOKEN: '', ...(real ? { MILAD_AUTH_TOKEN: 'service-real-token', MILAD_OWNER_TOKEN: 'owner-real-token' } : {}) }) }, stdio: ['ignore', 'pipe', 'pipe'] });
  const base = `http://127.0.0.1:${port}`;
  for (let i = 0; i < 50; i++) { try { const h = await request(base, '/api/v1/health'); if (h.status === 200 || h.status === 503) return { child, base, runtime }; } catch (_) {} await new Promise(r => setTimeout(r, 30)); }
  throw new Error('server did not start');
}
function stop(child) { return new Promise(resolve => { child.once('exit', resolve); child.kill('SIGTERM'); }); }
function auth(token = TOKEN) { return { Authorization: `Bearer ${token}`, 'content-type': 'application/json' }; }
function postHeaders(key, token = TOKEN) { return { ...auth(token), 'Idempotency-Key': key }; }
async function main() {
  const taskSchema = openapi.components.schemas.TaskCreate;
  assert.ok(taskSchema && openapi.paths['/api/v1/tasks'] && openapi.paths['/api/v1/project-aliases'], 'versioned task and alias OpenAPI routes must exist');
  for (const field of ['id','title','expectedRevision','projectId','sourceProjectId','kind','status','category','priority','responsibleAgent','source','dueDate','attachments','notes']) assert.ok(taskSchema.properties[field], `TaskCreate must document ${field}`);
  assert.equal(taskSchema.properties.projectId.nullable, true); assert.equal(taskSchema.properties.responsibleAgent.nullable, true); assert.equal(taskSchema.properties.notes.nullable, true);
  let app = await start(true); const { base } = app;
  let r = await request(base, '/api/v1/auth/session', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' }); assert.equal(r.status, 401, 'session without synthetic proof must fail');
  r = await request(base, '/api/v1/projects', { method: 'GET' }); assert.equal(r.status, 401, 'registry must require auth');
  r = await request(base, '/api/v1/projects', { method: 'POST', headers: { 'content-type': 'application/json', 'Idempotency-Key': 'bad-key-0000' }, body: JSON.stringify({ title: 'x', expectedRevision: 0 }) }); assert.equal(r.status, 401, 'write must require auth');
  r = await request(base, '/api/v1/auth/session', { method: 'POST', headers: { 'content-type': 'application/json', 'X-Milad-Synthetic': '1' }, body: JSON.stringify({ purpose: 'automated-test' }) }); assert.equal(r.status, 200); assert.equal(r.data.synthetic, true);
  r = await request(base, '/api/v1/projects', { method: 'POST', headers: postHeaders('short'), body: JSON.stringify({ title: 'x', expectedRevision: 0 }) }); assert.equal(r.status, 400, 'short idempotency key must fail');
  r = await request(base, '/api/v1/missions', { method: 'POST', headers: postHeaders('invalid-attachment-key'), body: JSON.stringify({ title: 'x', expectedRevision: 0, attachments: [{ name: '../secret', size: 2 }] }) }); assert.equal(r.status, 422, 'invalid attachment metadata must fail');
  r = await request(base, '/api/v1/missions', { method: 'POST', headers: postHeaders('missing-project'), body: JSON.stringify({ title: 'x', projectId: 'does-not-exist', expectedRevision: 0 }) }); assert.equal(r.status, 422, 'unknown project reference must fail');
  const concurrent = await Promise.all(Array.from({ length: 12 }, (_, i) => request(base, '/api/v1/projects', { method: 'POST', headers: postHeaders(`concurrent-${String(i).padStart(4, '0')}`), body: JSON.stringify({ title: `Concurrent ${i}`, expectedRevision: 0, id: `conc_${i}` }) })));
  assert.equal(concurrent.filter(x => x.status === 201).length, 1, 'write mutex plus revision must allow one revision-zero write');
  assert.equal(concurrent.filter(x => x.status === 409).length, 11, 'concurrent stale writes must conflict');
  r = await request(base, '/api/v1/projects', { method: 'POST', headers: postHeaders('replay-key'), body: JSON.stringify({ title: 'Replay', expectedRevision: 1, id: 'replay_project' }) }); assert.equal(r.status, 201);
  const replay = await request(base, '/api/v1/projects', { method: 'POST', headers: postHeaders('replay-key'), body: JSON.stringify({ title: 'Replay', expectedRevision: 1, id: 'replay_project' }) }); assert.equal(replay.status, 200); assert.equal(replay.data.replayed, true);
  r = await request(base, '/api/v1/projects', { method: 'POST', headers: postHeaders('replay-key'), body: JSON.stringify({ title: 'Changed', expectedRevision: 1, id: 'replay_project' }) }); assert.equal(r.status, 409, 'same idempotency key with changed payload must fail');
  const taskPayload = { id: 'task_shared_001', title: 'Shared registry task', projectId: 'replay_project', source: 'quick_capture', category: 'tech', priority: 'high', responsibleAgent: null, notes: null, expectedRevision: 2 };
  const task = await request(base, '/api/v1/tasks', { method: 'POST', headers: postHeaders('shared-task-key'), body: JSON.stringify(taskPayload) }); assert.equal(task.status, 201);
  const unknownProject = await request(base, '/api/v1/tasks', { method: 'POST', headers: postHeaders('unknown-task-project'), body: JSON.stringify({ id:'task_unknown_001', title:'Keep unresolved relation', projectId:'local_project_404', source:'calendar', expectedRevision:3 }) }); assert.equal(unknownProject.status, 409); assert.equal(unknownProject.data.error, 'project_reconciliation_required'); assert.equal(unknownProject.data.localProjectId, 'local_project_404');
  const aliasPayload = { localProjectId:'local_project_001', projectId:'replay_project', expectedRevision:3 };
  r = await request(base, '/api/v1/project-aliases', { method:'POST', headers:postHeaders('project-alias-001'), body:JSON.stringify(aliasPayload) }); assert.equal(r.status, 201); assert.equal(r.data.localProjectId,'local_project_001');
  const mappedPayload = { id:'task_mapped_001', title:'Mapped project task', projectId:'replay_project', sourceProjectId:'local_project_001', source:'calendar', dueDate:'2026-12-20', expectedRevision:4 };
  const mapped = await request(base, '/api/v1/tasks', { method:'POST', headers:postHeaders('mapped-task-001'), body:JSON.stringify(mappedPayload) }); assert.equal(mapped.status,201); assert.equal(mapped.data.task.sourceProjectId,'local_project_001'); assert.equal(mapped.data.task.projectId,'replay_project'); assert.equal(mapped.data.task.responsibleAgent,null);
  const mappedReplay = await request(base, '/api/v1/tasks', { method:'POST', headers:postHeaders('mapped-task-001'), body:JSON.stringify(mappedPayload) }); assert.equal(mappedReplay.status,200); assert.equal(mappedReplay.data.replayed,true); assert.equal(mappedReplay.data.task.id,'task_mapped_001');
  const changedReplay = await request(base, '/api/v1/tasks', { method:'POST', headers:postHeaders('mapped-task-001'), body:JSON.stringify({...mappedPayload,title:'Changed payload'}) }); assert.equal(changedReplay.status,409); assert.equal(changedReplay.data.error,'idempotency_conflict');
  const staleTask = await request(base, '/api/v1/tasks', { method:'POST', headers:postHeaders('stale-task-001'), body:JSON.stringify({id:'task_stale_001',title:'Stale write',expectedRevision:0}) }); assert.equal(staleTask.status,409); assert.equal(staleTask.data.error,'stale_revision');
  const tasksAfter = await request(base,'/api/v1/tasks',{headers:auth()}); assert.equal(tasksAfter.status,200); assert.equal(tasksAfter.data.tasks.length,2,'replay and failed writes must not create duplicate tasks');
  const stopKey = 'emergency-stop-key'; r = await request(base, '/api/v1/gateway/emergency-stop', { method: 'POST', headers: postHeaders(stopKey), body: JSON.stringify({ expectedRevision: 5 }) }); assert.equal(r.status, 200);
  r = await request(base, '/api/v1/missions', { method: 'POST', headers: postHeaders('stopped-mission'), body: JSON.stringify({ title: 'blocked', expectedRevision: 6 }) }); assert.equal(r.status, 423, 'emergency stop must be server enforced');
  await stop(app.child);
  const runtime = app.runtime; app = await start(true); assert.equal(app.runtime !== runtime, true);
  // The new process uses a new runtime by design; explicitly test durable restart on the original runtime below.
  await stop(app.child);
  const same = spawn(process.execPath, [SERVER], { env: { ...process.env, PORT: String(++port), MILAD_RUNTIME_DIR: runtime, NODE_ENV: 'development', MILAD_V7_MODE: 'synthetic', MILAD_SYNTHETIC_TOKEN: TOKEN }, stdio: ['ignore', 'pipe', 'pipe'] });
  const sameBase = `http://127.0.0.1:${port}`; for (let i = 0; i < 50; i++) { try { const h = await request(sameBase, '/api/v1/health'); if (h.status === 200) break; } catch (_) {} await new Promise(r => setTimeout(r, 30)); }
  r = await request(sameBase, '/api/v1/projects', { headers: auth() }); assert.equal(r.status, 200); assert.equal(r.data.projects.length, 2, 'restart must recover persisted projects'); const persistedTasks = await request(sameBase, '/api/v1/tasks', { headers: auth() }); assert.equal(persistedTasks.data.tasks.length, 2, 'stable shared task IDs persist across restart'); assert.equal(persistedTasks.data.tasks.find(x=>x.id==='task_mapped_001').sourceProjectId, 'local_project_001', 'project alias provenance persists'); await stop(same);
  fs.unlinkSync(path.join(runtime, 'v7-db.json'));
  const missingPrimary = spawn(process.execPath, [SERVER], { env: { ...process.env, PORT: String(++port), MILAD_RUNTIME_DIR: runtime, NODE_ENV: 'development', MILAD_V7_MODE: 'synthetic', MILAD_SYNTHETIC_TOKEN: TOKEN }, stdio: ['ignore', 'pipe', 'pipe'] });
  const missingBase = `http://127.0.0.1:${port}`; let missingHealth; for (let i = 0; i < 50; i++) { try { const h = await request(missingBase, '/api/v1/health'); if (h.status === 200 || h.status === 503) { missingHealth = h; break; } } catch (_) {} await new Promise(r => setTimeout(r, 30)); }
  assert.equal(missingHealth.status, 200); assert.equal(missingHealth.data.storageRecovered, true); const restored = await request(missingBase, '/api/v1/projects', { headers: auth() }); assert.equal(restored.data.projects.length, 2, 'deleting primary must recover existing backup'); await stop(missingPrimary);
  // Main-file corruption recovers only from a valid backup; corrupting both files fails closed.
  fs.writeFileSync(path.join(runtime, 'v7-db.json'), '{corrupt');
  let recovered = spawn(process.execPath, [SERVER], { env: { ...process.env, PORT: String(++port), MILAD_RUNTIME_DIR: runtime, NODE_ENV: 'development', MILAD_V7_MODE: 'synthetic', MILAD_SYNTHETIC_TOKEN: TOKEN }, stdio: ['ignore', 'pipe', 'pipe'] });
  const recoveredBase = `http://127.0.0.1:${port}`; let recoveredHealth; for (let i = 0; i < 50; i++) { try { const h = await request(recoveredBase, '/api/v1/health'); if (h.status === 200 || h.status === 503) { recoveredHealth = h; break; } } catch (_) {} await new Promise(r => setTimeout(r, 30)); }
  assert.equal(recoveredHealth.status, 200); assert.equal(recoveredHealth.data.storageRecovered, true); await stop(recovered);
  fs.writeFileSync(path.join(runtime, 'v7-db.json'), '{corrupt'); fs.writeFileSync(path.join(runtime, 'v7-db.json.bak'), '{also-corrupt');
  const broken = spawn(process.execPath, [SERVER], { env: { ...process.env, PORT: String(++port), MILAD_RUNTIME_DIR: runtime, NODE_ENV: 'development', MILAD_V7_MODE: 'synthetic', MILAD_SYNTHETIC_TOKEN: TOKEN }, stdio: ['ignore', 'pipe', 'pipe'] });
  const brokenBase = `http://127.0.0.1:${port}`; for (let i = 0; i < 50; i++) { try { const h = await request(brokenBase, '/api/v1/health'); if (h.status === 503) break; } catch (_) {} await new Promise(r => setTimeout(r, 30)); }
  r = await request(brokenBase, '/api/v1/health'); assert.equal(r.status, 503, 'corruption without valid backup must fail closed'); await stop(broken);
  const real = await start(false, true);
  r = await request(real.base, '/api/v1/gateway/emergency-stop', { method: 'POST', headers: postHeaders('service-stop-key', 'service-real-token'), body: JSON.stringify({ expectedRevision: 0 }) }); assert.equal(r.status, 403, 'service token must not execute owner stop');
  r = await request(real.base, '/api/v1/gateway/emergency-stop', { method: 'POST', headers: postHeaders('owner-stop-key', 'owner-real-token'), body: JSON.stringify({ expectedRevision: 0 }) }); assert.equal(r.status, 200, 'configured owner token must execute emergency stop'); await stop(real.child);
  const prod = await start(false); r = await request(prod.base, '/api/v1/auth/session', { method: 'POST', headers: { 'content-type': 'application/json', 'X-Milad-Synthetic': '1' }, body: JSON.stringify({ purpose: 'automated-test' }) }); assert.equal(r.status, 503, 'synthetic auth must be disabled outside explicit development mode'); await stop(prod.child);
  console.log('QUALITY_GATE_PASS');
  console.log(JSON.stringify({ runtimeRoot: root, checks: ['negative-auth', 'scope-auth', 'schema-validation', 'concurrent-writes', 'payload-bound-idempotency', 'stable-task-id', 'task-openapi-contract', 'explicit-project-reconciliation', 'unassigned-calendar-task', 'task-restart-persistence', 'restart-persistence', 'backup-recovery', 'corruption-fail-closed', 'emergency-stop', 'synthetic-auth-production-disabled'] }, null, 2));
}
main().catch(e => { console.error(e.stack || e); process.exitCode = 1; });
