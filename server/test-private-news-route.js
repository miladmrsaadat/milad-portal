'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

async function main() {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'portal-v7-private-news-'));
  process.env.NODE_ENV = 'development';
  process.env.MILAD_V7_MODE = 'synthetic';
  process.env.MILAD_SYNTHETIC_TOKEN = 'private-news-test-token';
  process.env.MILAD_RUNTIME_DIR = path.join(temp, 'runtime');
  process.env.HOST = '127.0.0.1';
  process.env.PORT = '0';

  const { start } = require('./index');
  const server = start();
  await new Promise((resolve, reject) => {
    server.once('listening', resolve);
    server.once('error', reject);
  });
  const base = `http://127.0.0.1:${server.address().port}`;

  try {
    const unauthorized = await fetch(`${base}/api/v1/news/snapshot`);
    assert.equal(unauthorized.status, 401);
    assert.equal((await unauthorized.json()).error, 'unauthorized');

    const invalid = await fetch(`${base}/api/v1/news/snapshot`, {
      headers: { authorization: 'Bearer wrong-token' },
    });
    assert.equal(invalid.status, 401);
    assert.equal((await invalid.json()).error, 'unauthorized');

    const authorized = await fetch(`${base}/api/v1/news/snapshot`, {
      headers: { authorization: 'Bearer private-news-test-token' },
    });
    assert.equal(authorized.status, 200);
    const snapshot = await authorized.json();
    assert.equal(snapshot.state, 'unavailable');
    assert.equal(snapshot.categories.length, 15);
    assert.ok(snapshot.categories.every((category) => category.state === 'unavailable' && category.items.length === 0));
    assert.equal(JSON.stringify(snapshot).includes('synthetic-placeholder'), false);
    assert.equal(JSON.stringify(snapshot).includes('demo_'), false);

    console.log('PASS private-news-route: unauthenticated and invalid-token requests return 401; authorized private request returns an empty unavailable snapshot without demo fixtures.');
  } finally {
    await new Promise((resolve) => server.close(resolve));
    fs.rmSync(temp, { recursive: true, force: true });
    delete process.env.MILAD_SYNTHETIC_TOKEN;
  }
}

main().catch((error) => {
  console.error(error.stack || error);
  process.exitCode = 1;
});
