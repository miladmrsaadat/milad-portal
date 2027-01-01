'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const { spawn } = require('node:child_process');
const { csv, readLedger } = require('./acceptance');

async function main() {
  assert.deepEqual(csv('\uFEFFid,note\r\n1,"comma, quote "" and\nline"\r\n'), [{ id: '1', note: 'comma, quote " and\nline' }]);
  const ledger = readLedger();
  const snapshot = require('../release/ledger')();
  assert.deepEqual(ledger.items.map(item => item.id), Object.keys(snapshot.statuses));
  assert.deepEqual(csv('\uFEFFid,note\r\n1,"رأی\r\nمالک"\r\n'), [{id:'1',note:'رأی\r\nمالک'}]);
  assert.throws(() => csv('id,status\n\n'), /columns/);
  const bad = fs.mkdtempSync(path.join(os.tmpdir(),'ledger-'));
  try {
    fs.copyFileSync(path.join(__dirname,'../release/legacy.csv'),path.join(bad,'legacy.csv'));
    const record = '01.1,P0,verified,الف,ب';
    fs.writeFileSync(path.join(bad,'acceptance.csv'), ['id,priority,status,action,acceptance',record,record].join('\n'));
    assert.throws(() => readLedger(bad), /Invalid acceptance/);
  } finally { fs.rmSync(bad, {recursive:true}); }
  assert.equal(ledger.legacy.length, 957);
  assert.ok(ledger.items.every(item => !Object.hasOwn(item, 'verdict')));
  const pending = csv(fs.readFileSync(path.join(__dirname, '../release/open.csv'), 'utf8'));
  assert.deepEqual(pending.map(row => row.id), ledger.items.filter(item => item.status !== 'verified').map(item => item.id));

  const listener = http.createServer();
  await new Promise(resolve => listener.listen(0, '127.0.0.1', resolve));
  const port = listener.address().port;
  await new Promise(resolve => listener.close(resolve));
  const runtime = fs.mkdtempSync(path.join(os.tmpdir(), 'milad-acceptance-'));
  const base = 'http://127.0.0.1:' + port;
  let child;
  async function start() {
    child = spawn(process.execPath, [path.join(__dirname, 'index.js')], {
      env: { ...process.env, HOST: '127.0.0.1', PORT: String(port), MILAD_RUNTIME_DIR: runtime, NODE_ENV: 'production',
        MILAD_V7_MODE: 'private', MILAD_OWNER_TOKEN: 'synthetic-acceptance-owner', MILAD_AUTH_TOKEN: 'synthetic-acceptance-service' },
      stdio: 'ignore',
    });
    for (let attempt = 0; attempt < 100; attempt++) {
      if (await fetch(base + '/api/v1/health').then(r => r.ok, () => false)) return;
      await new Promise(resolve => setTimeout(resolve, 50));
    }
    throw Error('Portal did not start');
  }
  async function stop() {
    if (!child || child.exitCode !== null) return;
    const exited = new Promise(resolve => child.once('exit', resolve));
    child.kill();
    await exited;
  }
  function call(body, actor = 'owner', origin) {
    return fetch(base + '/api/v1/acceptance', {
      method: body ? 'POST' : 'GET',
      headers: { 'content-type': 'application/json', ...(actor ? { authorization: 'Bearer synthetic-acceptance-' + actor } : {}), ...(origin ? { origin } : {}) },
      body: body && JSON.stringify(body),
    });
  }
  try {
    await start();
    assert.equal((await call(null, '')).status, 401);
    assert.equal((await call(null, 'service')).status, 403);
    const fresh = await (await call()).json();
    assert.equal(fresh.items.length, ledger.items.length);
    assert.equal(fresh.version, ledger.version);
    assert.deepEqual(fresh.votes || {}, {});
    const legacy = { action: 'migrate', decisions: [{ id: 'acc-toop', verdict: 'approved', feedback: 'رأی قدیمی', updatedAt: '2026-12-25' }] };
    for (let i = 0; i < 2; i++) assert.equal(Object.keys((await (await call(legacy)).json()).archivedVotes).length, 1);
    const item = ledger.items.find(row => row.status !== 'verified');
    const vote = { action: 'vote', id: item.id, version: ledger.version, expectedRevision: 0, verdict: 'needs-change', feedback: 'اصلاح نمونه' };
    assert.equal((await call(vote, 'owner', 'https://invalid.example')).status, 403);
    assert.equal((await call({ ...vote, version: 'old' })).status, 409);
    const replies = await Promise.all([call(vote), call({ ...vote, verdict: 'rejected' })]);
    assert.deepEqual(replies.map(r => r.status).sort(), [200, 409]);
    const accepted = (await replies.find(r => r.ok).json()).record;
    const repeated = await call({ ...vote, verdict: accepted.verdict });
    assert.deepEqual((await repeated.json()).record, accepted);
    await stop();
    await start();
    const latest = await (await call()).json();
    assert.equal(Object.keys(latest.votes).length, 1);
    assert.deepEqual(latest.votes[item.id], accepted);
    assert.equal(latest.items.find(row => row.id === item.id).status, item.status);
    assert.equal(Object.values(latest.archivedVotes)[0].id, 'acc-toop');
    assert.equal((await (await fetch(base + '/api/v1/health')).json()).revision, 0);
    console.log('test-acceptance-panel: PASS · ledger, history, owner authorization, concurrent vote, replay, restart');
  } finally {
    await stop();
    fs.rmSync(runtime, { recursive: true, force: true });
  }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
