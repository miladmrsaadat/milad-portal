'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const Cover = require('./cover-art');

function createCoverArtApi(ctx) {
  const {
    COVER_DIR, AUDIO_DIR, loadDb, withWriteLock, requireScope, SCOPES, requireIdempotency,
    expectedRevision, idempotent, saveIdempotency, receipt, persistDb, audit,
    now, id, json, error, safeId,
  } = ctx;

  function requireCoverScope(user) { requireScope(user, SCOPES.covers); }
  function canonicalProject(db, projectId) {
    const project = db.projects.find(item => item.id === projectId);
    if (!project) throw error('cover_project_not_found', 'The song must exist in the canonical shared registry.', 422);
    if (project.kind !== 'music') throw error('cover_project_kind_mismatch', 'Cover Art Lab records can only attach to a canonical music project.', 422);
    return project;
  }
  function findAsset(db, assetId, projectId, kind, targetKey = null) {
    const asset = db.coverAssets.find(item => item.id === assetId);
    if (!asset || asset.projectId !== projectId || (kind && asset.assetKind !== kind) || (targetKey && asset.targetKey !== targetKey)) throw error('cover_asset_binding_invalid', 'The image asset is missing or is not bound to this project, target, and role.', 422);
    const extension = asset.mimeType === 'image/png' ? 'png' : asset.mimeType === 'image/webp' ? 'webp' : asset.mimeType === 'image/jpeg' ? 'jpg' : null;
    const contentPath = extension && path.join(COVER_DIR, `${asset.sourceSha256}.${extension}`);
    if (!contentPath || !fs.existsSync(contentPath)) throw error('cover_asset_content_missing', 'The private image bytes are missing; approval and apply are blocked.', 409);
    const bytes = fs.readFileSync(contentPath);
    if (bytes.length !== asset.sizeBytes || crypto.createHash('sha256').update(bytes).digest('hex') !== asset.sourceSha256) throw error('cover_asset_hash_mismatch', 'The private image bytes no longer match the immutable asset checksum.', 409);
    return asset;
  }
  function assertAudioTarget(db, projectId, target, targetKey) {
    if (!target || !targetKey || Cover.targetKey({ ...target, projectId }) !== targetKey) throw error('cover_target_binding_invalid', 'The target binding is missing or its exact target fingerprint does not match.', 422);
    if (!db.projects.some(item => item.id === projectId && item.kind === 'music')) throw error('cover_project_kind_mismatch', 'The cover target must belong to a canonical music project.', 422);
    const audio = db.audioAssets.find(item => item.id === target.audioAssetId && item.projectId === projectId && item.audioVersionId === target.audioVersionId && item.sourceSha256 === target.audioSha256);
    if (!audio) throw error('cover_target_audio_mismatch', 'The exact audio asset/version/hash is not registered under this music project.', 422);
    const audioPath = path.join(AUDIO_DIR, `${audio.sourceSha256}.blob`);
    if (!fs.existsSync(audioPath)) throw error('cover_target_audio_missing', 'The bound private audio file is missing; approval and apply are blocked.', 409);
    const bytes = fs.readFileSync(audioPath);
    if (bytes.length !== audio.sizeBytes || crypto.createHash('sha256').update(bytes).digest('hex') !== audio.sourceSha256) throw error('cover_target_audio_hash_mismatch', 'The bound audio bytes do not match the immutable source checksum.', 409);
    return audio;
  }
  function requireTargetKey(input, cover) {
    if (typeof input.targetKey !== 'string' || input.targetKey !== cover.targetKey) throw error('cover_target_mismatch', 'The requested action is not bound to the candidate\'s exact song/account/version target.', 409, { expectedTargetKey: cover.targetKey });
  }
  function assertReferences(db, projectId, references, targetKey) {
    for (const ref of references) findAsset(db, ref.assetId, projectId, 'reference', targetKey);
  }
  function consentHeaders(req, projectId) {
    const role = String(req.headers['x-cover-asset-kind'] || '');
    const type = String(req.headers['x-cover-mime-type'] || '');
    let filename = String(req.headers['x-cover-filename'] || '');
    let consentFilename = String(req.headers['x-cover-storage-consent-filename'] || '');
    try { filename = decodeURIComponent(filename); consentFilename = decodeURIComponent(consentFilename); }
    catch (_) { throw error('cover_storage_consent_required', 'Filename consent headers must be valid URL encoding.', 403); }
    const confirmedAt = String(req.headers['x-cover-storage-consent-at'] || '');
    const atMs = Date.parse(confirmedAt);
    const consentProject = String(req.headers['x-cover-storage-consent-project-id'] || '');
    const targetKey = String(req.headers['x-cover-storage-consent-target-key'] || '');
    const consentSize = Number(req.headers['x-cover-storage-consent-size-bytes']);
    const consentSha256 = String(req.headers['x-cover-storage-consent-sha256'] || '');
    if (!['reference', 'candidate'].includes(role) || req.headers['x-cover-local-consent'] !== 'yes' || consentProject !== projectId || !/^[a-f0-9]{64}$/.test(targetKey) || !/^[a-f0-9]{64}$/.test(consentSha256) || consentFilename !== filename || !Number.isSafeInteger(consentSize) || consentSize <= 0 || !Number.isFinite(atMs) || Math.abs(Date.now() - atMs) > 5 * 60 * 1000) {
      throw error('cover_storage_consent_required', 'Recent storage consent must match the exact project, song/account/version target, filename, file size, SHA-256, and private Portal storage purpose.', 403);
    }
    return { role, type, filename, confirmedAt, consentSize, consentSha256, targetKey };
  }
  async function receiveImage(req) {
    const maxBytes = Cover.MAX_IMAGE_BYTES;
    if (Number(req.headers['content-length'] || 0) > maxBytes) { req.resume(); throw error('cover_image_too_large', 'Image exceeds the 15 MiB upload limit.', 413); }
    fs.mkdirSync(COVER_DIR, { recursive: true, mode: 0o700 }); fs.chmodSync(COVER_DIR, 0o700);
    const tempPath = path.join(COVER_DIR, `upload-${crypto.randomUUID()}.tmp`);
    const out = fs.createWriteStream(tempPath, { flags: 'wx', mode: 0o600 });
    const digest = crypto.createHash('sha256'); let size = 0; let oversized = false;
    try {
      for await (const chunk of req) {
        size += chunk.length;
        if (size > maxBytes) { oversized = true; break; }
        digest.update(chunk);
        if (!out.write(chunk)) await new Promise((resolve, reject) => { out.once('drain', resolve); out.once('error', reject); });
      }
      out.end(); await new Promise((resolve, reject) => { out.once('finish', resolve); out.once('error', reject); });
    } catch (e) { out.destroy(); try { fs.unlinkSync(tempPath); } catch (_) {} throw e; }
    if (oversized) { try { fs.unlinkSync(tempPath); } catch (_) {} req.resume(); throw error('cover_image_too_large', 'Image exceeds the 15 MiB upload limit.', 413); }
    if (!size) { try { fs.unlinkSync(tempPath); } catch (_) {} throw error('cover_image_missing', 'A non-empty image is required.', 422); }
    const fd = await fs.promises.open(tempPath, 'r'); const header = Buffer.alloc(Math.min(64, size));
    try { await fd.read(header, 0, header.length, 0); } finally { await fd.close(); }
    return { tempPath, size, sha256: digest.digest('hex'), header };
  }
  async function storeImage(req, res, user) {
    requireCoverScope(user);
    const projectId = safeId(req.headers['x-cover-project-id'], 'projectId');
    const consent = consentHeaders(req, projectId);
    const key = requireIdempotency(req);
    const initial = loadDb().db; canonicalProject(initial, projectId);
    const target = initial.coverCandidates.find(item => item.targetKey === consent.targetKey)?.target;
    let targetInput = target;
    if (req.headers['x-cover-target']) {
      try { targetInput = JSON.parse(String(req.headers['x-cover-target'])); }
      catch (_) { throw error('cover_target_binding_invalid', 'The exact target consent payload is not valid JSON.', 422); }
    }
    assertAudioTarget(initial, projectId, targetInput, consent.targetKey);
    const upload = await receiveImage(req);
    try {
      if (consent.consentSize !== upload.size || consent.consentSha256 !== upload.sha256) throw error('cover_storage_consent_mismatch', 'Uploaded bytes differ from the exact size or SHA-256 covered by consent.', 403);
      const verified = Cover.inspectImage({ filename: consent.filename, mimeType: consent.type, size: upload.size, header: upload.header });
      const dimensions = await Cover.decodeImageFile(upload.tempPath);
      const assetId = Cover.assetId({ projectId, role: consent.role, targetKey: consent.targetKey, sha256: upload.sha256 });
      const consentRecord = { scope: 'portal_private_storage_only', confirmed: true, actorId: user.id, confirmedAt: consent.confirmedAt, receiptVersion: 'cover-storage-consent/3', projectId, targetKey: consent.targetKey, assetKind: consent.role, filename: verified.filename, sizeBytes: upload.size, sha256: upload.sha256 };
      const payload = { projectId, targetKey: consent.targetKey, assetKind: consent.role, filename: verified.filename, mimeType: verified.mimeType, sha256: upload.sha256, sizeBytes: upload.size, dimensions, consentVersion: consentRecord.receiptVersion };
      const result = await withWriteLock(async () => {
        const x = loadDb(); const replay = idempotent(x.db, key, payload); if (replay) return { response: replay, status: 200 };
        expectedRevision({ expectedRevision: Number(req.headers['x-expected-revision']) }, x.db); canonicalProject(x.db, projectId); assertAudioTarget(x.db, projectId, targetInput, consent.targetKey);
        const existing = x.db.coverAssets.find(item => item.id === assetId);
        if (existing) {
          try { fs.unlinkSync(upload.tempPath); } catch (_) {}
          const response = { asset: existing, revision: x.db.revision, unchanged: true };
          saveIdempotency(x.db, key, payload, response); persistDb(x.db);
          return { response, status: 200 };
        }
        const storedName = `${upload.sha256}.${verified.extension}`;
        const storedPath = path.join(COVER_DIR, storedName);
        if (!fs.existsSync(storedPath)) fs.renameSync(upload.tempPath, storedPath); else fs.unlinkSync(upload.tempPath);
        try { fs.chmodSync(storedPath, 0o600); } catch (_) {}
        const asset = { id: assetId, projectId, targetKey: consent.targetKey, assetKind: consent.role, sourceSha256: upload.sha256, sizeBytes: upload.size, width: dimensions.width, height: dimensions.height, filename: verified.filename, mimeType: verified.mimeType, immutable: true, consent: consentRecord, contentPath: `/api/v1/music/covers/assets/${assetId}/content`, createdAt: now(), createdBy: user.id };
        x.db.coverAssets.push(asset); x.db.revision += 1;
        const r = receipt(x.db, { id: id('op'), type: 'music.cover.asset.store' }, { assetId, projectId, assetKind: consent.role, sourceSha256: upload.sha256, sizeBytes: upload.size }, 'completed');
        const response = { asset, receipt: r, revision: x.db.revision };
        saveIdempotency(x.db, key, payload, response); audit('music.cover.asset_stored', { actor: user.id, assetId, projectId, assetKind: consent.role, sourceSha256: upload.sha256, sizeBytes: upload.size, receiptId: r.id });
        persistDb(x.db); return { response, status: 201 };
      });
      return json(res, result.status, result.response);
    } catch (e) { try { fs.unlinkSync(upload.tempPath); } catch (_) {} throw e; }
  }
  async function createRecord(req, res, user) {
    requireCoverScope(user); const input = await ctx.readJsonBody(req); const data = Cover.validateCoverInput(input); const key = requireIdempotency(req);
    const result = await withWriteLock(async () => {
      const x = loadDb(); const replay = idempotent(x.db, key, input); if (replay) return { response: replay, status: 200 };
      expectedRevision(input, x.db); const project = canonicalProject(x.db, data.projectId);
      assertAudioTarget(x.db, data.projectId, data.target, data.targetKey);
      assertReferences(x.db, data.projectId, data.references, data.targetKey);
      const coverAsset = data.coverAssetId ? findAsset(x.db, data.coverAssetId, data.projectId, 'candidate', data.targetKey) : null;
      if (data.parentCoverId && !x.db.coverCandidates.some(item => item.id === data.parentCoverId && item.projectId === data.projectId)) throw error('cover_parent_not_found', 'An edit parent must be an existing cover in the same song project.', 422);
      const status = coverAsset ? 'candidate' : 'draft';
      const candidate = {
        id: id('cover'), projectId: data.projectId, songId: data.songId, target: data.target, targetKey: data.targetKey, songTitle: data.title || project.title,
        audioVersionId: data.audioVersionId, prompt: data.prompt, refinedPrompt: data.refinedPrompt,
        promptParts: data.promptParts, mode: data.mode, aspectRatio: data.aspectRatio, generationType: data.generationType,
        references: data.references, parentCoverId: data.parentCoverId, coverAssetId: coverAsset?.id || null, thumbnailAssetId: coverAsset?.id || null,
        status, appliedToSong: false, appliedAt: null, approvedAt: null, approvedBy: null,
        targetProvider: 'suno-visuals', sourceProvider: coverAsset ? 'manual-import' : null,
        sourceClaim: coverAsset ? data.importedFrom : null, sourceClaimVerification: data.importedFrom ? 'user_asserted_not_verified' : null,
        generationReceipt: null, providerRequestSent: false, providerStatus: 'not_connected', syncState: coverAsset ? 'manual_import_not_synced' : 'not_connected',
        notes: data.notes, revision: x.db.revision + 1, createdAt: now(), updatedAt: now(), createdBy: user.id,
      };
      x.db.coverCandidates.push(candidate); x.db.revision += 1;
      const r = receipt(x.db, { id: id('op'), type: status === 'draft' ? 'music.cover.draft.create' : 'music.cover.candidate.import' }, { coverId: candidate.id, projectId: data.projectId, status, promptSha256: crypto.createHash('sha256').update(data.prompt).digest('hex'), sourceProvider: candidate.sourceProvider }, 'completed');
      const response = { cover: candidate, receipt: r, revision: x.db.revision };
      saveIdempotency(x.db, key, input, response); audit(status === 'draft' ? 'music.cover.draft_created' : 'music.cover.candidate_imported', { actor: user.id, coverId: candidate.id, projectId: data.projectId, status, sourceProvider: candidate.sourceProvider, receiptId: r.id });
      persistDb(x.db); return { response, status: 201 };
    });
    return json(res, result.status, result.response);
  }
  async function updateDraft(req, res, user, coverId) {
    requireCoverScope(user); const input = await ctx.readJsonBody(req); const key = requireIdempotency(req);
    if (Object.prototype.hasOwnProperty.call(input, 'status') || Object.prototype.hasOwnProperty.call(input, 'coverAssetId') || Object.prototype.hasOwnProperty.call(input, 'appliedToSong')) throw error('cover_transition_endpoint_required', 'Status, candidate import, approval, and apply must use their dedicated endpoints.', 422);
    const result = await withWriteLock(async () => {
      const x = loadDb(); const replay = idempotent(x.db, key, input); if (replay) return { response: replay, status: 200 };
      expectedRevision(input, x.db); const cover = x.db.coverCandidates.find(item => item.id === coverId);
      if (!cover) throw error('cover_not_found', 'Cover record not found.', 404);
      if (cover.status !== 'draft') throw error('cover_immutable_after_candidate', 'Candidates, approvals, and applied covers are immutable; create an edit child instead.', 409);
      const fields = ['title', 'prompt', 'refinedPrompt', 'promptParts', 'mode', 'aspectRatio', 'generationType', 'references', 'audioVersionId', 'target', 'parentCoverId', 'notes'];
      const merged = { ...cover, ...Object.fromEntries(fields.filter(k => Object.prototype.hasOwnProperty.call(input, k)).map(k => [k, input[k]])), expectedRevision: input.expectedRevision };
      const data = Cover.validateCoverInput(merged); assertReferences(x.db, cover.projectId, data.references, data.targetKey);
      assertAudioTarget(x.db, cover.projectId, data.target, data.targetKey);
      if (data.parentCoverId && !x.db.coverCandidates.some(item => item.id === data.parentCoverId && item.projectId === cover.projectId)) throw error('cover_parent_not_found', 'An edit parent must be an existing cover in the same song project.', 422);
      Object.assign(cover, { songId: data.songId, target: data.target, targetKey: data.targetKey, songTitle: data.title || cover.songTitle, audioVersionId: data.audioVersionId, prompt: data.prompt, refinedPrompt: data.refinedPrompt, promptParts: data.promptParts, mode: data.mode, aspectRatio: data.aspectRatio, generationType: data.generationType, references: data.references, parentCoverId: data.parentCoverId, notes: data.notes, revision: x.db.revision + 1, updatedAt: now() });
      x.db.revision += 1; const r = receipt(x.db, { id: id('op'), type: 'music.cover.draft.update' }, { coverId, projectId: cover.projectId, promptSha256: crypto.createHash('sha256').update(cover.prompt).digest('hex') }, 'completed');
      const response = { cover, receipt: r, revision: x.db.revision }; saveIdempotency(x.db, key, input, response); audit('music.cover.draft_updated', { actor: user.id, coverId, projectId: cover.projectId, receiptId: r.id }); persistDb(x.db); return { response, status: 200 };
    });
    return json(res, result.status, result.response);
  }
  async function approve(req, res, user, coverId) {
    requireCoverScope(user); const input = await ctx.readJsonBody(req); const key = requireIdempotency(req);
    const result = await withWriteLock(async () => {
      const x = loadDb(); const replay = idempotent(x.db, key, input); if (replay) return { response: replay, status: 200 };
      expectedRevision(input, x.db); const cover = x.db.coverCandidates.find(item => item.id === coverId);
      if (!cover) throw error('cover_not_found', 'Cover record not found.', 404);
      requireTargetKey(input, cover); assertAudioTarget(x.db, cover.projectId, cover.target, cover.targetKey);
      if (cover.status !== 'candidate' || !cover.coverAssetId) throw error('cover_approval_requires_candidate', 'Only a candidate with an imported image can be approved.', 409);
      findAsset(x.db, cover.coverAssetId, cover.projectId, 'candidate', cover.targetKey);
      cover.status = 'approved'; cover.approvedAt = now(); cover.approvedBy = user.id; cover.updatedAt = now(); cover.revision = x.db.revision + 1;
      x.db.revision += 1; const r = receipt(x.db, { id: id('op'), type: 'music.cover.approve' }, { coverId, projectId: cover.projectId }, 'completed');
      const response = { cover, receipt: r, revision: x.db.revision }; saveIdempotency(x.db, key, input, response); audit('music.cover.approved', { actor: user.id, coverId, projectId: cover.projectId, receiptId: r.id }); persistDb(x.db); return { response, status: 200 };
    });
    return json(res, result.status, result.response);
  }
  async function apply(req, res, user, coverId) {
    requireCoverScope(user); const input = await ctx.readJsonBody(req); const key = requireIdempotency(req);
    const result = await withWriteLock(async () => {
      const x = loadDb(); const replay = idempotent(x.db, key, input); if (replay) return { response: replay, status: 200 };
      expectedRevision(input, x.db); const cover = x.db.coverCandidates.find(item => item.id === coverId);
      if (!cover) throw error('cover_not_found', 'Cover record not found.', 404);
      const project = canonicalProject(x.db, cover.projectId); requireTargetKey(input, cover); assertAudioTarget(x.db, cover.projectId, cover.target, cover.targetKey);
      const current = [...x.db.coverApplications].reverse().find(item => item.targetKey === cover.targetKey && item.active);
      if (cover.status === 'applied' && current?.coverId === cover.id) { findAsset(x.db, cover.coverAssetId, cover.projectId, 'candidate', cover.targetKey); const response = { cover, currentCover: current, revision: x.db.revision, unchanged: true }; saveIdempotency(x.db, key, input, response); persistDb(x.db); return { response, status: 200 }; }
      if (cover.status !== 'approved' || !cover.coverAssetId) throw error('cover_apply_requires_approval', 'Only an approved cover candidate can be applied to its song.', 409);
      findAsset(x.db, cover.coverAssetId, cover.projectId, 'candidate', cover.targetKey);
      if (current && input.replaceCurrentCoverId !== current.coverId) throw error('cover_replacement_confirmation_required', 'A different cover is already applied. Explicitly identify it before replacing; history will be retained.', 409, { currentCoverId: current.coverId });
      if (!current && input.replaceCurrentCoverId) throw error('cover_replacement_target_stale', 'The requested replacement target is not currently applied.', 409);
      const appliedAt = now(); if (current) { current.active = false; current.replacedAt = appliedAt; }
      cover.status = 'applied'; cover.appliedToSong = true; cover.appliedAt = appliedAt; cover.updatedAt = appliedAt; cover.revision = x.db.revision + 1;
      const application = { id: id('coverapp'), projectId: cover.projectId, songId: cover.songId, target: cover.target, targetKey: cover.targetKey, coverId: cover.id, previousCoverId: current?.coverId || null, active: true, appliedAt, appliedBy: user.id, sourceProvider: cover.sourceProvider, syncState: cover.target.providerId === 'portal-local' ? 'portal_registry_only' : 'provider_not_connected' };
      if (!project.coverArtApplications || typeof project.coverArtApplications !== 'object') project.coverArtApplications = {};
      project.coverArtApplications[cover.targetKey] = { applicationId: application.id, coverId: cover.id, coverAssetId: cover.coverAssetId, audioVersionId: cover.target.audioVersionId, appliedAt };
      x.db.coverApplications.push(application); x.db.revision += 1;
      const r = receipt(x.db, { id: id('op'), type: 'music.cover.apply' }, { coverId, projectId: cover.projectId, targetKey: cover.targetKey, previousCoverId: application.previousCoverId, appliedAt }, 'completed');
      const response = { cover, currentCover: application, receipt: r, revision: x.db.revision }; saveIdempotency(x.db, key, input, response); audit('music.cover.applied_to_song', { actor: user.id, coverId, projectId: cover.projectId, targetKey: cover.targetKey, previousCoverId: application.previousCoverId, receiptId: r.id }); persistDb(x.db); return { response, status: 200 };
    });
    return json(res, result.status, result.response);
  }
  async function handle(req, res, user, pathname, url) {
    if (!pathname.startsWith('/api/v1/music/covers')) return false;
    if (pathname === '/api/v1/music/covers/capabilities' && req.method === 'GET') {
      requireCoverScope(user);
      json(res, 200, {
        schemaVersion: Cover.SCHEMA_VERSION, portalMode: 'manual_import_and_central_registry',
        provider: { id: 'suno-visuals', connectionStatus: 'not_connected', mcpEndpoint: 'https://api.suno.com/mcp', schemaLoaded: false, generateAvailable: false, editAvailable: false, librarySyncAvailable: false, liveRequestsSent: 0, lastSyncAt: null },
        productCapabilities: { textToImage: true, referenceImagesMax: 4, modes: Cover.IMAGE_MODES, aspectRatios: Cover.ASPECT_RATIOS, promptBasedEditKeepsOriginal: true, verifiedFromOfficialDocs: true },
        credits: { visual: { balance: null, status: 'unavailable_not_connected' }, song: { balance: null, status: 'unavailable_not_connected' } },
        operations: { generation: 'unavailable', edit: 'unavailable', librarySync: 'unavailable', localPromptDrafts: 'available', privateManualImport: 'available', centralRegistry: 'available' },
      });
      return true;
    }
    if (pathname === '/api/v1/music/covers/assets' && req.method === 'POST') return storeImage(req, res, user).then(() => true);
    if (pathname === '/api/v1/music/covers/assets' && req.method === 'GET') {
      requireCoverScope(user); const x = loadDb(); const projectId = url.searchParams.get('projectId') ? safeId(url.searchParams.get('projectId'), 'projectId') : null;
      json(res, 200, { revision: x.db.revision, assets: x.db.coverAssets.filter(item => !projectId || item.projectId === projectId) }); return true;
    }
    const assetMatch = pathname.match(/^\/api\/v1\/music\/covers\/assets\/([A-Za-z0-9_-]+)\/content$/);
    if (assetMatch && req.method === 'GET') {
      requireCoverScope(user); const asset = loadDb().db.coverAssets.find(item => item.id === assetMatch[1]);
      if (!asset) throw error('cover_asset_not_found', 'Image asset was not found in the private registry.', 404);
      const extension = path.extname(asset.filename).toLowerCase(); const diskExtension = asset.mimeType === 'image/png' ? 'png' : asset.mimeType === 'image/webp' ? 'webp' : 'jpg';
      const target = path.join(COVER_DIR, `${asset.sourceSha256}.${diskExtension}`);
      if (!fs.existsSync(target)) throw error('cover_asset_content_missing', 'Private image content is unavailable.', 404);
      const stat = fs.statSync(target); res.writeHead(200, { 'content-type': asset.mimeType, 'content-length': String(stat.size), 'content-disposition': `inline; filename="cover${extension}"`, 'cache-control': 'private, no-store', 'x-content-type-options': 'nosniff', 'x-cover-sha256': asset.sourceSha256 });
      return fs.createReadStream(target).pipe(res);
    }
    if (pathname === '/api/v1/music/covers' && req.method === 'GET') {
      requireCoverScope(user); const x = loadDb(); const projectId = url.searchParams.get('projectId') ? safeId(url.searchParams.get('projectId'), 'projectId') : null;
      json(res, 200, { schemaVersion: Cover.SCHEMA_VERSION, revision: x.db.revision, covers: x.db.coverCandidates.filter(item => !projectId || item.projectId === projectId), assets: x.db.coverAssets.filter(item => !projectId || item.projectId === projectId), applications: x.db.coverApplications.filter(item => !projectId || item.projectId === projectId), audioTargets: x.db.audioAssets.filter(item => !projectId || item.projectId === projectId).map(item => ({ id: item.id, projectId: item.projectId, audioVersionId: item.audioVersionId, sourceSha256: item.sourceSha256, sizeBytes: item.sizeBytes, filename: item.filename, createdAt: item.createdAt })) }); return true;
    }
    if (pathname === '/api/v1/music/covers' && req.method === 'POST') return createRecord(req, res, user).then(() => true);
    const coverMatch = pathname.match(/^\/api\/v1\/music\/covers\/([A-Za-z0-9_-]+)$/);
    if (coverMatch && req.method === 'PATCH') return updateDraft(req, res, user, coverMatch[1]).then(() => true);
    const actionMatch = pathname.match(/^\/api\/v1\/music\/covers\/([A-Za-z0-9_-]+)\/(approve|apply)$/);
    if (actionMatch && req.method === 'POST') return (actionMatch[2] === 'approve' ? approve(req, res, user, actionMatch[1]) : apply(req, res, user, actionMatch[1])).then(() => true);
    return false;
  }
  return { handle };
}

module.exports = { createCoverArtApi };
