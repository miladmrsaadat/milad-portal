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

function validPng(color = '0x17577a') {
  const result = spawnSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-f', 'lavfi', '-i', `color=c=${color}:s=48x48`, '-frames:v', '1', '-f', 'image2pipe', '-vcodec', 'png', 'pipe:1'], { encoding: null, timeout: 8000, maxBuffer: 1024 * 1024 });
  if (result.error || result.status !== 0 || !result.stdout?.length) throw new Error('Unable to create synthetic PNG fixture with ffmpeg.');
  return result.stdout;
}
function syntheticWav(seconds = 1, frequency = 440) {
  const sampleRate = 16000; const samples = sampleRate * seconds; const pcm = Buffer.alloc(samples * 2);
  for (let i = 0; i < samples; i++) pcm.writeInt16LE(Math.round(Math.sin(2 * Math.PI * frequency * i / sampleRate) * 4000), i * 2);
  const header = Buffer.alloc(44); header.write('RIFF', 0); header.writeUInt32LE(36 + pcm.length, 4); header.write('WAVE', 8);
  header.write('fmt ', 12); header.writeUInt32LE(16, 16); header.writeUInt16LE(1, 20); header.writeUInt16LE(1, 22);
  header.writeUInt32LE(sampleRate, 24); header.writeUInt32LE(sampleRate * 2, 28); header.writeUInt16LE(2, 32); header.writeUInt16LE(16, 34); header.write('data', 36); header.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([header, pcm]);
}
async function request(base, route, options = {}) {
  const response = await fetch(base + route, options); const data = await response.json().catch(() => ({}));
  return { status: response.status, data, response };
}
function auth(token = SYNTHETIC_TOKEN) { return { authorization: `Bearer ${token}` }; }
function jsonHeaders(key, token = SYNTHETIC_TOKEN) { return { ...auth(token), 'content-type': 'application/json', 'Idempotency-Key': key }; }
async function launch({ limited = false } = {}) {
  port += 1; const runtime = path.join(root, `runtime-${port}`); fs.mkdirSync(runtime, { recursive: true });
  child = spawn(process.execPath, [SERVER], { env: { ...process.env, PORT: String(port), HOST: '127.0.0.1', MILAD_RUNTIME_DIR: runtime, NODE_ENV: limited ? 'test' : 'development', MILAD_V7_MODE: limited ? '' : 'synthetic', MILAD_SYNTHETIC_TOKEN: limited ? '' : SYNTHETIC_TOKEN, MILAD_AUTH_TOKEN: limited ? LIMITED_TOKEN : '', MILAD_OWNER_TOKEN: '', MILAD_OPENAI_RESPONSES_API_KEY: '', MILAD_AUDIO_LIVE_APPROVED: '' }, stdio: ['ignore', 'ignore', 'pipe'] });
  const base = `http://127.0.0.1:${port}`;
  for (let i = 0; i < 100; i++) { try { const health = await request(base, '/api/v1/health'); if ([200, 503].includes(health.status)) return { base, runtime }; } catch (_) { if (child.exitCode != null) throw new Error('Cover test server exited before readiness.'); } await new Promise(resolve => setTimeout(resolve, 35)); }
  throw new Error('Cover test server did not start.');
}
async function stop() {
  if (!child || child.exitCode != null) { child = null; return; }
  await new Promise(resolve => { const timer = setTimeout(() => { child.kill('SIGKILL'); resolve(); }, 1500); child.once('exit', () => { clearTimeout(timer); resolve(); }); child.kill('SIGTERM'); }); child = null;
}
async function currentRevision(base, token = SYNTHETIC_TOKEN) {
  const result = await request(base, '/api/v1/projects', { headers: auth(token) }); assert.equal(result.status, 200); return result.data.revision;
}
function coverTarget(projectId, canonicalSongId, audio) {
  return { canonicalSongId, audioVersionId: audio.audioVersionId, audioAssetId: audio.id, audioSha256: audio.sourceSha256, providerId: 'suno', providerAccountId: 'account_synthetic_A', providerSongId: `provider_${canonicalSongId}` };
}
function targetKey(projectId, target) { return Cover.targetKey({ ...target, projectId }); }
function coverConsent({ projectId, target, targetKey: key, role, filename, bytes, at = new Date().toISOString() }) {
  return { 'X-Cover-Project-ID': projectId, 'X-Cover-Asset-Kind': role, 'X-Cover-Local-Consent': 'yes', 'X-Cover-Storage-Consent-At': at, 'X-Cover-Storage-Consent-Project-ID': projectId, 'X-Cover-Storage-Consent-Target-Key': key, 'X-Cover-Target': JSON.stringify(target), 'X-Cover-Storage-Consent-Filename': encodeURIComponent(filename), 'X-Cover-Storage-Consent-Size-Bytes': String(bytes.length), 'X-Cover-Storage-Consent-Sha256': crypto.createHash('sha256').update(bytes).digest('hex'), 'X-Cover-Filename': encodeURIComponent(filename), 'X-Cover-Mime-Type': 'image/png' };
}
async function uploadCover(base, { projectId, target, role = 'candidate', filename, bytes, revision, key, overrides = {} }) {
  const bindingKey = targetKey(projectId, target);
  return request(base, '/api/v1/music/covers/assets', { method: 'POST', headers: { ...auth(), 'content-type': 'application/octet-stream', 'Idempotency-Key': key, 'X-Expected-Revision': String(revision), ...coverConsent({ projectId, target, targetKey: bindingKey, role, filename, bytes }), ...overrides }, body: bytes });
}
async function uploadAudio(base, projectId, audioVersionId, bytes, revision, key) {
  const filename = `${audioVersionId}.wav`;
  return request(base, '/api/v1/music/audio/assets', { method: 'POST', headers: { ...auth(), 'content-type': 'application/octet-stream', 'Idempotency-Key': key, 'X-Project-ID': projectId, 'X-Audio-Version-ID': audioVersionId, 'X-Expected-Revision': String(revision), 'X-Audio-Local-Consent': 'yes', 'X-Audio-Storage-Consent-At': new Date().toISOString(), 'X-Audio-Storage-Consent-Project-ID': projectId, 'X-Audio-Storage-Consent-Version-ID': audioVersionId, 'X-Audio-Storage-Consent-Filename': encodeURIComponent(filename), 'X-Audio-Storage-Consent-Size-Bytes': String(bytes.length), 'X-Audio-Filename': encodeURIComponent(filename), 'X-Audio-Mime-Type': 'audio/wav' }, body: bytes });
}
async function postCover(base, body, key) { return request(base, '/api/v1/music/covers', { method: 'POST', headers: jsonHeaders(key), body: JSON.stringify(body) }); }
async function pureContractTests(png) {
  const audio = { audioVersionId: 'version_one', id: 'asset_one', sourceSha256: 'a'.repeat(64) };
  const target = coverTarget('music_cover_fixture', 'song_one', audio);
  const input = { projectId: 'music_cover_fixture', target, mode: 'Max', aspectRatio: '9:16', generationType: 'new', references: [] };
  assert.equal(Cover.validateCoverInput(input).target.canonicalSongId, 'song_one');
  assert.notEqual(Cover.validateCoverInput(input).songId, input.projectId, 'song identity must not alias its parent project');
  assert.throws(() => Cover.validateCoverInput({ ...input, target: { ...target, canonicalSongId: input.projectId } }), e => e.code === 'cover_target_song_invalid');
  assert.throws(() => Cover.validateCoverInput({ ...input, target: { ...target, audioSha256: 'bad' } }), e => e.code === 'cover_target_audio_binding_invalid');
  assert.throws(() => Cover.validateCoverInput({ ...input, target: { ...target, providerAccountId: null } }), e => e.code === 'cover_target_provider_binding_invalid');
  assert.throws(() => Cover.validateCoverInput({ ...input, audioVersionId: 'another_version' }), e => e.code === 'cover_target_audio_mismatch');
  assert.throws(() => Cover.validateCoverInput({ ...input, mode: 'Ultra' }), e => e.code === 'cover_mode_invalid');
  assert.throws(() => Cover.validateCoverInput({ ...input, aspectRatio: '4:3' }), e => e.code === 'cover_aspect_ratio_invalid');
  assert.throws(() => Cover.validateCoverInput({ ...input, generationType: 'edit' }), e => e.code === 'cover_parent_required');
  const fourRefs = ['subject', 'style', 'color_lighting', 'composition'].map(role => ({ assetId: 'casset_fixture', role }));
  assert.equal(Cover.validateCoverInput({ ...input, references: fourRefs }).references.length, 4);
  assert.throws(() => Cover.validateCoverInput({ ...input, references: [...fourRefs, fourRefs[0]] }), e => e.code === 'cover_reference_limit');
  const local = Cover.validateTarget({ ...target, providerId: 'portal-local', providerAccountId: null, providerSongId: null }, 'music_cover_fixture');
  assert.equal(local.providerId, 'portal-local');
  assert.throws(() => Cover.validateTarget({ ...target, providerId: 'portal-local' }, 'music_cover_fixture'), e => e.code === 'cover_target_provider_binding_invalid');
  const validPath = path.join(root, 'decoder-valid.png'); fs.writeFileSync(validPath, png);
  assert.deepEqual(await Cover.decodeImageFile(validPath), { width: 48, height: 48 });
  const truncated = path.join(root, 'decoder-truncated.png'); fs.writeFileSync(truncated, Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), Buffer.from('truncated image payload')]));
  await assert.rejects(() => Cover.decodeImageFile(truncated), e => ['cover_image_decode_failed', 'cover_image_dimensions_unsupported'].includes(e.code));
  return { schema: Cover.SCHEMA_VERSION, targetContract: 'independent song/provider-account/provider-song/audio-version/asset/hash', decoder: 'valid PNG decoded; truncated PNG rejected' };
}
async function gatewayTests(png) {
  const { base, runtime } = await launch();
  let result = await request(base, '/api/v1/music/covers/capabilities'); assert.equal(result.status, 401);
  result = await request(base, '/api/v1/music/covers/capabilities', { headers: auth() }); assert.equal(result.status, 200);
  assert.equal(result.data.provider.generateAvailable, false); assert.equal(result.data.provider.editAvailable, false); assert.equal(result.data.provider.librarySyncAvailable, false); assert.equal(result.data.provider.liveRequestsSent, 0); assert.equal(result.data.credits.visual.balance, null);
  const openapi = (await request(base, '/api/v1/openapi.json')).data;
  assert.ok(openapi.paths['/api/v1/music/covers']); assert.ok(openapi.paths['/api/v1/music/covers/assets']); assert.ok(openapi.components.schemas.CoverTarget);
  const uploadHeaders = openapi.paths['/api/v1/music/covers/assets'].post.parameters.map(item => item.name);
  for (const header of ['X-Cover-Storage-Consent-Target-Key', 'X-Cover-Target', 'X-Cover-Storage-Consent-Sha256']) assert.ok(uploadHeaders.includes(header), `OpenAPI upload must document ${header}`);
  const project = await request(base, '/api/v1/projects', { method: 'POST', headers: jsonHeaders('cover-project-create-001'), body: JSON.stringify({ id: 'music_cover_fixture', title: 'Synthetic Cover Fixture', kind: 'music', specialtyId: 'music', status: 'idea', expectedRevision: 0 }) });
  assert.equal(project.status, 201, `Synthetic project create failed: ${JSON.stringify(project.data)}`); let revision = project.data.revision;
  const audio1 = await uploadAudio(base, 'music_cover_fixture', 'audio_version_one', syntheticWav(1, 440), revision, 'cover-audio-upload-001');
  assert.equal(audio1.status, 201, `Audio v1 upload failed: ${JSON.stringify(audio1.data)}`); revision = audio1.data.revision;
  const audio2 = await uploadAudio(base, 'music_cover_fixture', 'audio_version_two', syntheticWav(2, 550), revision, 'cover-audio-upload-002');
  assert.equal(audio2.status, 201, `Audio v2 upload failed: ${JSON.stringify(audio2.data)}`); revision = audio2.data.revision;
  const audio3 = await uploadAudio(base, 'music_cover_fixture', 'audio_version_three', syntheticWav(3, 660), revision, 'cover-audio-upload-003');
  assert.equal(audio3.status, 201, `Audio v3 upload failed: ${JSON.stringify(audio3.data)}`); revision = audio3.data.revision;
  const audioOne = audio1.data.asset; const audioTwo = audio2.data.asset; const audioThree = audio3.data.asset;
  const targetOne = coverTarget('music_cover_fixture', 'song_one', audioOne);
  const targetTwo = { ...coverTarget('music_cover_fixture', 'song_two', audioTwo), providerSongId: 'provider_song_two' };
  const targetAccountVariant = { ...targetOne, providerAccountId: 'account_synthetic_B' };
  const targetOneKey = targetKey('music_cover_fixture', targetOne); const targetTwoKey = targetKey('music_cover_fixture', targetTwo);
  assert.notEqual(targetOneKey, targetTwoKey); assert.notEqual(targetOneKey, targetKey('music_cover_fixture', targetAccountVariant));

  const otherProject = await request(base, '/api/v1/projects', { method: 'POST', headers: jsonHeaders('cover-project-create-other-001'), body: JSON.stringify({ id: 'music_other_fixture', title: 'Second Synthetic Project', kind: 'music', specialtyId: 'music', status: 'idea', expectedRevision: revision }) });
  assert.equal(otherProject.status, 201); revision = otherProject.data.revision;
  const badProjectTarget = await postCover(base, { projectId: 'music_other_fixture', target: targetOne, prompt: 'wrong project', expectedRevision: revision }, 'cover-wrong-project-001');
  assert.equal(badProjectTarget.status, 422); assert.equal(badProjectTarget.data.error, 'cover_target_audio_mismatch');
  const badVersionTarget = await postCover(base, { projectId: 'music_cover_fixture', target: { ...targetOne, audioVersionId: audioTwo.audioVersionId }, prompt: 'wrong target version', expectedRevision: revision }, 'cover-wrong-version-001');
  assert.equal(badVersionTarget.status, 422); assert.equal(badVersionTarget.data.error, 'cover_target_audio_mismatch');
  const badAudioTarget = await postCover(base, { projectId: 'music_cover_fixture', target: { ...targetOne, audioAssetId: audioTwo.id, audioSha256: audioTwo.sourceSha256 }, prompt: 'mismatched audio asset', expectedRevision: revision }, 'cover-mismatch-audio-001');
  assert.equal(badAudioTarget.status, 422); assert.equal(badAudioTarget.data.error, 'cover_target_audio_mismatch');

  const draftInput = { projectId: 'music_cover_fixture', target: targetOne, title: 'Synthetic Song One', prompt: 'Navy editorial cover with open negative space', refinedPrompt: 'Refined navy editorial cover', promptParts: { mainSubject: 'abstract music motif', palette: 'navy and cyan' }, mode: 'Standard', aspectRatio: '1:1', generationType: 'new', references: [], expectedRevision: revision };
  result = await postCover(base, draftInput, 'cover-draft-create-001'); assert.equal(result.status, 201, `Draft create failed: ${JSON.stringify(result.data)}`);
  const draft = result.data.cover; revision = result.data.revision; assert.equal(draft.status, 'draft'); assert.equal(draft.target.canonicalSongId, 'song_one'); assert.equal(draft.providerRequestSent, false);
  const draftReplay = await postCover(base, draftInput, 'cover-draft-create-001'); assert.equal(draftReplay.status, 200); assert.equal(draftReplay.data.cover.id, draft.id); assert.equal(draftReplay.data.replayed, true);
  const conflictingReplay = await postCover(base, { ...draftInput, target: targetAccountVariant }, 'cover-draft-create-001'); assert.equal(conflictingReplay.status, 409); assert.equal(conflictingReplay.data.error, 'idempotency_conflict');
  const stale = await postCover(base, { ...draftInput, expectedRevision: 0 }, 'cover-draft-stale-001'); assert.equal(stale.status, 409); assert.equal(stale.data.error, 'stale_revision');

  const consentMismatch = await uploadCover(base, { projectId: 'music_cover_fixture', target: targetOne, filename: 'candidate.png', bytes: png, revision, key: 'cover-consent-mismatch-001', overrides: { 'X-Cover-Storage-Consent-Target-Key': targetTwoKey } });
  assert.equal(consentMismatch.status, 422); assert.equal(consentMismatch.data.error, 'cover_target_binding_invalid');
  const changedBytesConsent = await uploadCover(base, { projectId: 'music_cover_fixture', target: targetOne, filename: 'candidate.png', bytes: png, revision, key: 'cover-consent-hash-mismatch-001', overrides: { 'X-Cover-Storage-Consent-Sha256': 'a'.repeat(64) } });
  assert.equal(changedBytesConsent.status, 403); assert.equal(changedBytesConsent.data.error, 'cover_storage_consent_mismatch');
  const expiredConsent = await uploadCover(base, { projectId: 'music_cover_fixture', target: targetOne, filename: 'candidate.png', bytes: png, revision, key: 'cover-consent-expired-001', overrides: { 'X-Cover-Storage-Consent-At': new Date(Date.now() - 10 * 60 * 1000).toISOString() } });
  assert.equal(expiredConsent.status, 403); assert.equal(expiredConsent.data.error, 'cover_storage_consent_required');
  const wrongMime = await uploadCover(base, { projectId: 'music_cover_fixture', target: targetOne, filename: 'wrong.jpg', bytes: png, revision, key: 'cover-image-mime-mismatch-001', overrides: { 'X-Cover-Storage-Consent-Filename': encodeURIComponent('wrong.jpg'), 'X-Cover-Filename': encodeURIComponent('wrong.jpg'), 'X-Cover-Mime-Type': 'image/jpeg' } });
  assert.equal(wrongMime.status, 422); assert.equal(wrongMime.data.error, 'cover_image_format_unsupported');
  const wrongExtension = await uploadCover(base, { projectId: 'music_cover_fixture', target: targetOne, filename: 'wrong.jpg', bytes: png, revision, key: 'cover-image-extension-mismatch-001', overrides: { 'X-Cover-Storage-Consent-Filename': encodeURIComponent('wrong.jpg'), 'X-Cover-Filename': encodeURIComponent('wrong.jpg') } });
  assert.equal(wrongExtension.status, 422); assert.equal(wrongExtension.data.error, 'cover_image_extension_mismatch');
  const truncated = Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]), Buffer.from('broken payload')]);
  const badImage = await uploadCover(base, { projectId: 'music_cover_fixture', target: targetOne, filename: 'truncated.png', bytes: truncated, revision, key: 'cover-image-truncated-001' });
  assert.equal(badImage.status, 422); assert.ok(['cover_image_decode_failed', 'cover_image_dimensions_unsupported'].includes(badImage.data.error));

  const referenceBytes = validPng('0x306040');
  const reference = await uploadCover(base, { projectId: 'music_cover_fixture', target: targetOne, role: 'reference', filename: 'reference.png', bytes: referenceBytes, revision, key: 'cover-reference-upload-001' });
  assert.equal(reference.status, 201, `Reference upload failed: ${JSON.stringify(reference.data)}`); const refAsset = reference.data.asset; revision = reference.data.revision;
  assert.equal(refAsset.immutable, true); assert.equal(refAsset.targetKey, targetOneKey); assert.equal(refAsset.width, 48); assert.equal(refAsset.height, 48);
  const candidateUpload = await uploadCover(base, { projectId: 'music_cover_fixture', target: targetOne, filename: 'candidate-one.png', bytes: png, revision, key: 'cover-candidate-upload-001' });
  assert.equal(candidateUpload.status, 201, `Candidate image upload failed: ${JSON.stringify(candidateUpload.data)}`); const candidateAsset = candidateUpload.data.asset; revision = candidateUpload.data.revision;
  const diskAsset = path.join(runtime, 'cover-assets', `${candidateAsset.sourceSha256}.png`); assert.equal(fs.statSync(diskAsset).mode & 0o777, 0o600);
  const downloaded = await fetch(`${base}${candidateAsset.contentPath}`, { headers: auth() }); const downloadBytes = Buffer.from(await downloaded.arrayBuffer());
  assert.equal(downloaded.status, 200); assert.equal(crypto.createHash('sha256').update(downloadBytes).digest('hex'), candidateAsset.sourceSha256);
  const deniedContent = await fetch(`${base}${candidateAsset.contentPath}`); assert.equal(deniedContent.status, 401);

  const refs = ['subject', 'style', 'color_lighting', 'composition'].map(role => ({ assetId: refAsset.id, role }));
  const candidateInput = { ...draftInput, generationType: 'edit', parentCoverId: draft.id, references: refs, coverAssetId: candidateAsset.id, expectedRevision: revision, importedFrom: 'suno-visuals' };
  const candidateResult = await postCover(base, candidateInput, 'cover-candidate-create-001'); assert.equal(candidateResult.status, 201, `Candidate create failed: ${JSON.stringify(candidateResult.data)}`);
  const candidate = candidateResult.data.cover; revision = candidateResult.data.revision;
  assert.equal(candidate.status, 'candidate'); assert.equal(candidate.references.length, 4); assert.equal(candidate.parentCoverId, draft.id); assert.equal(candidate.targetKey, targetOneKey);
  assert.equal(candidate.sourceProvider, 'manual-import'); assert.equal(candidate.sourceClaimVerification, 'user_asserted_not_verified'); assert.equal(candidate.providerRequestSent, false);
  const wrongTargetApprove = await request(base, `/api/v1/music/covers/${candidate.id}/approve`, { method: 'POST', headers: jsonHeaders('cover-approve-wrong-target-001'), body: JSON.stringify({ expectedRevision: revision, targetKey: targetTwoKey }) });
  assert.equal(wrongTargetApprove.status, 409); assert.equal(wrongTargetApprove.data.error, 'cover_target_mismatch');
  const approveDraft = await request(base, `/api/v1/music/covers/${draft.id}/approve`, { method: 'POST', headers: jsonHeaders('cover-approve-draft-001'), body: JSON.stringify({ expectedRevision: revision, targetKey: targetOneKey }) });
  assert.equal(approveDraft.status, 409); assert.equal(approveDraft.data.error, 'cover_approval_requires_candidate');
  const applyBeforeApproval = await request(base, `/api/v1/music/covers/${candidate.id}/apply`, { method: 'POST', headers: jsonHeaders('cover-apply-unapproved-001'), body: JSON.stringify({ expectedRevision: revision, targetKey: targetOneKey }) });
  assert.equal(applyBeforeApproval.status, 409); assert.equal(applyBeforeApproval.data.error, 'cover_apply_requires_approval');
  const approveBody = { expectedRevision: revision, targetKey: targetOneKey };
  const approve = await request(base, `/api/v1/music/covers/${candidate.id}/approve`, { method: 'POST', headers: jsonHeaders('cover-approve-candidate-001'), body: JSON.stringify(approveBody) });
  assert.equal(approve.status, 200, `Candidate approval failed: ${JSON.stringify(approve.data)}`); revision = approve.data.revision; assert.equal(approve.data.cover.status, 'approved');
  const approveReplay = await request(base, `/api/v1/music/covers/${candidate.id}/approve`, { method: 'POST', headers: jsonHeaders('cover-approve-candidate-001'), body: JSON.stringify(approveBody) });
  assert.equal(approveReplay.status, 200); assert.equal(approveReplay.data.replayed, true);
  const applyBody = { expectedRevision: revision, targetKey: targetOneKey };
  const apply = await request(base, `/api/v1/music/covers/${candidate.id}/apply`, { method: 'POST', headers: jsonHeaders('cover-apply-candidate-001'), body: JSON.stringify(applyBody) });
  assert.equal(apply.status, 200, `Approved cover apply failed: ${JSON.stringify(apply.data)}`); revision = apply.data.revision; assert.equal(apply.data.cover.status, 'applied'); assert.equal(apply.data.currentCover.active, true); assert.equal(apply.data.currentCover.targetKey, targetOneKey);
  const duplicateApply = await request(base, `/api/v1/music/covers/${candidate.id}/apply`, { method: 'POST', headers: jsonHeaders('cover-apply-candidate-duplicate-001'), body: JSON.stringify({ expectedRevision: revision, targetKey: targetOneKey }) });
  assert.equal(duplicateApply.status, 200); assert.equal(duplicateApply.data.unchanged, true); assert.equal(duplicateApply.data.currentCover.id, apply.data.currentCover.id); revision = duplicateApply.data.revision;
  const applyReplay = await request(base, `/api/v1/music/covers/${candidate.id}/apply`, { method: 'POST', headers: jsonHeaders('cover-apply-candidate-001'), body: JSON.stringify(applyBody) });
  assert.equal(applyReplay.status, 200); assert.equal(applyReplay.data.replayed, true);

  // A second song and audio version in the same project gets an independent active application.
  const secondImageBytes = validPng('0x9a3540');
  const secondUpload = await uploadCover(base, { projectId: 'music_cover_fixture', target: targetTwo, filename: 'candidate-song-two.png', bytes: secondImageBytes, revision, key: 'cover-candidate-upload-song-two-001' });
  assert.equal(secondUpload.status, 201); revision = secondUpload.data.revision;
  const secondInput = { ...draftInput, target: targetTwo, title: 'Synthetic Song Two', prompt: 'Separate song artwork', references: [], coverAssetId: secondUpload.data.asset.id, expectedRevision: revision };
  const secondCreated = await postCover(base, secondInput, 'cover-candidate-song-two-001'); assert.equal(secondCreated.status, 201); revision = secondCreated.data.revision;
  const secondCover = secondCreated.data.cover; const secondApproved = await request(base, `/api/v1/music/covers/${secondCover.id}/approve`, { method: 'POST', headers: jsonHeaders('cover-approve-song-two-001'), body: JSON.stringify({ expectedRevision: revision, targetKey: targetTwoKey }) });
  assert.equal(secondApproved.status, 200); revision = secondApproved.data.revision;
  const secondApplied = await request(base, `/api/v1/music/covers/${secondCover.id}/apply`, { method: 'POST', headers: jsonHeaders('cover-apply-song-two-001'), body: JSON.stringify({ expectedRevision: revision, targetKey: targetTwoKey }) });
  assert.equal(secondApplied.status, 200, `second song apply failed: ${JSON.stringify(secondApplied.data)}`); revision = secondApplied.data.revision;
  assert.equal(secondApplied.data.currentCover.previousCoverId, null, 'another song in the same project does not trigger a replacement prompt');

  // Another provider account for song one is also a separate target; wrong target and project/version binding fail closed.
  const accountImage = validPng('0x3854a1');
  const accountUpload = await uploadCover(base, { projectId: 'music_cover_fixture', target: targetAccountVariant, filename: 'candidate-account-b.png', bytes: accountImage, revision, key: 'cover-candidate-upload-account-b-001' });
  assert.equal(accountUpload.status, 201); revision = accountUpload.data.revision;
  const accountInput = { ...draftInput, target: targetAccountVariant, title: 'Account-scoped song', coverAssetId: accountUpload.data.asset.id, expectedRevision: revision };
  const accountCreated = await postCover(base, accountInput, 'cover-candidate-account-b-001'); assert.equal(accountCreated.status, 201); revision = accountCreated.data.revision;
  const accountApproved = await request(base, `/api/v1/music/covers/${accountCreated.data.cover.id}/approve`, { method: 'POST', headers: jsonHeaders('cover-approve-account-b-001'), body: JSON.stringify({ expectedRevision: revision, targetKey: targetKey('music_cover_fixture', targetAccountVariant) }) });
  assert.equal(accountApproved.status, 200); revision = accountApproved.data.revision;
  const wrongAccountApply = await request(base, `/api/v1/music/covers/${accountCreated.data.cover.id}/apply`, { method: 'POST', headers: jsonHeaders('cover-apply-account-mismatch-001'), body: JSON.stringify({ expectedRevision: revision, targetKey: targetOneKey }) });
  assert.equal(wrongAccountApply.status, 409); assert.equal(wrongAccountApply.data.error, 'cover_target_mismatch');
  const accountApplied = await request(base, `/api/v1/music/covers/${accountCreated.data.cover.id}/apply`, { method: 'POST', headers: jsonHeaders('cover-apply-account-b-001'), body: JSON.stringify({ expectedRevision: revision, targetKey: targetKey('music_cover_fixture', targetAccountVariant) }) });
  assert.equal(accountApplied.status, 200, `separate account apply failed: ${JSON.stringify(accountApplied.data)}`); revision = accountApplied.data.revision; assert.equal(accountApplied.data.currentCover.previousCoverId, null);

  // Replacement is per exact song/account/version, and competing writes cannot both win.
  const makeApproved = async (target, keySuffix, imageBytes) => {
    const uploaded = await uploadCover(base, { projectId: 'music_cover_fixture', target, filename: `candidate-${keySuffix}.png`, bytes: imageBytes, revision: await currentRevision(base), key: `cover-upload-${keySuffix}-0001` });
    assert.equal(uploaded.status, 201, `upload ${keySuffix}: ${JSON.stringify(uploaded.data)}`);
    const input = { ...draftInput, target, prompt: `Concurrent fixture ${keySuffix}`, references: [], coverAssetId: uploaded.data.asset.id, expectedRevision: uploaded.data.revision };
    const created = await postCover(base, input, `cover-create-${keySuffix}-0001`); assert.equal(created.status, 201, `create ${keySuffix}: ${JSON.stringify(created.data)}`);
    const approved = await request(base, `/api/v1/music/covers/${created.data.cover.id}/approve`, { method: 'POST', headers: jsonHeaders(`cover-approve-${keySuffix}-0001`), body: JSON.stringify({ expectedRevision: created.data.revision, targetKey: targetKey('music_cover_fixture', target) }) });
    assert.equal(approved.status, 200, `approve ${keySuffix}: ${JSON.stringify(approved.data)}`); return approved.data.cover;
  };
  const concurrentA = await makeApproved(targetOne, 'concurrent_a', validPng('0x227766'));
  const concurrentB = await makeApproved(targetOne, 'concurrent_b', validPng('0x663377'));
  const concurrentRevision = await currentRevision(base);
  const concurrentPayload = coverId => ({ expectedRevision: concurrentRevision, targetKey: targetOneKey, replaceCurrentCoverId: candidate.id });
  const concurrentResults = await Promise.all([concurrentA, concurrentB].map((cover, index) => request(base, `/api/v1/music/covers/${cover.id}/apply`, { method: 'POST', headers: jsonHeaders(`cover-concurrent-${index}-0001`), body: JSON.stringify(concurrentPayload(cover.id)) })));
  assert.equal(concurrentResults.filter(item => item.status === 200).length, 1, 'serialized concurrent replacement permits one winning write');
  assert.equal(concurrentResults.filter(item => item.status === 409).length, 1, 'the losing writer receives a revision conflict');

  const registry = await request(base, '/api/v1/music/covers?projectId=music_cover_fixture', { headers: auth() });
  assert.equal(registry.status, 200); assert.ok(registry.data.audioTargets.length >= 3);
  const active = registry.data.applications.filter(item => item.active);
  assert.equal(active.filter(item => item.targetKey === targetOneKey).length, 1, 'exact target has one active cover');
  assert.equal(active.filter(item => item.targetKey === targetTwoKey).length, 1, 'second song/version remains independently active');
  assert.equal(active.filter(item => item.targetKey === targetKey('music_cover_fixture', targetAccountVariant)).length, 1, 'different account remains independently active');
  assert.ok(registry.data.applications.filter(item => item.targetKey === targetTwoKey).every(item => item.songId === 'song_two' && item.target.audioVersionId === audioTwo.audioVersionId));

  // Existing metadata cannot authorize missing or altered bytes.
  const v3Target = coverTarget('music_cover_fixture', 'song_three', audioThree); const v3Bytes = validPng('0x985c20');
  const v3Upload = await uploadCover(base, { projectId: 'music_cover_fixture', target: v3Target, filename: 'candidate-song-three.png', bytes: v3Bytes, revision: await currentRevision(base), key: 'cover-upload-v3-0001' });
  assert.equal(v3Upload.status, 201); const v3Created = await postCover(base, { ...draftInput, target: v3Target, coverAssetId: v3Upload.data.asset.id, expectedRevision: v3Upload.data.revision }, 'cover-create-v3-0001'); assert.equal(v3Created.status, 201);
  const v3Key = targetKey('music_cover_fixture', v3Target); const v3Approved = await request(base, `/api/v1/music/covers/${v3Created.data.cover.id}/approve`, { method: 'POST', headers: jsonHeaders('cover-approve-v3-0001'), body: JSON.stringify({ expectedRevision: v3Created.data.revision, targetKey: v3Key }) }); assert.equal(v3Approved.status, 200);
  const v3ImagePath = path.join(runtime, 'cover-assets', `${v3Upload.data.asset.sourceSha256}.png`); const imageBackup = fs.readFileSync(v3ImagePath); fs.writeFileSync(v3ImagePath, Buffer.from('altered synthetic bytes'));
  const alteredImageApply = await request(base, `/api/v1/music/covers/${v3Created.data.cover.id}/apply`, { method: 'POST', headers: jsonHeaders('cover-apply-v3-altered-image-001'), body: JSON.stringify({ expectedRevision: v3Approved.data.revision, targetKey: v3Key }) });
  assert.equal(alteredImageApply.status, 409); assert.equal(alteredImageApply.data.error, 'cover_asset_hash_mismatch'); fs.writeFileSync(v3ImagePath, imageBackup);
  const v3AudioPath = path.join(runtime, 'audio-assets', `${audioThree.sourceSha256}.blob`); const audioBackup = fs.readFileSync(v3AudioPath); fs.writeFileSync(v3AudioPath, Buffer.from('altered audio bytes'));
  const alteredAudioApply = await request(base, `/api/v1/music/covers/${v3Created.data.cover.id}/apply`, { method: 'POST', headers: jsonHeaders('cover-apply-v3-altered-audio-001'), body: JSON.stringify({ expectedRevision: v3Approved.data.revision, targetKey: v3Key }) });
  assert.equal(alteredAudioApply.status, 409); assert.equal(alteredAudioApply.data.error, 'cover_target_audio_hash_mismatch'); fs.writeFileSync(v3AudioPath, audioBackup);
  fs.unlinkSync(v3ImagePath);
  const missingImageApply = await request(base, `/api/v1/music/covers/${v3Created.data.cover.id}/apply`, { method: 'POST', headers: jsonHeaders('cover-apply-v3-missing-image-001'), body: JSON.stringify({ expectedRevision: v3Approved.data.revision, targetKey: v3Key }) });
  assert.equal(missingImageApply.status, 409); assert.equal(missingImageApply.data.error, 'cover_asset_content_missing'); fs.writeFileSync(v3ImagePath, imageBackup);
  fs.unlinkSync(v3AudioPath);
  const missingAudioApply = await request(base, `/api/v1/music/covers/${v3Created.data.cover.id}/apply`, { method: 'POST', headers: jsonHeaders('cover-apply-v3-missing-audio-001'), body: JSON.stringify({ expectedRevision: v3Approved.data.revision, targetKey: v3Key }) });
  assert.equal(missingAudioApply.status, 409); assert.equal(missingAudioApply.data.error, 'cover_target_audio_missing'); fs.writeFileSync(v3AudioPath, audioBackup);

  const capsAgain = await request(base, '/api/v1/music/covers/capabilities', { headers: auth() }); assert.equal(capsAgain.data.provider.liveRequestsSent, 0); assert.equal(capsAgain.data.provider.connectionStatus, 'not_connected');
  assert.ok(registry.data.covers.every(item => item.providerRequestSent === false)); assert.equal(fs.existsSync(diskAsset), true);
  await stop();
  return { status: 'PASS', projects: 2, songs: 2, audioVersions: registry.data.audioTargets.length, applications: registry.data.applications.length, activeTargets: active.length, providerCalls: capsAgain.data.provider.liveRequestsSent, tests: ['cross-project/version/audio mismatch', 'account-scoped target', 'target-bound consent and SHA-256', 'image/audio hash and missing bytes', 'idempotency replay/conflict and duplicate application', 'concurrent replacement', 'replacement isolated by exact target'] };
}
async function scopeTests() {
  const { base } = await launch({ limited: true }); const result = await request(base, '/api/v1/music/covers/capabilities', { headers: auth(LIMITED_TOKEN) });
  assert.equal(result.status, 403); assert.equal(result.data.error, 'forbidden'); await stop(); return { limitedServiceScope: '403 forbidden' };
}
async function main() {
  try { const png = validPng(); const pure = await pureContractTests(png); const gateway = await gatewayTests(png); const scopes = await scopeTests(); process.stdout.write(JSON.stringify({ suite: 'cover-art-lab-target-v2', status: 'PASS', pure, gateway, scopes }, null, 2) + '\n'); }
  catch (error) { process.stderr.write(`${error.stack || error}\n`); process.exitCode = 1; }
  finally { await stop(); fs.rmSync(root, { recursive: true, force: true }); }
}
main();
