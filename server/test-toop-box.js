'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');

const TOKEN = 'synthetic-toop-test-token';
const runtime = fs.mkdtempSync(path.join(os.tmpdir(), 'milad-toop-'));
const port = 49100 + Math.floor(Math.random() * 500);
const base = `http://127.0.0.1:${port}`;
const auth = { authorization: 'Bearer ' + TOKEN };
let child;

async function start() {
  child = spawn(process.execPath, [path.join(__dirname, 'index.js')], { env: { ...process.env, PORT: String(port), HOST: '127.0.0.1', MILAD_RUNTIME_DIR: runtime, NODE_ENV: 'development', MILAD_V7_MODE: 'synthetic', MILAD_SYNTHETIC_TOKEN: TOKEN }, stdio: 'ignore' });
  for (let i = 0; i < 100; i++) {
    try { if ((await fetch(base + '/api/v1/health')).ok) return; } catch (_) { /* starting */ }
    await new Promise(r => setTimeout(r, 100));
  }
  throw Error('server did not start');
}
const stop = () => new Promise(r => { child.once('exit', r); child.kill(); });
const call = async (route, options = {}) => {
  const res = await fetch(base + '/api/v1/toop-box' + route, { ...options, headers: { ...auth, ...options.headers } });
  return { res, data: res.headers.get('content-type').includes('json') ? await res.json() : Buffer.from(await res.arrayBuffer()) };
};
const post = text => call('', { method: 'POST', body: JSON.stringify({ text }) });
const upload = (name, body, note = '') => call('/file', { method: 'POST', body, headers: { 'x-toop-name': encodeURIComponent(name), 'x-toop-note': encodeURIComponent(note) } });

// Direct-module unit tests for checklist / project link / convert / export round-trip.
// Run alone with TOOP_BOX_UNIT_ONLY=1 when server/index.js is not in the checkout.
async function unitTests() {
  const { createToopBox } = require('./toop-box');
  const makeBox = (portal) => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'milad-toop-unit-'));
    let body = {};
    const box = createToopBox({ runtime: dir, portal,
      readJsonBody: async () => body,
      json: (res, status, data) => { res.status = status; res.data = data; return data; },
      error: (code, message, status) => Object.assign(Error(message), { code, status }) });
    const call = async (method, pathname, input, canWrite = true) => {
      body = input || {};
      const res = {};
      try { await box.route({ method, headers: {}, resume() {}, on() {} }, res, pathname, canWrite); }
      catch (e) { res.status = e.status || 500; res.data = { error: e.code }; }
      return res;
    };
    return { dir, call };
  };
  const { dir, call } = makeBox(null);
  try {
    const item = (await call('POST', '/api/v1/toop-box', { text: 'ایده‌ی تست\nhttps://example.com/x', source: 'vacuum' })).data.item;
    assert.deepEqual([item.checklist, item.linkedProjectId, item.convertedTaskId, item.prompt], [[], null, null, '']);
    // Checklist + progress sync.
    let patched = (await call('PATCH', '/api/v1/toop-box/item/' + item.id, { progressFromChecklist: true, checklist: [
      { id: 'a', text: 'قدم یک', done: true }, { id: 'a', text: 'قدم دو' }, { text: 'قدم سه', done: false }, { text: '  ' }] })).data.item;
    assert.equal(patched.checklist.length, 3);
    assert.equal(new Set(patched.checklist.map(x => x.id)).size, 3);
    assert.equal(patched.progress, 33);
    patched = (await call('PATCH', '/api/v1/toop-box/item/' + item.id, { checklist: patched.checklist.map((x, i) => ({ ...x, done: i < 2 })) })).data.item;
    assert.equal(patched.progress, 67);
    assert.equal((await call('PATCH', '/api/v1/toop-box/item/' + item.id, { checklist: 'nope' })).status, 422);
    const capped = (await call('PATCH', '/api/v1/toop-box/item/' + item.id, { checklist: Array.from({ length: 150 }, (_, i) => ({ text: 'x'.repeat(400) + i })) })).data.item;
    assert.equal(capped.checklist.length, 100);
    assert.equal(capped.checklist[0].text.length, 300);
    await call('PATCH', '/api/v1/toop-box/item/' + item.id, { checklist: [{ id: 'a', text: 'قدم یک', done: true }, { id: 'b', text: 'قدم دو' }] });
    // Manual slider wins and turns sync off.
    patched = (await call('PATCH', '/api/v1/toop-box/item/' + item.id, { progress: 10 })).data.item;
    assert.deepEqual([patched.progress, patched.progressFromChecklist], [10, false]);
    // Prompt + project link validation.
    patched = (await call('PATCH', '/api/v1/toop-box/item/' + item.id, { prompt: 'پرامپت نمونه', linkedProjectId: 'prj_1', linkedProjectTitle: 'پروژه‌ی یک' })).data.item;
    assert.deepEqual([patched.prompt, patched.linkedProjectId, patched.linkedProjectTitle], ['پرامپت نمونه', 'prj_1', 'پروژه‌ی یک']);
    assert.equal((await call('PATCH', '/api/v1/toop-box/item/' + item.id, { linkedProjectId: '../bad' })).status, 422);
    assert.equal((await call('PATCH', '/api/v1/toop-box/item/' + item.id, { convertedTaskId: 'bad id!' })).status, 422);
    assert.equal((await call('PATCH', '/api/v1/toop-box/item/' + item.id, { checklist: [] }, false)).status, 403);
    // Convert to task (local store), idempotent on repeat.
    const converted = await call('POST', '/api/v1/toop-box/item/' + item.id + '/convert', { mode: 'task' });
    assert.equal(converted.status, 201);
    assert.equal(converted.data.local, true);
    assert.equal(converted.data.item.convertedTaskId, converted.data.task.id);
    assert.equal(converted.data.task.projectId, 'prj_1');
    assert.match(converted.data.task.notes, /☑ قدم یک/);
    const again = await call('POST', '/api/v1/toop-box/item/' + item.id + '/convert', { mode: 'task' });
    assert.deepEqual([again.data.duplicate, again.data.task.id], [true, converted.data.task.id]);
    assert.equal((await call('GET', '/api/v1/toop-box/tasks')).data.tasks.length, 1);
    assert.equal((await call('POST', '/api/v1/toop-box/item/' + item.id + '/convert', { mode: 'nope' })).status, 422);
    assert.equal((await call('POST', '/api/v1/toop-box/item/toop_000000000000000000/convert', { mode: 'task' })).status, 404);
    // Convert to project links the item; repeat is a duplicate.
    const other = (await call('POST', '/api/v1/toop-box', { text: 'ایده‌ی پروژه' })).data.item;
    const project = await call('POST', '/api/v1/toop-box/item/' + other.id + '/convert', { mode: 'project' });
    assert.equal(project.data.item.linkedProjectId, project.data.project.id);
    assert.equal((await call('POST', '/api/v1/toop-box/item/' + other.id + '/convert', { mode: 'project' })).data.duplicate, true);
    // Export v2 -> import into a fresh store -> fields survive; re-import adds nothing.
    const bundle = (await call('GET', '/api/v1/toop-box/export')).data;
    assert.equal(bundle.version, 2);
    assert.equal(bundle.tasks.length, 1);
    const fresh = makeBox(null);
    try {
      assert.equal((await fresh.call('POST', '/api/v1/toop-box/import', bundle)).data.added, 2);
      const restored = (await fresh.call('GET', '/api/v1/toop-box')).data.items.find(x => x.title === item.title);
      assert.deepEqual([restored.checklist.length, restored.prompt, restored.linkedProjectId, restored.convertedTaskId],
        [2, 'پرامپت نمونه', 'prj_1', converted.data.task.id]);
      assert.equal((await fresh.call('POST', '/api/v1/toop-box/import', bundle)).data.added, 0);
      assert.equal((await fresh.call('GET', '/api/v1/toop-box/tasks')).data.tasks.length, 1);
      // A v1 bundle without the new fields still imports with defaults.
      const legacy = await fresh.call('POST', '/api/v1/toop-box/import', { items: [{ title: 'قدیمی', text: 'متن' }] });
      assert.equal(legacy.data.added, 1);
      const old = (await fresh.call('GET', '/api/v1/toop-box')).data.items.find(x => x.title === 'قدیمی');
      assert.deepEqual([old.checklist, old.linkedProjectId, old.convertedTaskId], [[], null, null]);
    } finally { fs.rmSync(fresh.dir, { recursive: true, force: true }); }
    // Portal adapter: real record id is stored, nothing lands in the local store.
    const wired = makeBox({ createTask: async draft => ({ id: 'tsk_portal1', ...draft }) });
    try {
      const seed = (await wired.call('POST', '/api/v1/toop-box', { text: 'تسک پورتالی' })).data.item;
      const made = await wired.call('POST', '/api/v1/toop-box/item/' + seed.id + '/convert', { mode: 'task' });
      assert.deepEqual([made.data.local, made.data.item.convertedTaskId], [false, 'tsk_portal1']);
      assert.equal((await wired.call('GET', '/api/v1/toop-box/tasks')).data.tasks.length, 0);
    } finally { fs.rmSync(wired.dir, { recursive: true, force: true }); }
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}

(async () => {
  try {
    await unitTests();
    if (process.env.TOOP_BOX_UNIT_ONLY === '1') { console.log('test-toop-box unit: PASS'); return; }
    await start();
    assert.equal((await fetch(base + '/api/v1/toop-box')).status, 401);
    const link = (await post('آموزش سونو https://example.com/a')).data.item;
    assert.deepEqual([link.kind, link.category, link.link], ['link', 'موسیقی', 'https://example.com/a']);
    assert.equal((await post('آموزش سونو https://example.com/a')).data.duplicate, true);
    assert.equal((await post('javascript:alert(1)')).data.item.link, '');
    const pdf = (await upload('درس اول.pdf', Buffer.from('%PDF-1.4 test'), 'کپشن')).data.item;
    assert.deepEqual([pdf.kind, pdf.category, pdf.text, pdf.file.mime], ['pdf', 'سند و آموزش', 'کپشن', 'application/pdf']);
    // A page or script is never served with a type the browser would execute.
    const page = (await upload('../../x.html', Buffer.from('<script>1</script>'))).data.item;
    assert.equal(page.file.name.includes('/'), false);
    const got = await call('/file/' + page.id);
    assert.equal(got.res.headers.get('content-type'), 'application/octet-stream');
    assert.match(got.res.headers.get('content-disposition'), /^attachment/);
    assert.equal(got.data.toString(), '<script>1</script>');
    assert.equal((await upload('empty.txt', Buffer.alloc(0))).res.status, 422);
    assert.equal((await call('/item/' + pdf.id, { method: 'PATCH', body: JSON.stringify({ title: 'تازه', thumb: 'javascript:1' }) })).data.item.thumb, '');
    // Vacuum source, progress/priority/favorite/tags, export + idempotent import.
    const vac = (await call('', { method: 'POST', body: JSON.stringify({ text: 'صفحه‌ی نمونه\nhttps://example.com/vacuum', source: 'vacuum' }) })).data.item;
    assert.equal(vac.source, 'vacuum');
    const patched = (await call('/item/' + vac.id, { method: 'PATCH', body: JSON.stringify({ progress: 80, priority: 'high', favorite: true, tags: ['توپ'] }) })).data.item;
    assert.deepEqual([patched.progress, patched.priority, patched.favorite, patched.tags], [80, 'high', true, ['توپ']]);
    assert.equal((await call('/item/' + vac.id, { method: 'PATCH', body: JSON.stringify({ progress: 140 }) })).data.item.progress, 100);
    const bundle = (await call('/export')).data;
    assert.equal(bundle.app, 'milad-toop');
    const reimport = (await call('/import', { method: 'POST', body: JSON.stringify({ items: bundle.items }) })).data;
    assert.equal(reimport.added, 0);
    await call('/item/' + link.id, { method: 'DELETE' });
    await stop(); await start();
    const after = (await call('')).data.items;
    assert.equal(after.length, 4);
    assert.equal(after.find(x => x.id === pdf.id).title, 'تازه');
    assert.equal(fs.readdirSync(path.join(runtime, 'toop-box', 'files')).length, 2);
    console.log('test-toop-box: PASS');
  } catch (e) {
    console.error(e); process.exitCode = 1;
  } finally {
    if (child) await stop(); fs.rmSync(runtime, { recursive: true, force: true });
  }
})();
