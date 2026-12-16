'use strict';

const net = require('node:net');

const CATEGORIES = Object.freeze([
  { id: 'ai', name: 'اخبار هوش مصنوعی', kind: 'news' },
  { id: 'world-tech', name: 'فناوری جهان', kind: 'news' },
  { id: 'world-social', name: 'سیاست و جامعهٔ جهان', kind: 'news' },
  { id: 'iran-social', name: 'سیاست و جامعهٔ ایران', kind: 'news' },
  { id: 'global-sports', name: 'ورزش جهان', kind: 'sports' },
  { id: 'iran-sports', name: 'ورزش ایران', kind: 'sports' },
  { id: 'football', name: 'فوتبال ایران و جهان', kind: 'sports' },
  { id: 'esteghlal', name: 'استقلال تهران', kind: 'sports' },
  { id: 'iran-fixtures', name: 'بازی‌های آیندهٔ ایران و لیگ', kind: 'fixtures' },
  { id: 'iran-league', name: 'لیگ برتر خلیج فارس', kind: 'league' },
  { id: 'afc-elite', name: 'لیگ نخبگان آسیا', kind: 'league' },
  { id: 'epl', name: 'لیگ برتر انگلیس', kind: 'league' },
  { id: 'la-liga', name: 'لالیگا', kind: 'league' },
  { id: 'bundesliga', name: 'بوندس‌لیگا', kind: 'league' },
  { id: 'uefa-champions', name: 'لیگ قهرمانان اروپا', kind: 'league' },
]);

const SCHEDULE = Object.freeze({
  enabled: false,
  taskKind: 'news.daily-snapshot',
  hour: 23,
  minute: 0,
  timeZone: 'Asia/Tehran',
  retryLimit: 3,
  retryDelayMinutes: Object.freeze([5, 15]),
  catchUpWindowHours: 6,
  sourceCallsEnabled: false,
  paidFeedsEnabled: false,
});

function validTimeZone(timeZone) {
  if (typeof timeZone !== 'string' || timeZone.length > 80) return false;
  try { new Intl.DateTimeFormat('en', { timeZone }).format(0); return true; } catch (_) { return false; }
}

function scheduleKey(localDate, timeZone = SCHEDULE.timeZone, taskKind = SCHEDULE.taskKind) {
  const date = new Date(`${localDate}T00:00:00Z`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(localDate)) || Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== localDate) throw new TypeError('localDate must be a valid YYYY-MM-DD date');
  if (!validTimeZone(timeZone)) throw new TypeError('timeZone must be an IANA timezone');
  if (!/^[a-z0-9][a-z0-9.-]{2,63}$/i.test(String(taskKind))) throw new TypeError('taskKind is invalid');
  return `${localDate}|${timeZone}|${taskKind}`;
}

function createRunLedger() {
  const runs = new Map();
  return Object.freeze({
    claim(localDate, timeZone = SCHEDULE.timeZone, taskKind = SCHEDULE.taskKind) {
      const key = scheduleKey(localDate, timeZone, taskKind);
      const run = runs.get(key);
      if (run?.state === 'completed' || run?.state === 'partial') return { key, accepted: false, reason: 'already_final', run: { ...run } };
      if (run?.state === 'running') return { key, accepted: false, reason: 'already_running', run: { ...run } };
      if ((run?.attempts || 0) >= SCHEDULE.retryLimit) return { key, accepted: false, reason: 'retry_limit', run: { ...run } };
      const next = { key, state: 'running', attempts: (run?.attempts || 0) + 1, startedAt: new Date().toISOString(), finishedAt: null };
      runs.set(key, next);
      return { key, accepted: true, run: { ...next } };
    },
    finish(key, state, at = new Date().toISOString()) {
      if (!['completed', 'partial', 'failed'].includes(state)) throw new TypeError('state must be completed, partial, or failed');
      const current = runs.get(key);
      if (!current || current.state !== 'running') throw new Error('run is not active');
      const next = { ...current, state, finishedAt: new Date(at).toISOString() };
      runs.set(key, next);
      return { ...next };
    },
    get(key) { const run = runs.get(key); return run ? { ...run } : null; },
  });
}

function makeDemoSnapshot(generatedAt = new Date().toISOString()) {
  return {
    schema: 'milad-news-snapshot/v1',
    state: 'demo',
    generatedAt,
    generatedBy: 'synthetic-fixture',
    scope: 'demo-only',
    schedule: SCHEDULE,
    categories: CATEGORIES.map((category) => ({
      ...category,
      state: 'demo',
      label: 'نمونهٔ ساختگی · خبر واقعی نیست',
      items: [1, 2, 3].map((slot) => ({
        id: `${category.id}-demo-${slot}`,
        title: `نمونهٔ ساختگی ${slot} برای «${category.name}»`,
        summary: 'این کارت فقط برای آزمودن چیدمان است و به رویداد یا خبر واقعی اشاره نمی‌کند.',
        source: 'دادهٔ ساختگی',
        publishedAt: null,
        originalUrl: null,
        thumbnail: null,
        itemType: 'synthetic-placeholder',
      })),
    })),
  };
}

function makeUnavailableSnapshot(generatedAt = new Date().toISOString()) {
  return {
    schema: 'milad-news-snapshot/v1',
    state: 'unavailable',
    generatedAt,
    generatedBy: null,
    scope: 'private-no-source-configured',
    schedule: SCHEDULE,
    message: 'منبع مجاز خبر و سرویس زمان‌بندی سروری هنوز پیکربندی نشده‌اند.',
    categories: CATEGORIES.map((category) => ({ ...category, state: 'unavailable', label: 'منبع مجاز متصل نیست', items: [] })),
  };
}

function safeSourceUrl(value, allowedHosts = []) {
  let url;
  try { url = new URL(value); } catch (_) { return false; }
  if (url.protocol !== 'https:' || url.username || url.password) return false;
  const host = url.hostname.toLowerCase().replace(/\.$/, '');
  if (!allowedHosts.map((item) => String(item).toLowerCase()).includes(host)) return false;
  if (net.isIP(host) || host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local')) return false;
  return true;
}

module.exports = { CATEGORIES, SCHEDULE, validTimeZone, scheduleKey, createRunLedger, makeDemoSnapshot, makeUnavailableSnapshot, safeSourceUrl };
