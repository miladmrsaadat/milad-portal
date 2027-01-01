'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');

const STATUS = new Set(['verified', 'partial', 'blocked', 'not_run']);
const VERDICTS = new Set([null, 'approved', 'rejected', 'needs-change', 'not-tested']);
const LEGACY_IDS = new Set([
  'acc-06', 'acc-07', 'acc-a', 'acc-b', 'acc-c', 'acc-d', 'acc-e', 'acc-f', 'acc-g', 'acc-h',
  'acc-i', 'acc-j', 'acc-k', 'acc-l', 'acc-m', 'acc-09', 'acc-10', 'acc-11', 'acc-12', 'acc-13',
  'acc-15', 'acc-16', 'acc-17', 'acc-gate-device', 'acc-gate-provider', 'acc-toop', 'acc-bugs', 'acc-pin',
]);
const MODULE_LINK = {
  '04': ['sara', 'میز سارا'], '05': ['command', 'کامند'], '06': ['sara', 'میز سارا'],
  '07': ['missions', 'مأموریت‌ها'], '08': ['sara', 'میز سارا'], '09': ['command', 'کامند'],
  '12': ['sara', 'میز سارا'], '13': ['sara', 'میز سارا'], '15': ['independent-panel', 'استودیوی مستقل'],
  '18': ['registry', 'رجیستری پروژه‌ها'], '19': ['music', 'استودیو موسیقی'], '20': ['film', 'فیلم'],
  '21': ['analysis', 'تحلیل نرم‌افزار'], '22': ['toop', 'توپ'], '23': ['news', 'مرکز خبر'],
  '24': ['', 'خانه'], '25': ['dashboard', 'داشبورد'], '26': ['acceptance', 'پذیرش مالک'], '31': ['accounting', 'حسابداری'],
};
const hash = bytes => createHash('sha256').update(bytes).digest('hex');

function csv(text) {
  const rows = [];
  let row = [], field = '', quoted = false;
  text = text.replace(/^\uFEFF/, '');
  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if (char === '"' && quoted && text[i + 1] === '"') { field += '"'; i++; }
    else if (char === '"') quoted = !quoted;
    else if (char === ',' && !quoted) { row.push(field); field = ''; }
    else if (char === '\n' && !quoted) { rows.push([...row, field.replace(/\r$/, '')]); row = []; field = ''; }
    else field += char;
  }
  if (quoted) throw Error('Unclosed CSV quote');
  if (row.length || field) rows.push([...row, field]);
  const columns = rows.shift();
  if (!columns || new Set(columns).size !== columns.length || rows.some(values => values.length !== columns.length)) {
    throw Error('Invalid CSV columns');
  }
  return rows.map(values => Object.fromEntries(columns.map((name, index) => [name, values[index]])));
}

function readLedger(dir = path.join(__dirname, '..', 'release')) {
  const current = fs.readFileSync(path.join(dir, 'acceptance.csv'), 'utf8');
  const historical = fs.readFileSync(path.join(dir, 'legacy.csv'), 'utf8');
  const clauses = csv(current);
  const ids = new Set(clauses.map(row => row.id));
  if (!clauses.length || ids.size !== clauses.length || clauses.some(row =>
    !/^\d{2}\.\d+$/.test(row.id) || !/^P[012]$/.test(row.priority) || !STATUS.has(row.status) || !row.acceptance || !row.action)) {
    throw Error('Invalid acceptance ledger');
  }
  const legacy = csv(historical);
  const legacyIds = new Set(legacy.map(row => row.id));
  if (legacyIds.size !== legacy.length || legacy.some(row => row['duplicate of'] && !legacyIds.has(row['duplicate of']))) {
    throw Error('Invalid acceptance history');
  }
  const items = clauses.map(row => {
    if (row.id.startsWith('33.')) return { ...row, route:'kami.html', destination:'کارخانه ایده' };
    if (row.id.startsWith('32.')) return { ...row, route:'miladpass.html', destination:'MiladPass' };
    const target = MODULE_LINK[row.id.split('.')[0]];
    return { ...row, ...(target ? { route: '#/' + target[0], destination: target[1] } : {}) };
  });
  return { version: hash(current), legacyVersion: hash(historical), items, legacy };
}

function createAcceptance({ loadDb, persistDb, withWriteLock, readJsonBody, json, error, ledgerDir, now = () => new Date().toISOString() }) {
  const emptyRecord = () => ({ verdict: null, feedback: '', revision: 0, updatedAt: null });
  function normalizeDecision(value) {
    if (!value || !VERDICTS.has(value.verdict) || typeof value.feedback !== 'string' || value.feedback.length > 4000) {
      throw error('invalid_acceptance_decision', 'رأی یا متن بازخورد معتبر نیست.', 422);
    }
    return { verdict: value.verdict, feedback: value.feedback };
  }
  return async function acceptance(req, res) {
    let ledger;
    try { ledger = readLedger(ledgerDir); }
    catch (_) { throw error('acceptance_ledger_unavailable', 'دفتر نسخه‌دار پذیرش در دسترس نیست.', 503); }
    if (req.method === 'GET') {
      const { db } = loadDb();
      return json(res, 200, { ...ledger, ...db.ownerAcceptance });
    }
    if (req.method !== 'POST') return json(res, 405, { error: 'method_not_allowed' }, { allow: 'GET, POST' });
    const origin = req.headers.origin;
    if (origin && !['http://' + req.headers.host, 'https://' + req.headers.host].includes(origin)) {
      throw error('invalid_origin', 'درخواست باید از همین پورتال بیاید.', 403);
    }
    if (!/^application\/json(?:\s*;|$)/i.test(req.headers['content-type'] || '')) {
      throw error('invalid_content_type', 'درخواست باید JSON باشد.', 415);
    }
    const body = await readJsonBody(req);
    if (!body || !['migrate', 'vote'].includes(body.action)) throw error('invalid_action', 'عملیات پذیرش معتبر نیست.', 422);
    return withWriteLock(() => {
      const { db } = loadDb();
      const store = db.ownerAcceptance ||= { votes: {}, archivedVotes: {} };
      if (body.action === 'migrate') {
        const rows = body.decisions;
        if (!Array.isArray(rows) || rows.length > LEGACY_IDS.size) throw error('invalid_migration', 'فهرست رأی‌های قبلی معتبر نیست.', 422);
        const archives = Object.values(store.archivedVotes);
        const migrated = rows.map(row => {
          if (!row || !LEGACY_IDS.has(row.id)) throw error('invalid_legacy_id', 'شناسهٔ رأی قبلی معتبر نیست.', 422);
          const updatedAt = typeof row.updatedAt === 'string' && Number.isFinite(Date.parse(row.updatedAt)) ? new Date(row.updatedAt).toISOString() : null;
          return { id: row.id, ...normalizeDecision(row), updatedAt };
        });
        let changed = false;
        for (const row of migrated) {
          const key = hash(JSON.stringify(row));
          if (Object.hasOwn(store.archivedVotes, key)) continue;
          if (archives.length >= LEGACY_IDS.size * 32) throw error('acceptance_archive_full', 'ظرفیت بایگانی رأی‌های قبلی پر است.', 409);
          store.archivedVotes[key] = row;
          archives.push(row);
          changed = true;
        }
        if (changed) persistDb(db);
        return json(res, 200, { archivedVotes: store.archivedVotes });
      }
      if (body.version !== ledger.version) throw error('stale_ledger', 'دفتر پذیرش تغییر کرده است. صفحه را تازه کنید.', 409);
      if (!ledger.items.some(row => row.id === body.id)) throw error('unknown_acceptance_id', 'بند پذیرش پیدا نشد.', 404);
      const candidate = normalizeDecision(body);
      const record = store.votes[body.id] || emptyRecord();
      const same = candidate.verdict === record.verdict && candidate.feedback === record.feedback;
      const sameAttempt = same && body.expectedRevision + 1 === record.revision;
      if (!Number.isSafeInteger(body.expectedRevision) || body.expectedRevision < 0 || (body.expectedRevision !== record.revision && !sameAttempt)) {
        throw error('stale_acceptance_vote', 'این رأی در پنجرهٔ دیگری تغییر کرده است.', 409, { record });
      }
      if (same) return json(res, 200, { record });
      store.votes[body.id] = { ...candidate, revision: record.revision + 1, updatedAt: now(), ledgerVersion: ledger.version };
      persistDb(db);
      return json(res, 200, { record: store.votes[body.id] });
    });
  };
}

module.exports = { csv, createAcceptance, readLedger };

