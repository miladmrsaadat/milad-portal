'use strict';
// Local Toop inbox: every dropped link, text or file becomes one row. Nothing leaves this machine.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const MAX_FILE = 500 * 1024 * 1024;
const CATEGORIES = ['موسیقی', 'پرامپت', 'ویدیو', 'تصویر', 'سند و آموزش', 'لینک', 'نرم‌افزار', 'ایده', 'متفرقه'];
// Only these are ever labelled with a renderable type; everything else downloads as bytes.
const MIME = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', gif: 'image/gif',
  mp4: 'video/mp4', webm: 'video/webm', mov: 'video/quicktime', mp3: 'audio/mpeg', wav: 'audio/wav', m4a: 'audio/mp4', ogg: 'audio/ogg', flac: 'audio/flac', pdf: 'application/pdf' };

const httpUrl = value => { try { const u = new URL(value); return /^https?:$/.test(u.protocol) && !u.username && !u.password ? u.href : null; } catch (_) { return null; } };
const kindOf = (mime, text, link) => mime ? (mime === 'application/pdf' ? 'pdf' : mime.startsWith('image/') ? 'image' : mime.startsWith('video/') ? 'video' : mime.startsWith('audio/') ? 'audio' : 'file') : link ? 'link' : 'text';
function categoryOf(kind, words) {
  if (/suno|سونو|music|song|lyric|آهنگ|موسیقی|ترانه|کاور/i.test(words)) return 'موسیقی';
  if (/prompt|پرامپت/i.test(words)) return 'پرامپت';
  if (/github\.com|\.(exe|apk|msi|zip|js|py)\b/i.test(words)) return 'نرم‌افزار';
  return { image: 'تصویر', video: 'ویدیو', audio: 'موسیقی', pdf: 'سند و آموزش', link: 'لینک', text: 'ایده' }[kind] || 'متفرقه';
}

function createToopBox({ runtime, readJsonBody, json, error }) {
  const root = path.join(runtime, 'toop-box');
  const files = path.join(root, 'files');
  const index = path.join(root, 'items.json');
  const load = () => { try { return JSON.parse(fs.readFileSync(index, 'utf8')); } catch (e) { if (e.code === 'ENOENT') return []; throw error('toop_index_unreadable', 'فهرست توپ خوانده نشد. فایل اصلی دست‌نخورده ماند.', 500); } };
  function save(items) {
    fs.mkdirSync(root, { recursive: true, mode: 0o700 });
    fs.writeFileSync(index + '.tmp', JSON.stringify(items), { mode: 0o600 });
    fs.renameSync(index + '.tmp', index);
  }
  function add(fields) {
    const items = load();
    const same = items.find(x => !x.deleted && x.sha256 === fields.sha256);
    if (same) return { item: same, duplicate: true };
    const item = { id: 'toop_' + crypto.randomBytes(9).toString('hex'), createdAt: new Date().toISOString(), thumb: '', deleted: false, progress: null, priority: 'normal', favorite: false, tags: [], source: 'manual', ...fields };
    items.push(item); save(items);
    return { item, duplicate: false };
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
          resolve(add({ sha256, kind, category: categoryOf(kind, name + ' ' + note), title: name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim() || name, text: note.slice(0, 20000), link: httpUrl(link) || '', source: 'file', file: { name, size, mime } }));
        } catch (e) { fail(e); }
      });
      req.pipe(out);
    });
  }
  async function route(req, res, pathname, canWrite) {
    const match = /^\/api\/v1\/toop-box(?:\/(file|item|export|import))?(?:\/(toop_[a-f0-9]{18}))?$/.exec(pathname);
    if (!match) return json(res, 404, { error: 'not_found' });
    const [, part, id] = match;
    if (req.method === 'GET' && !part && !id) return json(res, 200, { categories: CATEGORIES, items: load().filter(x => !x.deleted).reverse() });
    if (req.method === 'GET' && part === 'export' && !id) return json(res, 200, { app: 'milad-toop', version: 1, exportedAt: new Date().toISOString(), categories: CATEGORIES, items: load().filter(x => !x.deleted) });
    if (req.method === 'GET' && part === 'file' && id) {
      const item = load().find(x => x.id === id && !x.deleted && x.file);
      const target = item && path.join(files, item.sha256);
      if (!target || !fs.existsSync(target)) return json(res, 404, { error: 'not_found' });
      res.writeHead(200, { 'content-type': item.file.mime, 'content-length': fs.statSync(target).size, 'cache-control': 'private, no-store',
        'content-disposition': "attachment; filename*=UTF-8''" + encodeURIComponent(item.file.name).replace(/['()*]/g, c => '%' + c.charCodeAt(0).toString(16)) });
      return fs.createReadStream(target).pipe(res);
    }
    if (!canWrite) { req.resume(); return json(res, 403, { error: 'forbidden' }); }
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
      return json(res, 201, add({ sha256: crypto.createHash('sha256').update(raw).digest('hex'), kind, category: CATEGORIES.includes(input.category) ? input.category : categoryOf(kind, raw + ' ' + given), title, text: rest, link, source, file: null }));
    }
    if (req.method === 'POST' && part === 'import' && !id) {
      const input = await readJsonBody(req);
      const rows = Array.isArray(input.items) ? input.items.slice(0, 5000) : null;
      if (!rows) throw error('invalid_field', 'باندل وارداتی معتبر نیست.', 422);
      let added = 0, known = 0;
      for (const row of rows) {
        if (!row || typeof row.title !== 'string' || !row.title.trim()) continue;
        const text = typeof row.text === 'string' ? row.text.slice(0, 20000) : '';
        const link = httpUrl(row.link) || '';
        const raw = [row.title.trim(), text, link].filter(Boolean).join('\n');
        const sha256 = /^[a-f0-9]{64}$/.test(row.sha256 || '') ? row.sha256 : crypto.createHash('sha256').update(raw).digest('hex');
        const kind = ['image', 'video', 'audio', 'pdf', 'link', 'text', 'file'].includes(row.kind) ? row.kind : kindOf(null, text, link);
        const result = add({ sha256, kind, category: CATEGORIES.includes(row.category) ? row.category : categoryOf(kind, raw),
          title: row.title.trim().slice(0, 180), text, link, source: 'import', file: null,
          progress: Number.isFinite(row.progress) ? Math.min(100, Math.max(0, Math.round(row.progress))) : null,
          priority: ['low', 'normal', 'high'].includes(row.priority) ? row.priority : 'normal',
          favorite: row.favorite === true,
          tags: Array.isArray(row.tags) ? row.tags.filter(t => typeof t === 'string').slice(0, 12).map(t => t.slice(0, 40)) : [] });
        result.duplicate ? known++ : added++;
      }
      return json(res, 201, { added, known });
    }
    if ((req.method === 'PATCH' || req.method === 'DELETE') && part === 'item' && id) {
      const input = req.method === 'PATCH' ? await readJsonBody(req) : { deleted: true };
      const items = load(), item = items.find(x => x.id === id && !x.deleted);
      if (!item) return json(res, 404, { error: 'not_found' });
      if (typeof input.title === 'string' && input.title.trim()) item.title = input.title.trim().slice(0, 180);
      if (CATEGORIES.includes(input.category)) item.category = input.category;
      if (input.progress === null) item.progress = null;
      else if (Number.isFinite(input.progress)) item.progress = Math.min(100, Math.max(0, Math.round(input.progress)));
      if (['low', 'normal', 'high'].includes(input.priority)) item.priority = input.priority;
      if (typeof input.favorite === 'boolean') item.favorite = input.favorite;
      if (Array.isArray(input.tags)) item.tags = input.tags.filter(t => typeof t === 'string').slice(0, 12).map(t => t.trim().slice(0, 40)).filter(Boolean);
      if (typeof input.text === 'string') item.text = input.text.slice(0, 20000);
      if (typeof input.thumb === 'string' && input.thumb.length <= 90000 && /^data:image\/(webp|jpeg|png);base64,[A-Za-z0-9+/=]+$/.test(input.thumb)) item.thumb = input.thumb;
      // Removal only hides the row; the stored file stays recoverable.
      if (input.deleted === true) item.deleted = true;
      save(items);
      return json(res, 200, { item });
    }
    return json(res, 405, { error: 'method_not_allowed' });
  }
  return { route };
}
module.exports = { createToopBox, CATEGORIES };
