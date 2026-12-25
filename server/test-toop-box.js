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

(async () => {
  try {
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
    await stop(); fs.rmSync(runtime, { recursive: true, force: true });
  }
})();
