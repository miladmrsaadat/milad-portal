'use strict';

const assert = require('assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

async function main() {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'portal-v7-demo-test-'));
  const runtime = path.join(temp, 'runtime-must-not-exist');
  process.env.NODE_ENV = 'production';
  process.env.MILAD_V7_MODE = 'public-demo';
  process.env.MILAD_RUNTIME_DIR = runtime;
  process.env.HOST = '127.0.0.1';
  process.env.PORT = '0';

  const { start } = require('./index');
  const server = start();
  await new Promise((resolve, reject) => { server.once('listening', resolve); server.once('error', reject); });
  const base = `http://127.0.0.1:${server.address().port}`;
  const get = async (route) => fetch(base + route);
  const banned = /VieraTeb|PERSIAN_MUSE|MiladSuno|Milagram|Shahgol Duel|Sara Voice Assistant|miladmrsaadat\.chatgpt\.site|میلاد سعادت/i;
  const assertHeaders = (response) => {
    assert.equal(response.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(response.headers.get('referrer-policy'), 'strict-origin-when-cross-origin');
    assert.match(response.headers.get('permissions-policy') || '', /camera=\(\)/);
    assert.match(response.headers.get('content-security-policy') || '', /connect-src 'self'/);
    assert.match(response.headers.get('content-security-policy') || '', /img-src 'self' data: blob:/);
    assert.equal(response.headers.get('access-control-allow-origin'), null);
  };

  try {
    const health = await get('/api/v1/health');
    assert.equal(health.status, 200);
    assertHeaders(health);
    const healthBody = await health.json();
    assert.equal(healthBody.mode, 'public-demo');
    assert.equal(healthBody.readOnly, true);
    assert.equal(healthBody.syntheticDataOnly, true);

    for (const route of ['/api/v1/projects', '/api/v1/tasks', '/api/v1/missions']) {
      const response = await get(route);
      assert.equal(response.status, 200, route);
      assertHeaders(response);
      const content = await response.text();
      assert.equal(banned.test(content), false, `private fixture text in ${route}`);
      assert.match(content, /demo_/);
      assert.match(content, /synthetic-public-demo|نمونهٔ ساختگی|ساختگی|دادهٔ نمایشی/);
    }

    const newsSnapshot = await get('/api/v1/news/snapshot');
    assert.equal(newsSnapshot.status, 200);
    assertHeaders(newsSnapshot);
    const news = await newsSnapshot.json();
    assert.equal(news.state, 'demo');
    assert.equal(news.schedule.enabled, false);
    assert.equal(news.schedule.timeZone, 'Asia/Tehran');
    assert.equal(news.categories.length, 15);
    assert.ok(news.categories.every((category) => category.items.length === 3 && category.items.every((item) => item.originalUrl === null && item.itemType === 'synthetic-placeholder')));

    for (const route of ['/api/v1/music/audio/capabilities', '/api/v1/music/audio/assets', '/api/v1/music/audio/analyses', '/api/v1/music/covers/capabilities', '/api/v1/music/covers', '/api/v1/music/persian-intelligence/catalog', '/api/v1/music/persian-intelligence/preflights']) {
      const response = await get(route);
      assert.equal(response.status, 200, route);
      assertHeaders(response);
      const content = await response.text();
      assert.equal(banned.test(content), false, `private fixture text in ${route}`);
    }

    const shell = await get('/');
    assert.equal(shell.status, 200);
    assertHeaders(shell);
    const html = await shell.text();
    assert.match(html, /دموی عمومی Portal V7/);
    assert.match(html, /public-demo-data\.js/);
    assert.doesNotMatch(html, /<script src="assets\/js\/data\.js"><\/script>/);
    assert.doesNotMatch(html, /assets\/brand\//);
    assert.match(html, /assets\/public-demo\/portal-mark\.svg/);
    assert.equal(banned.test(html), false);

    for (const [route, expected] of [
      ['/assets/js/public-demo-data.js', 200],
      ['/assets/css/portal.css', 200],
      ['/assets/public-demo/portal-mark.svg', 200],
      ['/assets/js/data.js', 404],
      ['/assets/js/data.js?cache=1', 404],
      ['/assets/brand/logo-256.png', 404],
      ['/assets/girls/01.webp', 404],
      ['/assets/media/sara.webp', 404],
      ['/assets/media/01-tech-developer-poster.webp', 404],
      ['/assets/media/01-tech-developer.mp4', 404],
      ['/assets/js/app.js.map', 404],
      ['/MIGRATION-REPORT.md', 404],
      ['/README.md', 404],
      ['/docs/AUDIO-ASTRA-INTEGRATION.md', 404],
      ['/manus-routes.json', 200],
      ['/assets/../MIGRATION-REPORT.md', 404],
    ]) {
      const response = await get(route);
      assert.equal(response.status, expected, route);
      assertHeaders(response);
      const body = await response.text();
      if (expected === 200) assert.equal(banned.test(body), false, `private identifier exposed by ${route}`);
    }

    const mutationCases = [
      ['POST', '/api/v1/auth/session'],
      ['POST', '/api/v1/projects'],
      ['POST', '/api/v1/tasks'],
      ['POST', '/api/v1/missions'],
      ['POST', '/api/v1/gateway/emergency-stop'],
      ['PATCH', '/api/v1/tasks/demo_task_01'],
      ['PUT', '/api/v1/projects/demo_project_01'],
      ['DELETE', '/api/v1/projects/demo_project_01'],
      ['OPTIONS', '/api/v1/projects'],
      ['POST', '/api/v1/music/audio/assets'],
      ['POST', '/api/v1/music/audio/analyses'],
      ['POST', '/api/v1/music/covers/assets'],
      ['POST', '/api/v1/music/persian-intelligence/preflights'],
      ['POST', '/api/v1/news/snapshot'],
    ];
    for (const [method, route] of mutationCases) {
      const response = await fetch(base + route, { method, headers: { 'content-type': 'application/octet-stream' }, body: method === 'OPTIONS' ? undefined : 'synthetic-test-body' });
      assert.equal(response.status, 405, `${method} ${route}`);
      assert.equal(response.headers.get('allow'), 'GET');
      assertHeaders(response);
      const body = await response.json();
      assert.equal(body.error, 'demo_read_only');
    }

    const hiddenOpenApi = await get('/api/v1/openapi.json');
    assert.equal(hiddenOpenApi.status, 404);
    assertHeaders(hiddenOpenApi);
    assert.equal(fs.existsSync(runtime), false, 'public demo created persistence/audit/runtime storage');
    console.log(`PASS public-demo: ${mutationCases.length} mutation methods rejected; synthetic GETs, static allowlist, headers and zero persistence verified.`);
  } finally {
    await new Promise(resolve => server.close(resolve));
    fs.rmSync(temp, { recursive: true, force: true });
  }
}

main().catch(error => { console.error(error.stack || error); process.exitCode = 1; });
