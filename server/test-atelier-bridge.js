'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createServer } = require('node:http');
const { createAtelierBridge } = require('./atelier-bridge');

const fixture = {
  project_id: 'music-test',
  atelier_project_id: 123,
  title: 'آزمون آتلیه',
  stage: 'FINAL_ARCHIVED',
  manifest_status: 'READY_FOR_MIX_MASTER',
  music: { winner_locked: true, mix_completed: true, final_archived: true },
  music_video: { teaser_ready: true, clips: 4 },
  links: { music: 'https://discard.invalid' }
};

async function serve(t, callback) {
  const server = createServer(callback);
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  return 'http://127.0.0.1:' + server.address().port;
}

function reply(res, status, data) {
  res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' });
  res.end(JSON.stringify(data));
}

async function portal(t, env) {
  const loadDb = () => ({ db: { projects: [{ id: 'music-test', kind: 'music' }, { id: 'task-test', kind: 'project' }] } });
  const handler = createAtelierBridge({ loadDb, json: reply, env });
  const url = await serve(t, (req, res) => handler(req, res, new URL(req.url, 'http://localhost').pathname));
  return url + '/api/v1/atelier/projects/';
}

test('bridge projects real local HTTP status and uses only the scoped credential', async t => {
  let deliveries = [];
  const atelier = await serve(t, (req, res) => {
    deliveries.push({ path: req.url, authorization: req.headers.authorization, cookie: req.headers.cookie });
    reply(res, 200, fixture);
  });
  const url = await portal(t, { MILAD_ATELIER_ORIGIN: atelier, MILAD_ATELIER_PORTAL_TOKEN: 'fixture-scope' });
  const result = await fetch(url + 'music-test', {
    headers: { authorization: 'Bearer portal-owner', cookie: 'portal=fixture-owner' }
  });
  assert.equal(result.status, 200);
  assert.equal(result.headers.get('cache-control'), 'no-store');
  const body = await result.json();
  assert.equal(body.state, 'linked');
  assert.equal(body.atelierProjectId, 123);
  assert.deepEqual(body.music, { winnerLocked: true, mixCompleted: true, finalArchived: true });
  assert.deepEqual(body.musicVideo, { teaserReady: true, clips: 4 });
  const alias = atelier.replace('127.0.0.1', 'localhost');
  assert.deepEqual(body.links, {
    music: alias + '/#/project/123',
    musicVideo: alias + '/#/project/123?studio=video',
    mix: alias + '/#/master/123'
  });
  assert.deepEqual(deliveries, [{
    path: '/api/portal/studio/music-test', authorization: 'Bearer fixture-scope', cookie: undefined
  }]);
  assert.equal((await fetch(url + 'task-test')).status, 404);
  assert.equal((await fetch(url + 'music-test', { method: 'POST' })).status, 405);
  assert.equal(deliveries.length, 1);
});

test('bridge handles access, disconnect, invalid responses and redirects without following them', async t => {
  let mode = 'unlinked';
  let redirected = false;
  const atelier = await serve(t, (req, res) => {
    if (req.url === '/redirected') {
      redirected = true;
      return reply(res, 200, {});
    }
    if (mode === 'unlinked') return reply(res, 404, {});
    if (mode === 'denied') return reply(res, 403, { secret: 'provider details' });
    if (mode === 'mismatch') return reply(res, 200, { ...fixture, project_id: 'wrong-id' });
    if (mode === 'oversized') return reply(res, 200, { ...fixture, ignored: 'x'.repeat(32 * 1024) });
    if (mode === 'disconnect') return req.destroy();
    res.writeHead(302, { location: '/redirected' });
    res.end();
  });
  const url = await portal(t, { MILAD_ATELIER_ORIGIN: atelier, MILAD_ATELIER_PORTAL_TOKEN: 'fixture-scope' });
  const get = async (state, expected, status) => {
    mode = state;
    const r = await fetch(url + 'music-test');
    assert.equal(r.status, status);
    assert.deepEqual(await r.json(), expected);
  };
  await get('unlinked', { state: 'unlinked', launch: atelier.replace('127.0.0.1', 'localhost') + '/' }, 200);
  await get('denied', { error: 'atelier_access_denied' }, 503);
  for (const state of ['mismatch', 'oversized', 'disconnect', 'redirect']) {
    await get(state, { error: 'atelier_unavailable' }, 503);
  }
  assert.equal(redirected, false);
});

test('bridge remains disabled with missing token or non-loopback URL', async t => {
  for (const env of [{}, { MILAD_ATELIER_ORIGIN: 'https://example.invalid', MILAD_ATELIER_PORTAL_TOKEN: 'fixture-scope' }]) {
    const url = await portal(t, env);
    const result = await fetch(url + 'music-test');
    assert.equal(result.status, 200);
    assert.deepEqual(await result.json(), { state: 'not_configured' });
  }
});
