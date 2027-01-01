'use strict';
// Unit tests: provider honesty boundary. Working requires recorded evidence;
// stubs, configuration and authorization alone can never produce it.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const p = require('./provider-status');
const { createToopProviderProbes } = require('./toop-provider-probes');

const error = (code, message, status) => Object.assign(Error(message), { code, status });
const byId = Object.fromEntries(p.PROVIDERS.map(x => [x.id, x]));

// Registry covers every connector named in the MindVault prompt.
assert.deepEqual(p.PROVIDERS.map(x => x.id), ['chrome-bookmarks', 'telegram', 'google-tasks',
  'instagram', 'youtube', 'google-drive', 'chatgpt', 'gemini', 'local-files', 'github', 'generic']);
for (const id of ['chrome-bookmarks', 'telegram', 'instagram', 'chatgpt', 'gemini', 'local-files', 'generic']) {
  assert.equal(byId[id].mode, 'import', id);
}
for (const id of ['google-tasks', 'youtube', 'google-drive', 'github']) {
  assert.equal(byId[id].mode, 'authorization', id);
}

// Fresh state: import-only vs not-configured, nothing working.
for (const provider of p.PROVIDERS) {
  const s = p.publicStatus(provider, null);
  assert.equal(s.state, provider.mode === 'import' ? 'import_only' : 'not_configured', provider.id);
  assert.deepEqual([s.itemCount, s.totalImported, s.lastSyncAt, s.lastTestAt], [null, 0, null, null]);
  assert.ok(p.STATES.includes(s.state) && s.stateLabel);
}

// A stored/hand-edited `state: working` is ignored; state is always derived.
assert.equal(p.deriveState(byId.github, { state: 'working', connected: true }).state, 'not_configured');
assert.equal(p.deriveState(byId.telegram, { state: 'working' }).state, 'import_only');
// Malformed evidence is dropped, not trusted.
assert.equal(p.deriveState(byId.telegram, { lastImport: { at: 'not-a-date', count: 5 } }).state, 'import_only');
assert.equal(p.deriveState(byId.telegram, { lastImport: { at: '2026-12-25T00:00:00Z', count: 0 } }).state, 'import_only');
assert.equal(p.deriveState(byId.github, { lastTest: { outcome: 'ok', at: 'junk' } }).state, 'not_configured');

// Authorization ladder: configured -> authorization_required -> limited
// (authorized but untested) — never working without a read test.
assert.equal(p.deriveState(byId.github, { configured: true }).state, 'authorization_required');
assert.deepEqual(p.deriveState(byId.github, { configured: true, authorized: true }),
  { state: 'limited', reason: 'authorized_untested' });
assert.equal(p.deriveState(byId.github, { configured: true, authorized: true,
  lastTest: { outcome: 'ok', at: '2026-12-25T00:00:00Z', count: 3 } }).state, 'working');
assert.equal(p.deriveState(byId.github, { configured: true, authorized: true,
  lastTest: { outcome: 'ok', at: '2026-12-25T00:00:00Z', limited: true } }).state, 'limited');
assert.deepEqual(p.deriveState(byId.github, { configured: true, authorized: true,
  lastTest: { outcome: 'failed', at: '2026-12-25T00:00:00Z', code: 'auth_expired' } }),
  { state: 'failed', reason: 'auth_expired' });

// Import evidence: count > 0 works; a later failure overrides, a later
// successful import recovers.
const imported = { lastImport: { at: '2026-12-25T01:00:00Z', count: 12 } };
assert.deepEqual(p.deriveState(byId.telegram, imported), { state: 'working', reason: 'import_recorded' });
assert.equal(p.deriveState(byId.telegram, { ...imported,
  lastTest: { outcome: 'failed', at: '2026-12-25T02:00:00Z', code: 'parse_error' } }).state, 'failed');
assert.equal(p.deriveState(byId.telegram, { lastImport: { at: '2026-12-25T03:00:00Z', count: 1 },
  lastTest: { outcome: 'failed', at: '2026-12-25T02:00:00Z', code: 'parse_error' } }).state, 'working');

(async () => {
  const calls = [];
  const probes = createToopProviderProbes({ MILAD_TOOP_GOOGLE_DRIVE_READ_TOKEN: 'synthetic-only' }, async (url, options) => {
    calls.push({ url, options });
    if (calls.length === 2) return new Response('{}', { status: 403 });
    return new Response(JSON.stringify({ files: [{ id: 'one' }], nextPageToken: 'more' }));
  });
  assert.deepEqual(Object.keys(probes), ['google-drive']);
  assert.deepEqual(await probes['google-drive'](), { ok: true, scope: 'drive_file_metadata_preview', count: 1, limited: true });
  assert.deepEqual(await probes['google-drive'](), { ok: false, scope: 'drive_file_metadata_preview', code: 'http_403' });
  assert.ok(calls.every(({ url, options }) => new URL(url).hostname === 'www.googleapis.com' &&
    options.method === 'GET' && options.redirect === 'error' && options.headers.authorization === 'Bearer synthetic-only'));

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'milad-providers-'));
  try {
    let clock = '2026-12-25T10:00:00.000Z';
    const store = p.createProviderStatus({ dir, error, now: () => clock });
    assert.equal(store.list().length, 11);
    assert.ok(store.list().every(x => x.state !== 'working'));

    // Stub read test: reports honestly, records nothing, never working.
    const stub = await store.readTest('github');
    assert.deepEqual([stub.state, stub.tested, stub.lastTestAt], ['not_configured', false, null]);
    assert.equal((await store.readTest('chrome-bookmarks')).state, 'import_only');
    assert.equal(fs.existsSync(path.join(dir, 'provider-status.json')), false);

    // Zero/negative imports are not evidence.
    assert.equal(store.recordImport('telegram', { count: 0 }).state, 'import_only');
    assert.equal(store.recordImport('telegram', { count: -3 }).state, 'import_only');
    // A real import is.
    const after = store.recordImport('telegram', { count: 42 });
    assert.deepEqual([after.state, after.itemCount, after.totalImported, after.lastSyncAt],
      ['working', 42, 42, clock]);
    clock = '2026-12-25T11:00:00.000Z';
    const again = store.recordImport('telegram', { count: 8 });
    assert.deepEqual([again.itemCount, again.totalImported, again.lastImportAt], [8, 50, clock]);

    // Injected probe: only its real result counts.
    const failed = await store.readTest('google-tasks', async () => ({ ok: false, code: 'no_token' }));
    assert.deepEqual([failed.state, failed.tested, failed.lastErrorCode], ['failed', true, 'no_token']);
    const thrown = await store.readTest('google-tasks', async () => { throw Object.assign(Error('x'), { code: 'network_down' }); });
    assert.deepEqual([thrown.state, thrown.lastErrorCode], ['failed', 'network_down']);
    clock = '2026-12-25T12:00:00.000Z';
    const ok = await store.readTest('google-tasks', async () => ({ ok: true, count: 7 }));
    assert.deepEqual([ok.state, ok.itemCount, ok.lastSyncAt, ok.lastErrorCode], ['working', 7, clock, null]);
    const partial = await store.readTest('youtube', async () => ({ ok: true, count: 2, limited: true }));
    assert.equal(partial.state, 'limited');

    // Authorization bookkeeping alone still cannot reach working.
    assert.equal(store.recordAuthorization('github', { configured: true }).state, 'authorization_required');
    assert.equal(store.recordAuthorization('github', { authorized: true }).state, 'limited');

    // Persistence: a fresh store over the same dir derives the same states.
    const reloaded = p.createProviderStatus({ dir, error });
    assert.equal(reloaded.get('telegram').state, 'working');
    assert.equal(reloaded.get('google-tasks').state, 'working');
    assert.equal(reloaded.get('github').state, 'limited');
    assert.equal(reloaded.get('instagram').state, 'import_only');

    // Unknown providers are rejected, never invented.
    assert.throws(() => store.get('myspace'), e => e.status === 422);
    await assert.rejects(() => store.readTest('myspace'), e => e.status === 422);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  console.log('test-provider-status: PASS');
})().catch(e => { console.error(e); process.exitCode = 1; });
