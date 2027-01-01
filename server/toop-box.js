'use strict';
// Local Toop inbox: every dropped link, text or file becomes one row. Nothing leaves this machine.
// P0 item view: checklist, prompt, project link and convert-to-task/project live on the item.
// Adapter note: pass `portal: { createTask(record), createProject(record) }` (sync or async,
// each returning the created record with an `id`) to create real portal records; without it,
// conversions are stored in toop-box/conversions.json so nothing is lost before wiring.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const taxonomy = require('./taxonomy');
const { createProviderStatus, PROVIDERS } = require('./provider-status');

const MAX_FILE = 500 * 1024 * 1024;
const MAX_CHECKLIST = 100, MAX_CHECK_TEXT = 300;
// MindVault seed titles (13 categories + Inbox); ids/order/overrides live in taxonomy.js.
const CATEGORIES = taxonomy.SEED_CATEGORIES.map(c => c.title);
// Only these are ever labelled with a renderable type; everything else downloads as bytes.
const MIME = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', gif: 'image/gif',
  mp4: 'video/mp4', webm: 'video/webm', mov: 'video/quicktime', mp3: 'audio/mpeg', wav: 'audio/wav', m4a: 'audio/mp4', ogg: 'audio/ogg', flac: 'audio/flac', pdf: 'application/pdf' };

const httpUrl = value => { try { const u = new URL(value); return /^https?:$/.test(u.protocol) && !u.username && !u.password ? u.href : null; } catch (_) { return null; } };
const kindOf = (mime, text, link) => mime ? (mime === 'application/pdf' ? 'pdf' : mime.startsWith('image/') ? 'image' : mime.startsWith('video/') ? 'video' : mime.startsWith('audio/') ? 'audio' : 'file') : link ? 'link' : 'text';
// Deterministic auto-categorization (taxonomy.categorize); explicit user choice
// (categoryId, or a legacy/current category title) always wins over the rules.
const categoryOf = (kind, words) => taxonomy.categorize(kind, words);
const explicitCategory = input => taxonomy.isCategoryId(input && input.categoryId) ? input.categoryId
  : taxonomy.resolveCategoryId(input && input.category);

const cleanTags = value => Array.isArray(value) ? value.filter(t => typeof t === 'string').slice(0, 12).map(t => t.trim().slice(0, 40)).filter(Boolean) : [];
function cleanChecklist(value) {
  if (!Array.isArray(value)) return null;
  const seen = new Set(), out = [];
  for (const row of value.slice(0, MAX_CHECKLIST)) {
    if (!row || typeof row.text !== 'string' || !row.text.trim()) continue;
    let id = typeof row.id === 'string' && /^[A-Za-z0-9_-]{1,40}$/.test(row.id) ? row.id : 'chk_' + crypto.randomBytes(6).toString('hex');
    if (seen.has(id)) id = 'chk_' + crypto.randomBytes(6).toString('hex');
    seen.add(id);
    out.push({ id, text: row.text.trim().slice(0, MAX_CHECK_TEXT), done: row.done === true });
  }
  return out;
}
const cleanRef = value => value === null ? null : (typeof value === 'string' && /^[A-Za-z0-9][A-Za-z0-9_-]{0,79}$/.test(value.trim()) ? value.trim() : undefined);
const checklistProgress = list => list.length ? Math.round(list.filter(x => x.done).length / list.length * 100) : null;

function createToopBox({ runtime, readJsonBody, json, error, portal = null, configuredProviders = [], providerProbes = null }) {
  const root = path.join(runtime, 'toop-box');
  const files = path.join(root, 'files');
  const index = path.join(root, 'items.json');
  const conversionsIndex = path.join(root, 'conversions.json');
  const taxonomyStore = taxonomy.createTaxonomyStore({ dir: root, error });
  const providers = createProviderStatus({ dir: root, error, configuredIds: configuredProviders, activeProbeIds: providerProbes && Object.keys(providerProbes) });
  const imports = new Set(PROVIDERS.filter(p => p.mode === 'import').map(p => p.id));
  // Older rows predate checklist/link fields; fill defaults on every read, never rewrite silently.
  // Legacy rows are migrated in memory on every read (idempotent, original kept
  // in legacyCategory); the file is only rewritten on the next real write.
  const normalize = (item, categories) => taxonomy.migrateItem({ checklist: [], prompt: '', linkedProjectId: null, linkedProjectTitle: '', convertedTaskId: null, progressFromChecklist: false, ...item,
    checklist: cleanChecklist(item.checklist) || [], tags: cleanTags(item.tags) }, categories);
  const load = () => { try { const categories = taxonomyStore.list(); return JSON.parse(fs.readFileSync(index, 'utf8')).map(item => normalize(item, categories)); } catch (e) { if (e.code === 'ENOENT') return []; throw error('toop_index_unreadable', 'فهرست توپ خوانده نشد. فایل اصلی دست‌نخورده ماند.', 500); } };
  const loadConversions = () => { try { const data = JSON.parse(fs.readFileSync(conversionsIndex, 'utf8')); return { tasks: Array.isArray(data.tasks) ? data.tasks : [], projects: Array.isArray(data.projects) ? data.projects : [] }; } catch (e) { if (e.code === 'ENOENT') return { tasks: [], projects: [] }; throw error('toop_index_unreadable', 'فهرست تبدیل‌های توپ خوانده نشد.', 500); } };
  function save(items) {
    fs.mkdirSync(root, { recursive: true, mode: 0o700 });
    fs.writeFileSync(index + '.tmp', JSON.stringify(items), { mode: 0o600 });
    fs.renameSync(index + '.tmp', index);
  }
  function saveConversions(data) {
    fs.mkdirSync(root, { recursive: true, mode: 0o700 });
    fs.writeFileSync(conversionsIndex + '.tmp', JSON.stringify(data), { mode: 0o600 });
    fs.renameSync(conversionsIndex + '.tmp', conversionsIndex);
  }
  function add(fields) {
    if (taxonomy.isCategoryId(fields.categoryId)) fields = { ...fields, category: taxonomy.titleOf(fields.categoryId, taxonomyStore.list()) };
    const items = load();
    const same = items.find(x => !x.deleted && x.sha256 === fields.sha256);
    const provenance = fields.importProvider && {source:fields.importProvider,sha256:fields.sha256,at:new Date().toISOString()};
    if (same) {
      if(provenance){
        same.provenance={...same.provenance,[fields.importProvider]:provenance};
        save(items);
      }
      if (fields.file && !same.file) {
        same.file = fields.file;
        same.kind = fields.kind;
        same.importProvider ||= fields.importProvider;
        save(items);
      }
      return { item: same, duplicate: true };
    }
    if(provenance) fields.provenance={[fields.importProvider]:provenance};
    const item = { id: 'toop_' + crypto.randomBytes(9).toString('hex'), createdAt: new Date().toISOString(), thumb: '', deleted: false, progress: null, priority: 'normal', favorite: false, tags: [], source: 'manual', checklist: [], prompt: '', linkedProjectId: null, linkedProjectTitle: '', convertedTaskId: null, progressFromChecklist: false, ...fields };
    items.push(item); save(items);
    return { item, duplicate: false };
  }
  function providerWithImportEvidence(provider, items) {
    if (provider.mode !== 'import') return provider;
    const matching = items.filter(item => item.importProvider === provider.id || item.provenance?.[provider.id]);
    const fileCount = matching.filter(item => item.file).length;
    if (!matching.length) return { ...provider, state: 'import_only', stateLabel: 'فقط واردکردنی', reason: 'no_import_recorded', totalImported: 0, fileCount: 0, itemCount: null, lastSyncAt: null, lastImportAt: null };
    const at = matching.map(x=>x.provenance?.[provider.id]?.at||x.createdAt).sort().at(-1);
    return { ...provider, state: 'import_only', stateLabel: 'واردات ثبت شده', reason: 'import_recorded', totalImported: matching.length, fileCount, itemCount: matching.length, lastSyncAt: null, lastImportAt: at };
  }
  function receiveFile(req) {
    let name, note;
    try { name = decodeURIComponent(String(req.headers['x-toop-name'] || '')); note = decodeURIComponent(String(req.headers['x-toop-note'] || '')); }
    catch (_) { throw error('invalid_name', 'نام فایل معتبر نیست.', 422); }
    name = name.replace(/[\\/\u0000-\u001f]/g, '_').slice(-180);
    if (!name) throw error('invalid_name', 'نام فایل لازم است.', 422);
    fs.mkdirSync(files, { recursive: true, mode: 0o700 });
    const temp = path.join(files, '.part-' + crypto.randomBytes(8).toString('hex'));
    const out = fs.createWriteStream(temp, { mode: 0o600 }), hash = crypto.createHash('sha256');
    return new Promise((resolve, reject) => {
      let size = 0, failed = false;
      const fail = e => { if (failed) return; failed = true; req.unpipe(out); req.resume(); out.destroy(); fs.rm(temp, { force: true }, () => reject(e)); };
      req.on('data', chunk => { size += chunk.length; hash.update(chunk); if (size > MAX_FILE) fail(error('file_too_large', 'سقف هر فایل ۵۰۰ مگابایت است.', 413)); });
      req.on('aborted', () => fail(error('upload_aborted', 'انتقال فایل قطع شد.', 400)));
      out.on('error', fail);
      out.on('finish', () => {
        if (failed) return;
        try {
          if (!size) return fail(error('empty_file', 'فایل خالی است.', 422));
          const sha256 = hash.digest('hex'), ext = path.extname(name).slice(1).toLowerCase(), mime = Object.hasOwn(MIME, ext) ? MIME[ext] : 'application/octet-stream';
          fs.renameSync(temp, path.join(files, sha256));
          const link = (note.match(/https?:\/\/\S+/) || [])[0];
          const kind = kindOf(mime);
          resolve(add({ sha256, kind, categoryId: categoryOf(kind, name + ' ' + note), title: name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim() || name, text: note.slice(0, 20000), link: httpUrl(link) || '', source: 'file', importProvider: 'local-files', file: { name, size, mime } }));
        } catch (e) { fail(e); }
      });
      req.pipe(out);
    });
  }
  async function route(req, res, pathname, canWrite, actor) {
    const seg = pathname.split('/').filter(Boolean);
    if (seg[0] !== 'api' || seg[1] !== 'v1' || seg[2] !== 'toop-box' || seg.length > 6) return json(res, 404, { error: 'not_found' });
    const part = seg[3] || null;
    const id = part === 'item' || part === 'file' ? (seg[4] || null) : null;
    const action = part === 'item' ? (seg[5] || null) : null;
    if (part && !['file', 'item', 'export', 'import', 'tasks', 'categories', 'providers'].includes(part)) return json(res, 404, { error: 'not_found' });
    if (id && !/^toop_[a-f0-9]{18}$/.test(id)) return json(res, 404, { error: 'not_found' });
    if (action && action !== 'convert') return json(res, 404, { error: 'not_found' });
    if (['export', 'import', 'tasks'].includes(part) && seg.length !== 4) return json(res, 404, { error: 'not_found' });
    if (part === 'categories' && !(seg.length === 4 || (seg.length === 5 && seg[4] === 'reset'))) return json(res, 404, { error: 'not_found' });
    if (part === 'providers' && !(seg.length === 4 || (seg.length === 6 && ['test', 'import-result'].includes(seg[5])))) return json(res, 404, { error: 'not_found' });
    if (req.method === 'GET' && !part) return json(res, 200, { categories: taxonomyStore.list(), taxonomyVersion: taxonomy.TAXONOMY_VERSION, items: load().filter(x => !x.deleted).reverse() });
    if (req.method === 'GET' && part === 'categories' && seg.length === 4) return json(res, 200, { categories: taxonomyStore.list(), taxonomy: taxonomyStore.stored(), taxonomyVersion: taxonomy.TAXONOMY_VERSION });
    if (req.method === 'GET' && part === 'providers' && seg.length === 4) {
      const items = load();
      return json(res, 200, { providers: providers.list().map(provider => providerWithImportEvidence(provider, items)) });
    }
    if (req.method === 'GET' && part === 'tasks' && seg.length === 4) { const c = loadConversions(); return json(res, 200, { tasks: c.tasks, projects: c.projects, portalAdapter: !!(portal && (portal.convert || portal.createTask)) }); }
    if (req.method === 'GET' && part === 'export' && seg.length === 4) { const c = loadConversions(); return json(res, 200, { app: 'milad-toop', version: 3, exportedAt: new Date().toISOString(), categories: taxonomyStore.list(), taxonomy: taxonomyStore.stored(), taxonomyVersion: taxonomy.TAXONOMY_VERSION, items: load().filter(x => !x.deleted), tasks: c.tasks, projects: c.projects }); }
    if (req.method === 'GET' && part === 'file' && id) {
      const item = load().find(x => x.id === id && !x.deleted && x.file);
      const target = item && path.join(files, item.sha256);
      if (!target || !fs.existsSync(target)) return json(res, 404, { error: 'not_found' });
      res.writeHead(200, { 'content-type': item.file.mime, 'content-length': fs.statSync(target).size, 'cache-control': 'private, no-store',
        'content-disposition': "attachment; filename*=UTF-8''" + encodeURIComponent(item.file.name).replace(/['()*]/g, c => '%' + c.charCodeAt(0).toString(16)) });
      return fs.createReadStream(target).pipe(res);
    }
    if (!canWrite) { req.resume(); return json(res, 403, { error: 'forbidden' }); }
    if (part === 'categories' && seg.length === 4 && (req.method === 'PATCH' || req.method === 'PUT')) {
      const input = await readJsonBody(req);
      taxonomyStore.update({ order: input.order, overrides: input.overrides });
      return json(res, 200, { categories: taxonomyStore.list(), taxonomy: taxonomyStore.stored() });
    }
    if (part === 'categories' && seg[4] === 'reset' && seg.length === 5 && req.method === 'POST') {
      taxonomyStore.reset();
      return json(res, 200, { categories: taxonomyStore.list(), taxonomy: taxonomyStore.stored() });
    }
    if (part === 'providers' && seg.length === 6 && req.method === 'POST' && seg[5] === 'test') {
      const provider = await providers.readTest(seg[4], Object.hasOwn(providerProbes || {}, seg[4]) ? providerProbes[seg[4]] : null);
      return json(res, 200, { provider: providerWithImportEvidence(provider, load()) });
    }
    if (part === 'providers' && seg.length === 6 && req.method === 'POST' && seg[5] === 'import-result') {
      await readJsonBody(req);
      return json(res, 200, { provider: providerWithImportEvidence(providers.get(seg[4]), load()) });
    }
    if (req.method === 'POST' && part === 'file' && !id) return json(res, 201, await receiveFile(req));
    if (req.method === 'POST' && !part && !id) {
      const input = await readJsonBody(req);
      const raw = typeof input.text === 'string' ? input.text.trim() : '';
      if (!raw || raw.length > 20000) throw error('invalid_field', 'متن یا لینک بین ۱ تا ۲۰۰۰۰ نویسه لازم است.', 422);
      const link = httpUrl((raw.match(/https?:\/\/\S+/) || [])[0]) || '';
      const rest = raw.replace(/https?:\/\/\S+/, '').trim();
      const kind = kindOf(null, rest, link);
      const given = typeof input.title === 'string' ? input.title.trim().slice(0, 180) : '';
      const title = given || (rest ? rest.split('\n')[0] : link.replace(/^https?:\/\/(www\.)?/, '')).slice(0, 90);
      const source = ['manual', 'vacuum', 'import', 'clipboard'].includes(input.source) ? input.source : 'manual';
      const importProvider = source === 'vacuum' ? 'generic' : source === 'import' && imports.has(input.importProvider) ? input.importProvider : null;
      return json(res, 201, add({ sha256: crypto.createHash('sha256').update(raw).digest('hex'), kind, categoryId: explicitCategory(input) || categoryOf(kind, raw + ' ' + given), title, text: rest, link, source, importProvider, file: null }));
    }
    if (req.method === 'POST' && part === 'import' && !id) {
      const input = await readJsonBody(req);
      const rows = Array.isArray(input.items) ? input.items.slice(0, 5000) : null;
      if (!rows) throw error('invalid_field', 'باندل وارداتی معتبر نیست.', 422);
      // A bundle's category renames/order restore only into a still-default
      // taxonomy; they never overwrite edits the owner already made here.
      if (input.taxonomy && taxonomyStore.isDefault()) taxonomyStore.update(input.taxonomy);
      let added = 0, known = 0;
      for (const row of rows) {
        if (!row || typeof row.title !== 'string' || !row.title.trim()) continue;
        const text = typeof row.text === 'string' ? row.text.slice(0, 20000) : '';
        const link = httpUrl(row.link) || '';
        const raw = [row.title.trim(), text, link].filter(Boolean).join('\n');
        const sha256 = /^[a-f0-9]{64}$/.test(row.sha256 || '') ? row.sha256 : crypto.createHash('sha256').update(raw).digest('hex');
        const kind = ['image', 'video', 'audio', 'pdf', 'link', 'text', 'file'].includes(row.kind) ? row.kind : kindOf(null, text, link);
        const result = add({ sha256, kind, categoryId: explicitCategory(row) || categoryOf(kind, raw),
          title: row.title.trim().slice(0, 180), text, link, source: 'import', importProvider: imports.has(row.importProvider) ? row.importProvider : 'generic', file: null,
          progress: Number.isFinite(row.progress) ? Math.min(100, Math.max(0, Math.round(row.progress))) : null,
          priority: ['low', 'normal', 'high'].includes(row.priority) ? row.priority : 'normal',
          favorite: row.favorite === true,
          tags: cleanTags(row.tags),
          checklist: cleanChecklist(row.checklist) || [],
          prompt: typeof row.prompt === 'string' ? row.prompt.slice(0, 20000) : '',
          linkedProjectId: cleanRef(row.linkedProjectId) ?? null,
          linkedProjectTitle: typeof row.linkedProjectTitle === 'string' ? row.linkedProjectTitle.trim().slice(0, 200) : '',
          convertedTaskId: cleanRef(row.convertedTaskId) ?? null,
          progressFromChecklist: row.progressFromChecklist === true,
          ...(typeof row.legacyCategory === 'string' && row.legacyCategory ? { legacyCategory: row.legacyCategory.slice(0, 120) } : {}) });
        result.duplicate ? known++ : added++;
      }
      // Local conversion records ride along in the bundle; re-importing is a no-op by id.
      const conversions = loadConversions();
      for (const [key, rowsIn] of [['tasks', input.tasks], ['projects', input.projects]]) {
        if (!Array.isArray(rowsIn)) continue;
        for (const row of rowsIn.slice(0, 5000)) {
          if (!row || cleanRef(row.id) == null || typeof row.title !== 'string' || !row.title.trim()) continue;
          if (!conversions[key].some(x => x.id === row.id)) conversions[key].push({ ...row, title: row.title.trim().slice(0, 300) });
        }
      }
      saveConversions(conversions);
      return json(res, 201, { added, known });
    }
    if ((req.method === 'PATCH' || req.method === 'DELETE') && part === 'item' && id) {
      const input = req.method === 'PATCH' ? await readJsonBody(req) : { deleted: true };
      const items = load(), item = items.find(x => x.id === id && !x.deleted);
      if (!item) return json(res, 404, { error: 'not_found' });
      if (typeof input.title === 'string' && input.title.trim()) item.title = input.title.trim().slice(0, 180);
      const nextCategory = explicitCategory(input);
      if (nextCategory) { item.categoryId = nextCategory; item.category = taxonomy.titleOf(nextCategory, taxonomyStore.list()); }
      if (input.progress === null) item.progress = null;
      else if (Number.isFinite(input.progress)) { item.progress = Math.min(100, Math.max(0, Math.round(input.progress))); if (input.progressFromChecklist !== true) item.progressFromChecklist = false; }
      if (['low', 'normal', 'high'].includes(input.priority)) item.priority = input.priority;
      if (typeof input.favorite === 'boolean') item.favorite = input.favorite;
      if (Array.isArray(input.tags)) item.tags = cleanTags(input.tags);
      if (typeof input.text === 'string') item.text = input.text.slice(0, 20000);
      if (typeof input.prompt === 'string') item.prompt = input.prompt.slice(0, 20000);
      if ('checklist' in input) {
        const list = cleanChecklist(input.checklist);
        if (!list) throw error('invalid_field', 'چک‌لیست باید فهرست باشد.', 422);
        item.checklist = list;
      }
      if (typeof input.progressFromChecklist === 'boolean') item.progressFromChecklist = input.progressFromChecklist;
      if (item.progressFromChecklist && item.checklist.length) item.progress = checklistProgress(item.checklist);
      if ('linkedProjectId' in input) {
        const ref = cleanRef(input.linkedProjectId);
        if (ref === undefined) throw error('invalid_field', 'شناسه‌ی پروژه معتبر نیست.', 422);
        if (ref !== item.linkedProjectId && item.conversionReceipts) delete item.conversionReceipts.project;
        item.linkedProjectId = ref;
        if (!ref) item.linkedProjectTitle = '';
      }
      if (typeof input.linkedProjectTitle === 'string') item.linkedProjectTitle = input.linkedProjectTitle.trim().slice(0, 200);
      if ('convertedTaskId' in input) {
        const ref = cleanRef(input.convertedTaskId);
        if (ref === undefined) throw error('invalid_field', 'شناسه‌ی تسک معتبر نیست.', 422);
        if (ref !== item.convertedTaskId && item.conversionReceipts) delete item.conversionReceipts.task;
        item.convertedTaskId = ref;
      }
      if (typeof input.thumb === 'string' && input.thumb.length <= 90000 && /^data:image\/(webp|jpeg|png);base64,[A-Za-z0-9+/=]+$/.test(input.thumb)) item.thumb = input.thumb;
      // Removal only hides the row; the stored file stays recoverable.
      if (input.deleted === true) item.deleted = true;
      save(items);
      return json(res, 200, { item });
    }
    if (req.method === 'POST' && part === 'item' && id && action === 'convert') {
      const input = await readJsonBody(req);
      const mode = input.mode === 'project' ? 'project' : input.mode === 'task' || !input.mode ? 'task' : null;
      if (!mode) throw error('invalid_field', 'mode باید task یا project باشد.', 422);
      const items = load(), item = items.find(x => x.id === id && !x.deleted);
      if (!item) return json(res, 404, { error: 'not_found' });
      const title = (typeof input.title === 'string' && input.title.trim() ? input.title.trim() : item.title).slice(0, mode === 'task' ? 300 : 200);
      const notes = [item.text, item.link, item.checklist.length ? item.checklist.map(x => (x.done ? '☑ ' : '☐ ') + x.text).join('\n') : ''].filter(Boolean).join('\n').slice(0, 2000);
      if (portal?.convert) {
        const linkedId = mode === 'task' ? item.convertedTaskId : item.linkedProjectId;
        const draft = mode === 'task'
          ? { title, projectId: item.linkedProjectId || null, category: item.category, priority: item.priority, notes, toopItemId: id }
          : { title, notes, toopItemId: id };
        const result = await portal.convert(mode, draft, linkedId, actor);
        // The registry commit can outlive a failed inbox write. On retry it
        // returns the original receipt. Reload here to preserve concurrent edits.
        const latest = load();
        const current = latest.find(row => row.id === id);
        const record = result[mode];
        if (mode === 'task') {
          current.convertedTaskId = record.id;
          if (current.progress === null) current.progress = checklistProgress(current.checklist) ?? 0;
        } else {
          current.linkedProjectId = record.id;
          current.linkedProjectTitle = record.title;
        }
        if (result.receipt) current.conversionReceipts = { ...current.conversionReceipts, [mode]: result.receipt.id };
        save(latest);
        return json(res, result.replayed ? 200 : 201, { ...result, item: current, duplicate: !!result.replayed, local: false });
      }
      const conversions = loadConversions();
      // Idempotent: converting twice returns the first record instead of duplicating it.
      if (mode === 'task' && item.convertedTaskId) return json(res, 200, { item, local:true, task: conversions.tasks.find(x => x.id === item.convertedTaskId) || { id: item.convertedTaskId }, duplicate: true });
      if (mode === 'project' && item.linkedProjectId && conversions.projects.some(x => x.id === item.linkedProjectId)) return json(res, 200, { item, local:true, project: conversions.projects.find(x => x.id === item.linkedProjectId), duplicate: true });
      let record;
      if (mode === 'task') {
        const draft = { title, projectId: item.linkedProjectId || null, kind: 'task', category: item.category, categoryId: item.categoryId, priority: item.priority || 'normal', source: 'quick_capture', status: 'draft', notes, toopItemId: item.id };
        record = portal && portal.createTask ? await portal.createTask(draft) : { id: 'tooptask_' + crypto.randomBytes(9).toString('hex'), ...draft, createdAt: new Date().toISOString() };
        if (!portal || !portal.createTask) { conversions.tasks.push(record); saveConversions(conversions); }
        item.convertedTaskId = record.id;
        if (item.progress === null) item.progress = item.checklist.length ? checklistProgress(item.checklist) : 0;
      } else {
        const draft = { title, kind: 'project', status: 'idea', notes, toopItemId: item.id };
        record = portal && portal.createProject ? await portal.createProject(draft) : { id: 'toopprj_' + crypto.randomBytes(9).toString('hex'), ...draft, createdAt: new Date().toISOString() };
        if (!portal || !portal.createProject) { conversions.projects.push(record); saveConversions(conversions); }
        item.linkedProjectId = record.id; item.linkedProjectTitle = record.title || title;
      }
      save(items);
      return json(res, 201, { item, [mode]: record, duplicate: false, local: !(portal && (mode === 'task' ? portal.createTask : portal.createProject)) });
    }
    return json(res, 405, { error: 'method_not_allowed' });
  }
  return { route };
}
module.exports = { createToopBox, CATEGORIES, cleanChecklist, checklistProgress, taxonomy };
