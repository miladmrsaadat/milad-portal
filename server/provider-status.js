'use strict';
// Provider connection boundary for Toop/MindVault.
//
// Honesty contract: a provider is reported `working` ONLY on recorded evidence
// — a successful read test, or (import-only providers) a recorded import with
// count > 0. Being listed here, being "configured", or having authorization
// granted is never enough. This module performs no network calls and holds no
// credentials; the server injects a `probe` into readTest() and only
// its actual result can move a provider to working/limited/failed.
const fs = require('node:fs');
const path = require('node:path');

const STATES = ['working', 'authorization_required', 'limited', 'import_only', 'not_configured', 'failed'];
const STATE_LABELS = {
  working: 'در حال کار',
  authorization_required: 'نیازمند مجوز',
  limited: 'محدود',
  import_only: 'فقط واردکردنی',
  not_configured: 'پیکربندی نشده',
  failed: 'ناموفق',
};

// mode: 'import' = no live connection exists; data arrives by export/file the
// owner brings (Chrome bookmarks, Telegram export, ChatGPT/Gemini exports,
// Instagram Accounts Center export, local files, generic capture).
// mode: 'authorization' = a future read-only OAuth/API connector could exist;
// until one is wired (`configured`) and a read test passes, it stays honest.
const PROVIDERS = [
  { id: 'chrome-bookmarks', title: 'بوکمارک‌های کروم', titleEn: 'Chrome bookmarks', icon: '🔖', mode: 'import', hint: 'خروجی HTML بوکمارک را داخل توپ بینداز.' },
  { id: 'telegram', title: 'تلگرام', titleEn: 'Telegram', icon: '✈️', mode: 'import', hint: 'خروجی JSON/HTML تلگرام دسکتاپ را وارد کن.' },
  { id: 'google-tasks', title: 'گوگل تسکس', titleEn: 'Google Tasks', icon: '✅', mode: 'authorization', hint: 'اتصال فقط‌خواندنی با مجوز گوگل.' },
  { id: 'instagram', title: 'اینستاگرام', titleEn: 'Instagram', icon: '📷', mode: 'import', hint: 'خروجی Accounts Center را وارد کن؛ اتصال زنده وجود ندارد.' },
  { id: 'youtube', title: 'یوتیوب', titleEn: 'YouTube', icon: '▶️', mode: 'authorization', hint: 'پلی‌لیست‌های ذخیره‌شده نیازمند مجوز گوگل است.' },
  { id: 'google-drive', title: 'گوگل درایو', titleEn: 'Google Drive', icon: '🗂', mode: 'authorization', hint: 'اتصال فقط‌خواندنی با مجوز گوگل.' },
  { id: 'chatgpt', title: 'ChatGPT', titleEn: 'ChatGPT', icon: '💬', mode: 'import', hint: 'خروجی رسمی داده‌ی ChatGPT را وارد کن.' },
  { id: 'gemini', title: 'Gemini', titleEn: 'Gemini', icon: '✦', mode: 'import', hint: 'خروجی Google Takeout را وارد کن.' },
  { id: 'local-files', title: 'فایل‌های محلی', titleEn: 'Local files', icon: '📁', mode: 'import', hint: 'فایل یا پوشه را روی توپ رها کن.' },
  { id: 'github', title: 'گیت‌هاب', titleEn: 'GitHub', icon: '🐙', mode: 'authorization', hint: 'اتصال فقط‌خواندنی گیت‌هاب.' },
  { id: 'generic', title: 'منبع عمومی', titleEn: 'Generic / manual', icon: '🌐', mode: 'import', hint: 'لینک، متن، جاروبرقی صفحه و باندل بکاپ از این مسیر می‌آید.' },
];
const PROVIDER_BY_ID = new Map(PROVIDERS.map(p => [p.id, p]));
const isProviderId = value => typeof value === 'string' && PROVIDER_BY_ID.has(value);

const cleanCount = value => Number.isFinite(value) ? Math.min(10000000, Math.max(0, Math.floor(value))) : null;
const cleanTime = value => {
  const t = typeof value === 'string' ? Date.parse(value) : NaN;
  return Number.isFinite(t) ? new Date(t).toISOString() : null;
};
const cleanCode = value => typeof value === 'string' && /^[a-z0-9_.-]{1,60}$/i.test(value) ? value : null;

// One stored record per provider. Anything unrecognized is dropped on read, so
// a hand-edited or future-version file cannot fabricate a `working` state:
// state is always derived below, never stored.
function normalizeRecord(raw) {
  const r = raw && typeof raw === 'object' ? raw : {};
  const test = r.lastTest && typeof r.lastTest === 'object' ? r.lastTest : null;
  const imp = r.lastImport && typeof r.lastImport === 'object' ? r.lastImport : null;
  return {
    configured: r.configured === true,
    authorized: r.authorized === true,
    itemCount: cleanCount(r.itemCount),
    totalImported: cleanCount(r.totalImported) || 0,
    lastSyncAt: cleanTime(r.lastSyncAt),
    lastTest: test && ['ok', 'failed'].includes(test.outcome) && cleanTime(test.at) ? {
      outcome: test.outcome, at: cleanTime(test.at),
      count: cleanCount(test.count), limited: test.limited === true, code: cleanCode(test.code), scope: cleanCode(test.scope),
    } : null,
    lastImport: imp && cleanTime(imp.at) && cleanCount(imp.count) !== null ? {
      at: cleanTime(imp.at), count: cleanCount(imp.count),
    } : null,
  };
}

// Pure state derivation. The latest piece of evidence wins: a failure after a
// success reports failed, a successful import/test after a failure recovers.
function deriveState(provider, rawRecord) {
  const record = normalizeRecord(rawRecord);
  const test = record.lastTest, imp = record.lastImport;
  const testAt = test ? Date.parse(test.at) : -Infinity;
  const importAt = imp ? Date.parse(imp.at) : -Infinity;
  const importEvidence = provider.mode === 'import' && imp && imp.count > 0;
  if (test && test.outcome === 'failed' && testAt >= importAt) {
    return { state: 'failed', reason: test.code || 'read_test_failed' };
  }
  if (test && test.outcome === 'ok' && testAt >= importAt) {
    return test.limited ? { state: 'limited', reason: 'partial_access' } : { state: 'working', reason: 'read_test_ok' };
  }
  if (importEvidence) return { state: 'working', reason: 'import_recorded' };
  if (provider.mode === 'import') return { state: 'import_only', reason: 'no_import_recorded' };
  if (!record.configured) return { state: 'not_configured', reason: 'connector_not_wired' };
  if (!record.authorized) return { state: 'authorization_required', reason: 'authorization_missing' };
  return { state: 'limited', reason: 'authorized_untested' };
}

function publicStatus(provider, rawRecord) {
  const record = normalizeRecord(rawRecord);
  const { state, reason } = deriveState(provider, record);
  return {
    id: provider.id, title: provider.title, titleEn: provider.titleEn, icon: provider.icon,
    mode: provider.mode, hint: provider.hint, state, stateLabel: STATE_LABELS[state], reason,
    configured: record.configured, authorized: record.authorized,
    itemCount: record.itemCount, totalImported: record.totalImported,
    lastSyncAt: record.lastSyncAt,
    lastTestAt: record.lastTest ? record.lastTest.at : null,
    lastTestScope: record.lastTest?.scope ?? null,
    sampleCount: record.lastTest?.count ?? null,
    lastImportAt: record.lastImport ? record.lastImport.at : null,
    lastErrorCode: record.lastTest && record.lastTest.outcome === 'failed' ? record.lastTest.code : null,
  };
}

// Store: provider-status.json beside items.json. `configuredIds` lets the
// server wiring declare which authorization connectors are actually wired;
// it can only move a provider from not_configured to authorization_required.
function createProviderStatus({ dir, error, configuredIds = [], activeProbeIds = null, now = () => new Date().toISOString() }) {
  const file = path.join(dir, 'provider-status.json');
  function load() {
    let data = {};
    try { data = JSON.parse(fs.readFileSync(file, 'utf8')); }
    catch (e) {
      if (e.code !== 'ENOENT') throw error('toop_provider_status_unreadable', 'وضعیت اتصال‌ها خوانده نشد. فایل اصلی دست‌نخورده ماند.', 500);
    }
    const records = {};
    for (const p of PROVIDERS) {
      records[p.id] = normalizeRecord(data && typeof data === 'object' ? data[p.id] : null);
      if (configuredIds.includes(p.id)) records[p.id].configured = true;
      if (p.mode === 'authorization' && activeProbeIds !== null) {
        records[p.id].authorized = activeProbeIds.includes(p.id);
        records[p.id].configured = records[p.id].authorized;
        if (!records[p.id].authorized) records[p.id].lastTest = null;
      }
    }
    return records;
  }
  function save(records) {
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    fs.writeFileSync(file + '.tmp', JSON.stringify(records), { mode: 0o600 });
    fs.renameSync(file + '.tmp', file);
  }
  function requireProvider(id) {
    if (!isProviderId(id)) throw error('unknown_provider', 'منبع شناخته‌شده نیست.', 422);
    return PROVIDER_BY_ID.get(id);
  }
  function mutate(id, change) {
    const provider = requireProvider(id);
    const records = load();
    change(records[id]);
    save(records);
    return publicStatus(provider, records[id]);
  }
  return {
    file,
    list: () => { const records = load(); return PROVIDERS.map(p => publicStatus(p, records[p.id])); },
    get: id => { const provider = requireProvider(id); return publicStatus(provider, load()[id]); },
    // Record an actual import the owner just performed. count<=0 is not
    // evidence of anything and changes nothing.
    recordImport(id, { count, at } = {}) {
      const n = cleanCount(count);
      if (!n) { const provider = requireProvider(id); return publicStatus(provider, load()[id]); }
      const when = cleanTime(at) || now();
      return mutate(id, record => {
        record.lastImport = { at: when, count: n };
        record.totalImported = Math.min(10000000, record.totalImported + n);
        record.itemCount = n;
        record.lastSyncAt = when;
      });
    },
    // Authorization bookkeeping only; by itself this can never yield working.
    recordAuthorization(id, { configured, authorized } = {}) {
      return mutate(id, record => {
        if (typeof configured === 'boolean') record.configured = configured;
        if (typeof authorized === 'boolean') record.authorized = authorized;
      });
    },
    // Read test. Without an injected probe this is an honest stub: it reports
    // the current derived state with tested:false and records nothing, so it
    // can never manufacture `working`. With a probe, only the probe's real
    // result is recorded ({ ok, count?, limited?, code? } or a throw).
    async readTest(id, probe) {
      const provider = requireProvider(id);
      if (typeof probe !== 'function') {
        return { ...publicStatus(provider, load()[id]), tested: false };
      }
      let result;
      try { result = await probe(provider); }
      catch (e) { result = { ok: false, code: cleanCode(e && e.code) || 'probe_failed' }; }
      const at = now();
      const ok = !!(result && result.ok === true);
      const status = mutate(id, record => {
        record.lastTest = { outcome: ok ? 'ok' : 'failed', at, count: cleanCount(result && result.count),
          scope: cleanCode(result?.scope), limited: !!(result && result.limited), code: ok ? null : cleanCode(result && result.code) || 'read_test_failed' };
        if (ok) {
          record.lastSyncAt = at;
          if (cleanCount(result.count) !== null) record.itemCount = cleanCount(result.count);
        }
      });
      return { ...status, tested: true };
    },
  };
}

module.exports = { STATES, STATE_LABELS, PROVIDERS, isProviderId, normalizeRecord, deriveState, publicStatus, createProviderStatus };
