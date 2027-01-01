'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');

const SERVER = path.join(__dirname, 'index.js');
const { openapi } = require(SERVER);
const TOKEN = 'synthetic-task-update-test-token';
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'milad-v7-task-update-'));
let port = 46100 + Math.floor(Math.random() * 800);
let app = null;

async function request(base, route, options = {}) {
  const response = await fetch(base + route, options);
  return { status: response.status, data: await response.json().catch(() => ({})) };
}
async function start(runtime) {
  const nextPort = ++port;
  const child = spawn(process.execPath, [SERVER], {
    env: { ...process.env, PORT: String(nextPort), MILAD_RUNTIME_DIR: runtime, NODE_ENV: 'development', MILAD_V7_MODE: 'synthetic', MILAD_SYNTHETIC_TOKEN: TOKEN },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  const base = `http://127.0.0.1:${nextPort}`;
  for (let attempt = 0; attempt < 100; attempt++) {
    try {
      const health = await request(base, '/api/v1/health');
      if (health.status === 200) return { child, base, runtime };
    } catch (_) {}
    await new Promise(resolve => setTimeout(resolve, 30));
  }
  child.kill('SIGTERM');
  throw new Error('task update server did not start');
}
function stop(child) {
  if (!child || child.exitCode !== null) return Promise.resolve();
  return new Promise(resolve => { child.once('exit', resolve); child.kill('SIGTERM'); });
}
function headers(token = TOKEN) { return { Authorization: `Bearer ${token}`, 'content-type': 'application/json' }; }
function postHeaders(key) { return { ...headers(), 'Idempotency-Key': key }; }
function patchHeaders(key) { return { ...headers(), 'Idempotency-Key': key }; }
function jsonBody(method, body, key) { return { method, headers: method === 'PATCH' ? patchHeaders(key) : postHeaders(key), body: JSON.stringify(body) }; }

async function main() {
  try {
    const runtime = path.join(root, 'runtime');
    fs.mkdirSync(runtime, { recursive: true });
    app = await start(runtime);

    let result = await request(app.base, '/api/v1/tasks/task_update_primary', { method: 'PATCH', headers: { 'content-type': 'application/json', 'Idempotency-Key': 'unauthorized-task-update' }, body: JSON.stringify({ expectedRevision: 0, status: 'referred', responsibleAgent: 'sara' }) });
    assert.equal(result.status, 401, 'task updates require authenticated registry access');

    const project = await request(app.base, '/api/v1/projects', jsonBody('POST', { id: 'task_update_project', title: 'Synthetic update fixture', expectedRevision: 0 }, 'task-update-project-001'));
    assert.equal(project.status, 201);
    const alias = await request(app.base, '/api/v1/project-aliases', jsonBody('POST', { localProjectId: 'local_task_update_project', projectId: 'task_update_project', expectedRevision: 1 }, 'task-update-alias-001'));
    assert.equal(alias.status, 201);
    const attachment = { name: 'fixture.txt', size: 7, type: 'text/plain', sha256: 'a'.repeat(64) };
    const created = await request(app.base, '/api/v1/tasks', jsonBody('POST', {
      id: 'task_update_primary', title: 'Synthetic referral', projectId: 'task_update_project', sourceProjectId: 'local_task_update_project',
      status: 'draft', category: 'referral', priority: 'high', responsibleAgent: null, dueDate: '2026-12-20', notes: 'synthetic notes',
      attachments: [attachment], expectedRevision: 2,
    }, 'task-update-create-001'));
    assert.equal(created.status, 201);
    const createdTask = created.data.task;
    const second = await request(app.base, '/api/v1/tasks', jsonBody('POST', {
      id: 'task_update_secondary', title: 'Second synthetic task', status: 'draft', expectedRevision: 3,
    }, 'task-update-create-002'));
    assert.equal(second.status, 201);

    const patchBody = { expectedRevision: 4, status: 'referred', responsibleAgent: 'sara' };
    const updated = await request(app.base, '/api/v1/tasks/task_update_primary', jsonBody('PATCH', patchBody, 'task-update-patch-001'));
    assert.equal(updated.status, 200);
    assert.equal(updated.data.task.id, createdTask.id);
    assert.equal(updated.data.task.status, 'referred');
    assert.equal(updated.data.task.responsibleAgent, 'sara');
    assert.equal(updated.data.task.createdAt, createdTask.createdAt);
    assert.equal(updated.data.task.projectId, createdTask.projectId);
    assert.equal(updated.data.task.sourceProjectId, createdTask.sourceProjectId);
    assert.deepEqual(updated.data.task.attachments, [attachment]);
    assert.equal(updated.data.task.title, createdTask.title);
    assert.equal(updated.data.task.notes, createdTask.notes);
    assert.equal(updated.data.task.history.length, 1);
    assert.deepEqual(updated.data.task.history[0].changedFields, ['status', 'responsibleAgent']);
    assert.equal(updated.data.receipt.operation.type, 'task.update');
    assert.equal(updated.data.receipt.operation.taskId, createdTask.id);
    assert.equal(updated.data.revision, 5);
    assert.equal(updated.data.task.revision, 5);

    const replay = await request(app.base, '/api/v1/tasks/task_update_primary', jsonBody('PATCH', patchBody, 'task-update-patch-001'));
    assert.equal(replay.status, 200, 'replay must precede stale global-revision validation');
    assert.equal(replay.data.replayed, true);
    assert.equal(replay.data.receipt.id, updated.data.receipt.id);
    assert.equal(replay.data.task.history.length, 1);

    const crossTarget = await request(app.base, '/api/v1/tasks/task_update_secondary', jsonBody('PATCH', patchBody, 'task-update-patch-001'));
    assert.equal(crossTarget.status, 409, 'a key reused for another task cannot replay the first task response');
    assert.equal(crossTarget.data.error, 'idempotency_conflict');
    const changedPayload = await request(app.base, '/api/v1/tasks/task_update_primary', jsonBody('PATCH', { ...patchBody, status: 'accepted' }, 'task-update-patch-001'));
    assert.equal(changedPayload.status, 409, 'a changed payload under the same key must conflict');
    assert.equal(changedPayload.data.error, 'idempotency_conflict');

    const stale = await request(app.base, '/api/v1/tasks/task_update_secondary', jsonBody('PATCH', { expectedRevision: 4, status: 'accepted' }, 'task-update-stale-001'));
    assert.equal(stale.status, 409);
    assert.equal(stale.data.error, 'stale_revision');
    const invalidValue = await request(app.base, '/api/v1/tasks/task_update_secondary', jsonBody('PATCH', { expectedRevision: 5, status: 'launched' }, 'task-update-invalid-001'));
    assert.equal(invalidValue.status, 422);
    assert.equal(invalidValue.data.error, 'invalid_status');
    const invalidField = await request(app.base, '/api/v1/tasks/task_update_secondary', jsonBody('PATCH', { expectedRevision: 5, projectId: 'different_project' }, 'task-update-field-001'));
    assert.equal(invalidField.status, 422, 'immutable or non-allowlisted fields must be rejected');

    const persistedRuntime = app.runtime;
    await stop(app.child);
    app = await start(persistedRuntime);
    let listing = await request(app.base, '/api/v1/tasks', { headers: headers() });
    assert.equal(listing.status, 200);
    const persisted = listing.data.tasks.find(task => task.id === 'task_update_primary');
    assert.equal(persisted.status, 'referred');
    assert.equal(persisted.responsibleAgent, 'sara');
    assert.equal(persisted.history.length, 1);
    assert.deepEqual(persisted.attachments, [attachment]);

    const stopResult = await request(app.base, '/api/v1/gateway/emergency-stop', jsonBody('POST', { expectedRevision: 5 }, 'task-update-stop-001'));
    assert.equal(stopResult.status, 200);
    const stoppedPatch = await request(app.base, '/api/v1/tasks/task_update_secondary', jsonBody('PATCH', { expectedRevision: 6, status: 'referred', responsibleAgent: 'sara' }, 'task-update-stopped-001'));
    assert.equal(stoppedPatch.status, 423);
    assert.equal(stoppedPatch.data.error, 'emergency_stop');

    const envelope = JSON.parse(fs.readFileSync(path.join(runtime, 'v7-db.json'), 'utf8'));
    const db = envelope.payload;
    const updatedReceipts = db.receipts.filter(receipt => receipt.operation && receipt.operation.type === 'task.update');
    assert.equal(updatedReceipts.length, 1, 'replays and failed attempts must not duplicate the operation receipt');
    assert.equal(db.tasks.find(task => task.id === 'task_update_primary').history.length, 1, 'replays must not append duplicate history');
    const auditEvents = fs.readFileSync(path.join(runtime, 'audit.jsonl'), 'utf8').trim().split('\n').map(line => JSON.parse(line)).filter(event => event.event === 'task.updated');
    assert.equal(auditEvents.length, 1, 'exactly one audit event must be written for the update');
    assert.equal(db.taskUpdateIdempotency['task-update-patch-001'].response.receipt.id, updated.data.receipt.id);

    const patchOpenApi = openapi.paths['/api/v1/tasks/{id}'].patch;
    assert.ok(patchOpenApi.parameters.some(parameter => parameter.in === 'header' && parameter.name === 'Idempotency-Key' && parameter.required));
    assert.equal(openapi.components.schemas.TaskUpdate.additionalProperties, false);
    console.log('TASK_UPDATE_TEST_PASS');
    console.log(JSON.stringify({ checks: ['authorized-assignment-status', 'stable-fields-and-attachments', 'same-target-idempotent-replay', 'cross-target-key-isolation', 'changed-payload-conflict', 'stale-revision', 'invalid-field', 'unauthorized-access', 'emergency-stop', 'restart-persistence', 'no-duplicate-history-receipt-audit', 'openapi-contract'] }, null, 2));
  } finally {
    if (app) await stop(app.child);
    fs.rmSync(root, { recursive: true, force: true });
  }
}

main().catch(error => { console.error(error.stack || error); process.exitCode = 1; });
