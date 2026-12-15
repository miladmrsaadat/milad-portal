'use strict';

const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn, spawnSync } = require('node:child_process');
const Cover = require('./cover-art');

const SERVER = path.join(__dirname, 'index.js');
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'milad-cover-art-test-'));
const SYNTHETIC_TOKEN = 'synthetic-cover-test-token-2026';
const LIMITED_TOKEN = 'limited-cover-scope-test-token-2026';
let child = null;
let port = 46100 + Math.floor(Math.random() * 400);

function validPng() {
  const result = spawnSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-f', 'lavfi', '-i', 'color=c=0x17577a:s=48x48', '-frames:v', '1', '-f', 'image2pipe', '-vcodec', 'png', 'pipe:1'], { encoding: null, timeout: 8000, maxBuffer: 1024 * 1024 });
  if (result.error || result.status !== 0 || !result.stdout?.length) throw new Error('Unable to create synthetic PNG fixture with ffmpeg.');
  return result.stdout;
}
async function request(base, route, options = {}) {
  const response = await fetch(base + route, options);
  const data = await response.json().catch(() => ({}));
  return { status: response.status, data, response };
}
function auth(token = SYNTHETIC_TOKEN) { return { authorization: `Bearer ${token}` }; }
function jsonHeaders(key, token = SYNTHETIC_TOKEN) { return { ...auth(token), 'content-type': 'application/json', 'Idempotency-Key': key }; }
async function launch({ limited = false } = {}) {
  port += 1;
  const runtime = path.join(root, `runtime-${port}`); fs.mkdirSync(runtime, { recursive: true });
  child = spawn(process.execPath, [SERVER], { env: {
    ...process.env, PORT: String(port), HOST: '127.0.0.1', MILAD_RUNTIME_DIR: runtime,
    NODE_ENV: limited ? 'test' : 'development', MILAD_V7_MODE: limited ? '' : 'synthetic',
    MILAD_SYNTHETIC_TOKEN: limited ? '' : SYNTHETIC_TOKEN,
    MILAD_AUTH_TOKEN: limited ? LIMITED_TOKEN : '', MILAD_OWNER_TOKEN: '',
    MILAD_OPENAI_RESPONSES_API_KEY: '', MILAD_AUDIO_LIVE_APPROVED: '',
  }, stdio: ['ignore', 'ignore', 'pipe'] });
  const base = `http://127.0.0.1:${port}`;
  for (let i = 0; i < 100; i++) {
    try { const health = await request(base, '/api/v1/health'); if ([200, 503].includes(health.status)) return { base, runtime }; }
    catch (_) { if (child.exitCode != null) throw new Error('Cover test server exited before readiness.'); }
    await new Promise(resolve => setTimeout(resolve, 35));
  }
  throw new Error('Cover test server did not start.');
}
async function stop() {
  if (!child || child.exitCode != null) { child = null; return; }
  await new Promise(resolve => { const timer = setTimeout(() => { child.kill('SIGKILL'); resolve(); }, 1500); child.once('exit', () => { clearTimeout(timer); resolve(); }); child.kill('SIGTERM'); });
  child = null;
}
async function currentRevision(base, token = SYNTHETIC_TOKEN) {
  const result = await request(base, '/api/v1/projects', { headers: auth(token) });
  assert.equal(result.status, 200);
  return result.data.revision;
}
function consentHeaders({ projectId, role, filename, bytes, at = new Date().toISOString() }) {
  return {
    'X-Cover-Project-ID': projectId, 'X-Cover-Asset-Kind': role,
    'X-Cover-Local-Consent': 'yes', 'X-Cover-Storage-Consent-At': at,
    'X-Cover-Storage-Consent-Project-ID': projectId,
    'X-Cover-Storage-Consent-Filename': encodeURIComponent(filename),
    'X-Cover-Storage-Consent-Size-Bytes': String(bytes.length),
    'X-Cover-Filename': encodeURIComponent(filename), 'X-Cover-Mime-Type': 'image/png',
  };
}
async function upload(base, { projectId, role, filename, bytes, revision, key, token = SYNTHETIC_TOKEN, overrides = {} }) {
  return request(base, '/api/v1/music/covers/assets', { method: 'POST', headers: {
    ...auth(token), 'content-type': 'application/octet-stream', 'Idempotency-Key': key,
    'X-Expected-Revision': String(revision), ...consentHeaders({ projectId, role, filename, bytes }), ...overrides,
  }, body: bytes });
}
async function postCover(base, body, key, token = SYNTHETIC_TOKEN) {
  return request(base, '/api/v1/music/covers', { method: 'POST', headers: jsonHeaders(key, token), body: JSON.stringify(body) });
}
async function pureContractTests(png) {
  assert.equal(Cover.validateCoverInput({ projectId: 'music_cover_fixture', songId: 'music_cover_fixture', mode: 'Max', aspectRatio: '9:16', generationType: 'new', references: [] }).mode, 'Max');
  assert.throws(() => Cover.validateCoverInput({ projectId: 'music_cover_fixture', songId: 'another_song' }), e => e.code === 'cover_song_binding_invalid');
  assert.throws(() => Cover.validateCoverInput({ projectId: 'music_cover_fixture', mode: 'Ultra' }), e => e.code === 'cover_mode_invalid');
  assert.throws(() => Cover.validateCoverInput({ projectId: 'music_cover_fixture', aspectRatio: '4:3' }), e => e.code === 'cover_aspect_ratio_invalid');
  assert.throws(() => Cover.validateCoverInput({ projectId: 'music_cover_fixture', generationType: 'edit' }), e => e.code === 'cover_parent_required');
  const fourRefs = ['subject', 'style', 'color_lighting', 'composition'].map(role => ({ assetId: 'casset_fixture', role }));
  assert.equal(Cover.validateCoverInput({ projectId: 'music_cover_fixture', references: fourRefs }).references.length, 4);
  assert.throws(() => Cover.validateCoverInput({ projectId: 'music_cover_fixture', references: [...fourRefs, fourRefs[0]] }), e => e.code === 'cover_reference_limit');
  const validPath = path.join(root, 'decoder-valid.png'); fs.writeFileSync(validPath, png);
  assert.deepEqual(await Cover.decodeImageFile(validPath), { width: 48, height: 48 });
  const truncated = path.join(root, 'decoder-truncated.png'); fs.writeFileSync(truncated, Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]), Buffer.from('truncated image payload')]));
  await assert.rejects(() => Cover.decodeImageFile(truncated), e => ['cover_image_decode_failed', 'cover_image_dimensions_unsupported'].includes(e.code));
  return { modes: Cover.IMAGE_MODES, ratios: Cover.ASPECT_RATIOS, referenceLimit: 4, decoder: 'valid PNG decoded; truncated PNG rejected' };
}
async function gatewayTests(png) {
  const { base, runtime } = await launch();
  let result = await request(base, '/api/v1/music/covers/capabilities');
  assert.equal(result.status, 401, 'Cover Art endpoints require authentication.');
  result = await request(base, '/api/v1/music/covers/capabilities', { headers: auth() });
  assert.equal(result.status, 200);
  assert.equal(result.data.provider.generateAvailable, false);
  assert.equal(result.data.provider.editAvailable, false);
  assert.equal(result.data.provider.librarySyncAvailable, false);
  assert.equal(result.data.provider.liveRequestsSent, 0);
  assert.equal(result.data.credits.visual.balance, null);
  const openapi = (await request(base, '/api/v1/openapi.json')).data;
  assert.ok(openapi.paths['/api/v1/music/covers']);
  assert.ok(openapi.paths['/api/v1/music/covers/assets']);

  result = await request(base, '/api/v1/projects', { method: 'POST', headers: jsonHeaders('cover-project-create-001'), body: JSON.stringify({ id: 'music_cover_fixture', title: 'Synthetic Cover Fixture', kind: 'music', specialtyId: 'music', status: 'idea', expectedRevision: 0 }) });
  assert.equal(result.status, 201, `Synthetic project create failed: ${JSON.stringify(result.data)}`);
  let revision = result.data.revision;
  const draftInput = { projectId: 'music_cover_fixture', songId: 'music_cover_fixture', title: 'Synthetic Cover Fixture', prompt: 'Navy editorial cover with open negative space', refinedPrompt: 'Refined navy editorial cover', promptParts: { mainSubject: 'abstract music motif', palette: 'navy and cyan' }, mode: 'Standard', aspectRatio: '1:1', generationType: 'new', references: [], expectedRevision: revision };
  result = await postCover(base, draftInput, 'cover-draft-create-001');
  assert.equal(result.status, 201, `Draft create failed: ${JSON.stringify(result.data)}`);
  const draft = result.data.cover; revision = result.data.revision;
  assert.equal(draft.status, 'draft'); assert.equal(draft.providerRequestSent, false); assert.equal(draft.generationReceipt, null);
  const draftReplay = await postCover(base, draftInput, 'cover-draft-create-001');
  assert.equal(draftReplay.status, 200); assert.equal(draftReplay.data.cover.id, draft.id); assert.equal(draftReplay.data.replayed, true);
  const conflict = await postCover(base, { ...draftInput, prompt: 'different' }, 'cover-draft-create-001');
  assert.equal(conflict.status, 409); assert.equal(conflict.data.error, 'idempotency_conflict');
  const stale = await postCover(base, { ...draftInput, expectedRevision: 0 }, 'cover-draft-stale-001');
  assert.equal(stale.status, 409); assert.equal(stale.data.error, 'stale_revision');
  const editWithoutParent = await postCover(base, { ...draftInput, generationType: 'edit' }, 'cover-edit-parent-missing-001');
  assert.equal(editWithoutParent.status, 422); assert.equal(editWithoutParent.data.error, 'cover_parent_required');
  const badMode = await postCover(base, { ...draftInput, mode: 'Ultra' }, 'cover-mode-invalid-001');
  assert.equal(badMode.status, 422); assert.equal(badMode.data.error, 'cover_mode_invalid');

  const wrongBinding = await upload(base, { projectId: 'music_other_fixture', role: 'candidate', filename: 'candidate.png', bytes: png, revision, key: 'cover-project-binding-001' });
  assert.equal(wrongBinding.status, 422); assert.equal(wrongBinding.data.error, 'cover_project_not_found');
  const badConsent = await upload(base, { projectId: 'music_cover_fixture', role: 'candidate', filename: 'candidate.png', bytes: png, revision, key: 'cover-consent-mismatch-001', overrides: { 'X-Cover-Storage-Consent-Filename': encodeURIComponent('different.png') } });
  assert.equal(badConsent.status, 403); assert.equal(badConsent.data.error, 'cover_storage_consent_required');
  const staleConsent = await upload(base, { projectId: 'music_cover_fixture', role: 'candidate', filename: 'candidate.png', bytes: png, revision, key: 'cover-consent-expired-001', overrides: { 'X-Cover-Storage-Consent-At': new Date(Date.now() - 10 * 60 * 1000).toISOString() } });
  assert.equal(staleConsent.status, 403); assert.equal(staleConsent.data.error, 'cover_storage_consent_required');
  const wrongMime = await upload(base, { projectId: 'music_cover_fixture', role: 'candidate', filename: 'wrong.jpg', bytes: png, revision, key: 'cover-image-mime-mismatch-001', overrides: { 'X-Cover-Storage-Consent-Filename': encodeURIComponent('wrong.jpg'), 'X-Cover-Filename': encodeURIComponent('wrong.jpg'), 'X-Cover-Mime-Type': 'image/jpeg' } });
  assert.equal(wrongMime.status, 422); assert.equal(wrongMime.data.error, 'cover_image_format_unsupported');
  const wrongExtension = await upload(base, { projectId: 'music_cover_fixture', role: 'candidate', filename: 'wrong.jpg', bytes: png, revision, key: 'cover-image-extension-mismatch-001', overrides: { 'X-Cover-Storage-Consent-Filename': encodeURIComponent('wrong.jpg'), 'X-Cover-Filename': encodeURIComponent('wrong.jpg') } });
  assert.equal(wrongExtension.status, 422); assert.equal(wrongExtension.data.error, 'cover_image_extension_mismatch');
  const truncated = Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]), Buffer.from('broken payload')]);
  const badImage = await upload(base, { projectId: 'music_cover_fixture', role: 'candidate', filename: 'truncated.png', bytes: truncated, revision, key: 'cover-image-truncated-001' });
  assert.equal(badImage.status, 422); assert.ok(['cover_image_decode_failed', 'cover_image_dimensions_unsupported'].includes(badImage.data.error));

  const reference = await upload(base, { projectId: 'music_cover_fixture', role: 'reference', filename: 'reference.png', bytes: png, revision, key: 'cover-reference-upload-001' });
  assert.equal(reference.status, 201, `Reference upload failed: ${JSON.stringify(reference.data)}`);
  const refAsset = reference.data.asset; revision = reference.data.revision;
  assert.equal(refAsset.immutable, true); assert.equal(refAsset.width, 48); assert.equal(refAsset.height, 48);
  const diskAsset = path.join(runtime, 'cover-assets', `${refAsset.sourceSha256}.png`);
  assert.equal(fs.statSync(diskAsset).mode & 0o777, 0o600);
  const candidateUpload = await upload(base, { projectId: 'music_cover_fixture', role: 'candidate', filename: 'candidate.png', bytes: png, revision, key: 'cover-candidate-upload-001' });
  assert.equal(candidateUpload.status, 201, `Candidate image upload failed: ${JSON.stringify(candidateUpload.data)}`);
  const candidateAsset = candidateUpload.data.asset; revision = candidateUpload.data.revision;
  const download = await fetch(`${base}${refAsset.contentPath}`, { headers: auth() });
  const returnedBytes = Buffer.from(await download.arrayBuffer());
  assert.equal(download.status, 200); assert.equal(crypto.createHash('sha256').update(returnedBytes).digest('hex'), refAsset.sourceSha256);
  const deniedContent = await fetch(`${base}${refAsset.contentPath}`); assert.equal(deniedContent.status, 401);

  const refs = ['subject', 'style', 'color_lighting', 'composition'].map(role => ({ assetId: refAsset.id, role }));
  const candidateInput = { ...draftInput, generationType: 'edit', parentCoverId: draft.id, mode: 'Max', aspectRatio: '9:16', references: refs, coverAssetId: candidateAsset.id, expectedRevision: revision, importedFrom: 'suno-visuals' };
  const candidateResult = await postCover(base, candidateInput, 'cover-candidate-create-001');
  assert.equal(candidateResult.status, 201, `Candidate create failed: ${JSON.stringify(candidateResult.data)}`);
  const candidate = candidateResult.data.cover; revision = candidateResult.data.revision;
  assert.equal(candidate.status, 'candidate'); assert.equal(candidate.references.length, 4); assert.equal(candidate.parentCoverId, draft.id);
  assert.equal(candidate.sourceProvider, 'manual-import'); assert.equal(candidate.sourceClaimVerification, 'user_asserted_not_verified'); assert.equal(candidate.providerRequestSent, false);
  const approveDraft = await request(base, `/api/v1/music/covers/${draft.id}/approve`, { method: 'POST', headers: jsonHeaders('cover-approve-draft-001'), body: JSON.stringify({ expectedRevision: revision }) });
  assert.equal(approveDraft.status, 409); assert.equal(approveDraft.data.error, 'cover_approval_requires_candidate');
  const applyBeforeApproval = await request(base, `/api/v1/music/covers/${candidate.id}/apply`, { method: 'POST', headers: jsonHeaders('cover-apply-unapproved-001'), body: JSON.stringify({ expectedRevision: revision }) });
  assert.equal(applyBeforeApproval.status, 409); assert.equal(applyBeforeApproval.data.error, 'cover_apply_requires_approval');
  const approve = await request(base, `/api/v1/music/covers/${candidate.id}/approve`, { method: 'POST', headers: jsonHeaders('cover-approve-candidate-001'), body: JSON.stringify({ expectedRevision: revision }) });
  assert.equal(approve.status, 200, `Candidate approval failed: ${JSON.stringify(approve.data)}`); revision = approve.data.revision;
  assert.equal(approve.data.cover.status, 'approved');
  const apply = await request(base, `/api/v1/music/covers/${candidate.id}/apply`, { method: 'POST', headers: jsonHeaders('cover-apply-candidate-001'), body: JSON.stringify({ expectedRevision: revision }) });
  assert.equal(apply.status, 200, `Approved cover apply failed: ${JSON.stringify(apply.data)}`); revision = apply.data.revision;
  assert.equal(apply.data.cover.status, 'applied'); assert.equal(apply.data.currentCover.active, true);
  const applyReplay = await request(base, `/api/v1/music/covers/${candidate.id}/apply`, { method: 'POST', headers: jsonHeaders('cover-apply-candidate-001'), body: JSON.stringify({ expectedRevision: approve.data.revision }) });
  assert.equal(applyReplay.status, 200); assert.equal(applyReplay.data.cover.id, candidate.id); assert.equal(applyReplay.data.replayed, true);

  const secondCandidateInput = { ...draftInput, prompt: 'Second synthetic composition', expectedRevision: revision, coverAssetId: candidateAsset.id };
  const secondCandidateResult = await postCover(base, secondCandidateInput, 'cover-candidate-create-002');
  assert.equal(secondCandidateResult.status, 201); const secondCandidate = secondCandidateResult.data.cover; revision = secondCandidateResult.data.revision;
  const secondApproved = await request(base, `/api/v1/music/covers/${secondCandidate.id}/approve`, { method: 'POST', headers: jsonHeaders('cover-approve-candidate-002'), body: JSON.stringify({ expectedRevision: revision }) });
  assert.equal(secondApproved.status, 200); revision = secondApproved.data.revision;
  const replacementBlocked = await request(base, `/api/v1/music/covers/${secondCandidate.id}/apply`, { method: 'POST', headers: jsonHeaders('cover-apply-replace-required-001'), body: JSON.stringify({ expectedRevision: revision }) });
  assert.equal(replacementBlocked.status, 409); assert.equal(replacementBlocked.data.error, 'cover_replacement_confirmation_required');
  const replacement = await request(base, `/api/v1/music/covers/${secondCandidate.id}/apply`, { method: 'POST', headers: jsonHeaders('cover-apply-replace-001'), body: JSON.stringify({ expectedRevision: revision, replaceCurrentCoverId: candidate.id }) });
  assert.equal(replacement.status, 200, `Replacement failed: ${JSON.stringify(replacement.data)}`);
  const registry = await request(base, '/api/v1/music/covers?projectId=music_cover_fixture', { headers: auth() });
  assert.equal(registry.status, 200); assert.equal(registry.data.covers.length, 3); assert.equal(registry.data.applications.length, 2);
  assert.equal(registry.data.applications[0].active, false); assert.equal(registry.data.applications[1].active, true);
  assert.equal(registry.data.covers.find(item => item.id === candidate.id).status, 'applied', 'first application remains in history');
  const projects = await request(base, '/api/v1/projects', { headers: auth() });
  const canonicalSong = projects.data.projects.find(project => project.id === 'music_cover_fixture');
  assert.equal(canonicalSong.coverArtCoverId, secondCandidate.id, 'Apply creates an additive canonical-song pointer.');
  const capsAgain = await request(base, '/api/v1/music/covers/capabilities', { headers: auth() });
  assert.equal(capsAgain.data.provider.liveRequestsSent, 0); assert.equal(capsAgain.data.provider.connectionStatus, 'not_connected');
  assert.ok(registry.data.covers.every(item => item.providerRequestSent === false));
  assert.equal(fs.existsSync(diskAsset), true, 'original private image file remains present after apply and replacement');
  await stop();
  return { status: 'PASS', candidateStates: registry.data.covers.map(item => item.status), references: 4, applications: registry.data.applications.length, privateAssetMode: '0600', providerCalls: capsAgain.data.provider.liveRequestsSent, revision: projects.data.revision };
}
async function scopeTests() {
  const { base } = await launch({ limited: true });
  const result = await request(base, '/api/v1/music/covers/capabilities', { headers: auth(LIMITED_TOKEN) });
  assert.equal(result.status, 403); assert.equal(result.data.error, 'forbidden', 'service token without music:covers must be denied');
  await stop();
  return { limitedServiceScope: '403 forbidden' };
}
async function main() {
  try {
    const png = validPng();
    const pure = await pureContractTests(png);
    const gateway = await gatewayTests(png);
    const scopes = await scopeTests();
    process.stdout.write(JSON.stringify({ suite: 'cover-art-lab', status: 'PASS', pure, gateway, scopes }, null, 2) + '\n');
  } catch (error) {
    process.stderr.write(`${error.stack || error}\n`);
    process.exitCode = 1;
  } finally { await stop(); fs.rmSync(root, { recursive: true, force: true }); }
}
main();
