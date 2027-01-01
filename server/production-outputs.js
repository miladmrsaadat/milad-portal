'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const library = require('./library');
const { persist } = require('./film-source');

const types = {
  subtitle: 'text/vtt',
  music: 'audio/', film: 'video/', animation: 'video/', dubbing: 'audio/',
  image: 'image/', cover: 'image/', stem: 'audio/'
};
const sources = {
  music: ['music', 'cover', 'stem'],
  film: ['subtitle', 'film', 'animation', 'dubbing', 'cover', 'stem'],
  google: Object.keys(types),
  barbod: Object.keys(types),
  manual: Object.keys(types)
};
const base = '/api/v1/production-outputs';
const checksum = /^[a-f0-9]{64}$/;
const digest = bytes => createHash('sha256').update(bytes).digest('hex');
const isFinal = item => item.available && !['subtitle','cover','stem'].includes(item.type) && ((item.status === 'archived' && item.variant === 'final' && item.qa === 'approved') ||
  (item.status === 'rendered' && item.variant === 'final'));

function googlePanels(env) {
  return Object.fromEntries(Object.keys(types).filter(type => !['stem','subtitle'].includes(type)).map(type => {
    let url = null;
    try {
      const target = new URL(env['MILAD_GOOGLE_STUDIO_' + type.toUpperCase() + '_URL']);
      if ((target.protocol === 'https:' || target.origin === 'http://localhost:3971') &&
          !target.username && !target.password && !target.search && !target.hash) url = target.href;
    } catch { /* No owner-configured URL for this panel. */ }
    return [type, url];
  }));
}

function existingOutputs(db) {
  const entries = db.studioEntries || [];
  const projectMap = new Map(db.projects.map(project => [project.id, project]));
  const timelines = new Map(entries.filter(entry => entry.type === 'timeline').map(entry => [entry.id, entry]));
  const resultReceipts = new Map(db.receipts.filter(r => r.operation.type === 'film.result').map(r => [r.operationId, r]));
  const selectedEntries = new Map(entries.filter(e => e.type === 'chooseAudio').map(e => [e.assetId, e]));
  const renders = entries.filter(e => e.type === 'render' && projectMap.has(e.projectId)).map(entry => {
    const timeline = timelines.get(entry.entryId);
    const project = projectMap.get(entry.projectId);
    const sound = timeline?.timeline?.soundtrack;
    const output = entry.output;
    return {
      id: entry.id, workId: entry.projectId + ':film', projectId: entry.projectId, sourcePanel: 'film',
      type: 'film', title: project.title + (entry.preview ? ' · پیش‌نمایش' : ''), version: timeline?.version || 1,
      createdAt: entry.at, status: entry.status, mimeType: 'video/mp4', checksum: output?.files?.['movie.mp4'],
      thumbnailChecksum: output?.files?.['cover.png'], thumbnailMime: 'image/png', duration: output?.duration, width: output?.width, height: output?.height,
      sourceProjectId: sound?.projectId, sourceArtifactId: sound?.assetId,
      receiptId: resultReceipts.get(entry.id)?.id, variant: entry.preview ? 'preview' : 'final',
      filename: 'movie.mp4'
    };
  });
  const audio = db.audioAssets.filter(asset => selectedEntries.has(asset.id) && projectMap.has(asset.projectId)).map(asset => {
    const project = projectMap.get(asset.projectId);
    const selected = selectedEntries.get(asset.id);
    const versions = [...new Set(db.audioAssets.filter(a => a.projectId === project.id).map(a => a.audioVersionId))];
    return {
      id: asset.id, workId: project.id + ':music', projectId: project.id, sourcePanel: 'music', type: 'music',
      title: project.title, version: versions.indexOf(asset.audioVersionId) + 1, originalVersionId: asset.audioVersionId,
      createdAt: selected.at, status: project.selectedLocalAudioId === asset.id ? 'selected' : 'superseded',
      mimeType: asset.mimeType, checksum: asset.sourceSha256, duration: asset.durationSec, filename: asset.filename,
      receiptId: selected.receiptId, storage: 'audio-assets'
    };
  });
  return [...(db.productionOutputs || []), ...renders, ...audio];
}

function counts(items) {
  const hashes = new Set();
  for (const item of items) {
    if (item.available) hashes.add(item.checksum);
    if (item.thumbnailAvailable) hashes.add(item.thumbnailChecksum);
  }
  return {
    projects: new Set(items.map(item=>item.projectId)).size,
    drafts: new Set(items.filter(item=>item.variant==='draft').map(item=>item.workId)).size,
    works: new Set(items.map(item => item.workId)).size,
    finalWorks: new Set(items.filter(isFinal).map(item => item.workId)).size,
    versions: new Set(items.map(item => item.workId + ':' + item.version)).size,
    files: hashes.size,
    stems: items.filter(item => item.type === 'stem' && item.available).length
  };
}

function group(items, field) {
  return Object.fromEntries([...new Set(items.map(item => item[field]))].map(value => [
    value, counts(items.filter(item => item[field] === value))
  ]));
}

function periods(createdAt) {
  if(!Number.isFinite(Date.parse(createdAt)))return {};
  const date = new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Tehran'}).format(new Date(createdAt));
  const friday = new Date(date+'T00:00:00Z');
  friday.setUTCDate(friday.getUTCDate()-(friday.getUTCDay()+2)%7);
  return {month:date.slice(0,7),week:friday.toISOString().slice(0,10)};
}

function createOutputs({ runtime, loadDb, persistDb, withWriteLock, json, error, now, id, safeId, receipt }) {
  const root = path.join(runtime, 'film-assets');
  const fail = (code, status = 422) => { throw error(code, code, status); };
  const localFile = (hash, storage = 'film-assets') => checksum.test(hash || '') ? path.join(runtime, storage, hash + '.blob') : null;
  const exists = file => file && fs.statSync(file, { throwIfNoEntry: false })?.isFile() === true;

  const batch = require('./output-batch')({root, loadDb,persistDb,withWriteLock,json,fail,now,id,receipt,sources,types});
  async function upload(req, res) {
    const headers = req.headers;
    const projectId = safeId(headers['x-project-id'], 'projectId');
    const sourcePanel = headers['x-output-source'], type = headers['x-output-type'];
    const parentId = safeId(headers['x-output-parent'], 'parentArtifactId');
    const promptId = safeId(headers['x-output-prompt'], 'promptVersionId');
    const jobId = headers['x-output-job'];
    const mime = headers['x-library-mime'];
    if (headers['content-type'] !== 'application/octet-stream' || !Object.hasOwn(sources, sourcePanel) ||
        type==='subtitle' || !sources[sourcePanel].includes(type) || !mime?.startsWith(types[type]) ||
        !checksum.test(headers['x-library-sha256'] || '') ||
        (jobId != null && !/^[a-zA-Z0-9_-]{1,120}$/.test(jobId))) fail('invalid_output_metadata');

    function context(db) {
      if (db.emergencyStop) fail('emergency_stop', 423);
      const project = db.projects.find(entry => entry.id === projectId);
      if (!project) fail('project_not_found', 404);
      if (sourcePanel === 'barbod' && !/باربد|barbod/i.test(project.title)) fail('invalid_output_metadata');
      const all = existingOutputs(db);
      const prior = parentId ? all.find(item => item.id === parentId) : null;
      if (parentId && (!prior || prior.projectId !== projectId || prior.type !== type ||
          prior.sourcePanel !== sourcePanel || prior.status !== 'archived')) fail('invalid_output_parent');
      if (promptId && !db.studioEntries?.some(e => e.id === promptId && e.type === 'version' &&
          (e.projectId === projectId || db.projects.some(p => p.id === projectId && p.catalogId && p.catalogId === e.catalogId)) &&
          ['approved', 'returned', 'confirmed_manual'].includes(e.status))) fail('invalid_output_prompt');
      return prior;
    }

    context(loadDb().db);
    let inspected;
    try { inspected = await library.inspect(req, root, { production: true }); }
    catch { fail('invalid_output_media'); }

    const result = await withWriteLock(() => {
      const { db } = loadDb();
      const prior = context(db);
      const items = (db.productionOutputs ||= []);
      const asset = inspected.asset;
      const duplicate = items.find(item => item.projectId === projectId && item.sourcePanel === sourcePanel &&
        item.type === type && item.checksum === asset.hash && item.parentArtifactId === parentId);
      if (duplicate && (duplicate.externalJobId !== jobId || duplicate.promptVersionId !== promptId)) fail('output_metadata_conflict', 409);
      const thumbnail = asset.thumb && Buffer.from(asset.thumb, 'base64');
      const thumbnailChecksum = thumbnail && digest(thumbnail);
      try {
        persist(root, inspected);
        if (thumbnail && (!duplicate || duplicate.thumbnailChecksum === thumbnailChecksum)) {
          persist(root, { asset:{ hash:thumbnailChecksum }, bytes:thumbnail });
        }
      } catch (error) {
        if (error.message === 'source_changed') fail('output_checksum_mismatch', 409);
        throw error;
      }
      if (duplicate) return { item: duplicate, replayed: true };
      const artifactId = id('out');
      const workId = prior?.workId || artifactId;
      const version = prior ? 1 + Math.max(...items.filter(item => item.workId === workId).map(item => item.version)) : 1;
      const item = {
        id: artifactId, workId, projectId, sourcePanel, type, title: prior?.title || asset.name, version,
        createdAt: now(), status: 'archived', mimeType: asset.mime, checksum: asset.hash, filename: asset.name,
        duration: asset.duration, width: asset.width, height: asset.height, sizeBytes: asset.size,
        thumbnailChecksum, thumbnailMime: thumbnail ? 'image/jpeg' : undefined,
        parentArtifactId: parentId, promptVersionId: promptId, externalJobId: jobId
      };
      db.revision++;
      const saved = receipt(db, { id: artifactId, type: 'production.output.archive' }, item, 'completed');
      item.receiptId = saved.id;
      items.push(item);
      persistDb(db);
      return { item, replayed: false };
    });
    return json(res, result.replayed ? 200 : 201, result);
  }

  function stream(req, res, item, action) {
    const thumbnail = action === 'thumbnail';
    const hash = thumbnail ? item.thumbnailChecksum : item.checksum;
    const file = localFile(hash, thumbnail ? 'film-assets' : item.storage);
    if (!exists(file)) fail('output_file_missing', 404);
    const bytes = fs.readFileSync(file);
    if (digest(bytes) !== hash) fail('output_checksum_mismatch', 409);
    const headers = {
      'content-type': thumbnail ? item.thumbnailMime : item.mimeType,
      'cache-control': 'private, no-store',
      'x-content-type-options': 'nosniff',
      'accept-ranges': 'bytes'
    };
    if (action === 'download') {
      const name = encodeURIComponent(item.filename || 'artifact').replace(/['()*]/g, c => '%' + c.charCodeAt(0).toString(16));
      headers['content-disposition'] = "attachment; filename*=UTF-8''" + name;
    }
    const range = req.headers.range?.match(/^bytes=(\d*)-(\d*)$/);
    let start = 0, end = bytes.length - 1;
    if (range?.[1]) {
      start = Number(range[1]);
      if (range[2]) end = Math.min(end, Number(range[2]));
    } else if (range?.[2]) {
      start = Math.max(0, bytes.length - Number(range[2]));
    }
    if (req.headers.range && (!range || (!range[1] && !range[2]) || start > end)) {
      res.writeHead(416, { ...headers, 'content-range': 'bytes */' + bytes.length });
      return res.end();
    }
    if (range) headers['content-range'] = `bytes ${start}-${end}/${bytes.length}`;
    headers['content-length'] = end - start + 1;
    res.writeHead(range ? 206 : 200, headers);
    return res.end(bytes.subarray(start, end + 1));
  }

  return async function route(req, res, url) {
    if (req.method === 'POST' && [base+'/batch',base+'/batch/preview'].includes(url.pathname))
      return batch(req,res,url.pathname.endsWith('/preview'));
    if (req.method === 'POST' && url.pathname === base) return upload(req, res);
    if (req.method !== 'GET') fail('method', 405);
    const { db } = loadDb();
    const items = existingOutputs(db);
    if (url.pathname !== base) {
      const [, , , , artifactId, action] = url.pathname.split('/');
      const item = items.find(entry => entry.id === artifactId);
      if (!item || !['preview', 'download', 'thumbnail'].includes(action) || url.pathname !== base + '/' + artifactId + '/' + action) {
        fail('output_not_found', 404);
      }
      return stream(req, res, item, action);
    }
    const view = items.map(({ storage, ...item }) => {
      const available = !!exists(localFile(item.checksum, storage));
      return { ...item, ...periods(item.createdAt), available, final: isFinal({ ...item, available }),
        thumbnailAvailable: !!exists(localFile(item.thumbnailChecksum)) };
    }).sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
    const projects = db.projects.map(({ id, title, kind }) => ({ id, title, kind }));
    return json(res, 200, {
      items: view, projects, googlePanels: googlePanels(process.env),
      analytics: { ...counts(view), byMonth: group(view,'month'), byWeek: group(view,'week'), byType: group(view, 'type'), bySource: group(view, 'sourcePanel'), byStatus: group(view, 'status') }
    });
  };
}

module.exports = { createOutputs, periods, counts };
