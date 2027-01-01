'use strict';

const assert = require('node:assert/strict');
const News = require('./news-hub');

assert.equal(News.CATEGORIES.length, 15);
assert.equal(new Set(News.CATEGORIES.map((item) => item.id)).size, 15);
assert.deepEqual({ enabled: News.SCHEDULE.enabled, hour: News.SCHEDULE.hour, minute: News.SCHEDULE.minute, timeZone: News.SCHEDULE.timeZone }, { enabled: false, hour: 23, minute: 0, timeZone: 'Asia/Tehran' });
assert.equal(News.scheduleKey('2026-12-16', 'Asia/Tehran'), '2026-12-16|Asia/Tehran|news.daily-snapshot');
assert.notEqual(News.scheduleKey('2026-12-16', 'UTC'), News.scheduleKey('2026-12-16', 'Asia/Tehran'));
assert.throws(() => News.scheduleKey('2026-02-30'), /valid YYYY-MM-DD/);
assert.throws(() => News.scheduleKey('2026-12-16', 'Not/AZone'), /IANA timezone/);

const ledger = News.createRunLedger();
const first = ledger.claim('2026-12-16');
assert.equal(first.accepted, true);
assert.equal(first.run.attempts, 1);
assert.equal(ledger.claim('2026-12-16').reason, 'already_running');
ledger.finish(first.key, 'failed', '2026-12-16T20:00:00.000Z');
for (let attempt = 2; attempt <= 3; attempt += 1) {
  const retry = ledger.claim('2026-12-16');
  assert.equal(retry.accepted, true);
  assert.equal(retry.run.attempts, attempt);
  ledger.finish(retry.key, attempt === 3 ? 'partial' : 'failed', `2026-12-16T20:0${attempt}:00.000Z`);
}
assert.equal(ledger.claim('2026-12-16').reason, 'already_final');
const exhausted = News.createRunLedger();
for (let attempt = 0; attempt < 3; attempt += 1) {
  const run = exhausted.claim('2026-12-17');
  exhausted.finish(run.key, 'failed');
}
assert.equal(exhausted.claim('2026-12-17').reason, 'retry_limit');
assert.throws(() => ledger.finish(first.key, 'running'), /completed, partial, or failed/);

assert.equal(News.safeSourceUrl('https://news.example.test/feed.xml', ['news.example.test']), true);
assert.equal(News.safeSourceUrl('https://news.example.test.evil/feed.xml', ['news.example.test']), false);
assert.equal(News.safeSourceUrl('http://news.example.test/feed.xml', ['news.example.test']), false);
assert.equal(News.safeSourceUrl('https://user:pass@news.example.test/feed.xml', ['news.example.test']), false);
assert.equal(News.safeSourceUrl('https://127.0.0.1/private', ['127.0.0.1']), false);
assert.equal(News.safeSourceUrl('https://localhost/admin', ['localhost']), false);

const demo = News.makeDemoSnapshot('2026-12-16T20:00:00.000Z');
assert.equal(demo.state, 'demo');
assert.equal(demo.categories.length, 15);
assert.ok(demo.categories.every((category) => category.items.length === 3 && category.items.every((item) => item.itemType === 'synthetic-placeholder' && item.originalUrl === null && item.publishedAt === null)));
const unavailable = News.makeUnavailableSnapshot('2026-12-16T20:00:00.000Z');
assert.equal(unavailable.categories.length, 15);
assert.ok(unavailable.categories.every((category) => category.items.length === 0 && category.state === 'unavailable'));
console.log('PASS news-hub: 15 fixed categories, synthetic/demo separation, schedule key/timezone, retry cap, idempotency, and source URL allowlist.');
