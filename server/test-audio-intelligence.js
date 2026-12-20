'use strict';

const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');
const Audio = require('./audio-intelligence');
const Astra = require('./openai-astra-audio');
const SERVER = path.join(__dirname, 'index.js');
const TOKEN = 'synthetic-audio-test-token-2026';
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'milad-astra-audio-test-'));
let port = 46100 + Math.floor(Math.random() * 400);
let child = null;
let runtime = null;

function syntheticWav(seconds = 1) {
  const sampleRate = 16000;
  const pcm = Buffer.alloc(sampleRate * seconds * 2);
  const header = Buffer.alloc(44);
  header.write('RIFF', 0); header.writeUInt32LE(36 + pcm.length, 4); header.write('WAVE', 8);
  header.write('fmt ', 12); header.writeUInt32LE(16, 16); header.writeUInt16LE(1, 20);
  header.writeUInt16LE(1, 22); header.writeUInt32LE(sampleRate, 24); header.writeUInt32LE(sampleRate * 2, 28);
  header.writeUInt16LE(2, 32); header.writeUInt16LE(16, 34); header.write('data', 36); header.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([header, pcm]);
}
async function request(base, route, options = {}) {
  const response = await fetch(base + route, options);
  const data = await response.json().catch(() => ({}));
  return { status: response.status, data, response };
}
async function launch() {
  runtime = path.join(root, `runtime-${Date.now()}`); fs.mkdirSync(runtime, { recursive: true });
  child = spawn(process.execPath, [SERVER], { env: {
    ...process.env, PORT: String(port), MILAD_RUNTIME_DIR: runtime,
    NODE_ENV: 'development', MILAD_V7_MODE: 'synthetic', MILAD_SYNTHETIC_TOKEN: TOKEN,
    MILAD_OPENAI_RESPONSES_API_KEY: '', MILAD_AUDIO_LIVE_APPROVED: '',
  }, stdio: ['ignore', 'ignore', 'pipe'] });
  const base = `http://127.0.0.1:${port}`;
  for (let i = 0; i < 100; i++) {
    try { const health = await request(base, '/api/v1/health'); if ([200, 503].includes(health.status)) return { base, runtime }; }
    catch (_) { if (child.exitCode != null) throw new Error('audio test server exited before readiness'); }
    await new Promise(resolve => setTimeout(resolve, 35));
  }
  throw new Error('audio test server did not start');
}
async function stop() {
  if (!child || child.exitCode != null) return;
  await new Promise(resolve => { const timer = setTimeout(() => { child.kill('SIGKILL'); resolve(); }, 1500); child.once('exit', () => { clearTimeout(timer); resolve(); }); child.kill('SIGTERM'); });
  child = null;
}
function apiHeaders(token = TOKEN) { return { authorization: `Bearer ${token}` }; }
function keyHeaders(key, token = TOKEN) { return { ...apiHeaders(token), 'content-type': 'application/json', 'Idempotency-Key': key }; }
async function currentRevision(base) { return (await request(base, '/api/v1/projects', { headers: apiHeaders() })).data.revision; }
function storageConsentHeaders(projectId, audioVersionId, filename, sizeBytes) { return { 'X-Audio-Local-Consent': 'yes', 'X-Audio-Storage-Consent-At': new Date().toISOString(), 'X-Audio-Storage-Consent-Project-ID': projectId, 'X-Audio-Storage-Consent-Version-ID': audioVersionId, 'X-Audio-Storage-Consent-Filename': filename, 'X-Audio-Storage-Consent-Size-Bytes': String(sizeBytes) }; }
function providerConsentReceipt({ projectId, audioVersionId, assetId, sourceSha256, budget, externalConfirmedAt = new Date().toISOString(), paidConfirmedAt = new Date().toISOString() }) { return { version: 'audio-third-party/1', projectId, audioVersionId, assetId, sourceSha256, externalConfirmedAt, paidConfirmedAt, budget: { ...budget } }; }

async function pureContractTests() {
  const wav = syntheticWav();
  assert.equal(Audio.validateUpload({ filename: 'fixture.wav', mimeType: 'audio/wav', size: wav.length, header: wav.subarray(0, 64) }).container, 'wav');
  assert.throws(() => Audio.validateUpload({ filename: 'missing.wav', mimeType: 'audio/wav', size: 0, header: Buffer.alloc(0) }), e => e.code === 'audio_missing');
  assert.throws(() => Audio.validateUpload({ filename: 'large.wav', mimeType: 'audio/wav', size: Audio.LIMITS.uploadBytes + 1, header: wav }), e => e.code === 'audio_too_large');
  assert.throws(() => Audio.validateUpload({ filename: 'fake.wav', mimeType: 'audio/wav', size: 10, header: Buffer.from('not audio') }), e => e.code === 'unsupported_audio_format');
  assert.throws(() => Audio.validateUpload({ filename: 'mismatch.mp3', mimeType: 'audio/mpeg', size: wav.length, header: wav }), e => e.code === 'audio_extension_mismatch');
  assert.equal(Audio.responsesRequestWasUsed({ inferenceRequested: true }), true); assert.equal(Audio.responsesRequestWasUsed({ outcome: 'provider_response_received' }), true); assert.equal(Audio.responsesRequestWasUsed({ code: 'astra_file_upload_failed' }), false);
  assert.throws(() => Audio.buildNativeResponsesPayload({ fileId: 'file-test123', model: 'unsupported-audio-model' }), e => e.code === 'native_audio_model_unsupported');
  assert.equal(Audio.resolveRequestedModel('openai', 'gpt-6.3-astra').requestedModelId, 'gpt-6.3-astra', 'the exact catalog model ID resolves');
  assert.equal(Audio.resolveRequestedModel('openai', 'chat-latest'), null, 'moving alias is not an active Astra model or fallback');
  assert.equal(Audio.resolveRequestedModel('openai', 'unsupported-audio-model'), null, 'unknown ID has no fallback');
  assert.equal(Audio.PROVIDER_REGISTRY.models['gpt-6.3-astra'].modelIdKind, 'named_model_id');
  assert.equal(Audio.PROVIDER_REGISTRY.models['chat-latest'].modelIdKind, 'moving_alias', 'alias identity stays distinct from the requested model ID');
  assert.deepEqual(Audio.PROVIDER_REGISTRY.statusVocabulary.runtime, ['configured', 'mock', 'live', 'blocked', 'stale', 'unknown']);
  assert.deepEqual(Audio.PROVIDER_REGISTRY.effectiveModelSourceVocabulary, ['observed_response', 'documented_redirect']);
  assert.equal(Audio.getRateCard('openai', 'gpt-6.3-astra', '2026-12-16').revision, Audio.PROVIDER_REGISTRY.models['gpt-6.3-astra'].rateCard.revision);
  assert.equal(Audio.getRateCard('openai', 'gpt-6.3-astra', '2026-12-15'), null, 'a rate card is not applied before its effective date');
  assert.equal(Audio.getRateCard('openai', 'gpt-6.3-astra', '2026-12-17').revision, Audio.PROVIDER_REGISTRY.models['gpt-6.3-astra'].rateCard.revision, 'the current rate card applies from the effective date onward');
  const datedEstimate = Audio.estimateTotalCostUsd({ durationSec: 60, outputTokens: 800, rateDate: '2026-12-16' });
  assert.equal(datedEstimate.inputTokens, 1712, 'audio token estimate includes a per-segment text allowance');
  assert.equal(datedEstimate.context, 'shortContext');
  assert.equal(datedEstimate.estimatedTotalCostUsd, 0.045696, 'both input and output rates contribute to the total estimate');
  assert.equal(datedEstimate.accountAdjustments, 'unknown_not_zero');
  const longContextEstimate = Audio.estimateTotalCostUsd({ inputTokens: 272001, outputTokens: 800, durationSec: 60, rateDate: '2026-12-16' });
  assert.equal(longContextEstimate.context, 'longContext');
  assert.equal(longContextEstimate.rateUsdPerMillionInputTokens, 16, 'long-context input price applies to the whole request');
  assert.equal(longContextEstimate.rateUsdPerMillionOutputTokens, 60);
  const unknownRateEstimate = Audio.estimateTotalCostUsd({ durationSec: 60, outputTokens: 800, rateDate: '2026-12-15' });
  assert.equal(unknownRateEstimate.estimatedTotalCostUsd, null, 'missing date-applicable price is unknown, never zero');
  assert.equal(unknownRateEstimate.totalCostStatus, 'unknown_not_zero');
  const futureCacheRateCard = { effectiveFrom: '2027-01-12' };
  assert.equal(Audio.rateCardAppliesOnDate(futureCacheRateCard, '2026-12-16'), false, 'the documented Jan 12 2027 cache boundary is never applied early');
  assert.equal(Audio.rateCardAppliesOnDate(futureCacheRateCard, '2027-01-12'), true, 'a dated entry becomes applicable on its effective date');
  assert.throws(() => Audio.buildNativeResponsesPayload({ fileId: 'file-test123', model: 'chat-latest' }), e => e.code === 'native_audio_model_unsupported' && e.details.fallbackUsed === false);
  const payload = Audio.buildNativeResponsesPayload({ fileId: 'file-test123', prompt: 'Listen directly.' });
  assert.equal(payload.model, 'gpt-6.3-astra'); assert.equal(payload.input[0].content[1].type, 'input_audio'); assert.equal(payload.input[0].content[1].file_id, 'file-test123');
  const inputEstimate = Audio.estimateInputCostUsd(60);
  assert.equal(inputEstimate.estimateKind, 'input_only_estimated'); assert.equal(inputEstimate.includesOutputTokens, false); assert.equal(inputEstimate.estimatedTotalCostUsd, inputEstimate.estimatedInputCostUsd);
  const segments = Audio.planSegments({ durationSec: 901, sampleRate: 16000, channels: 1, bytesPerSample: 2 });
  assert.deepEqual(segments.map(s => [s.index, s.offsetSec, s.durationSec, s.endSec]), [[0, 0, 900, 900], [1, 900, 1, 901]]);
  assert.ok(segments.every(s => s.estimatedDecodedBytes <= Audio.LIMITS.decodedBytesPerRequest), 'decoded segment bytes must fit the documented request bound');
  const binding = { projectId: 'music-test', audioVersionId: 'v1', assetId: 'asset1', sourceSha256: 'a'.repeat(64), modelId: Audio.MODEL_ID, durationSec: 901 };
  const structured = { schemaVersion: Audio.RESULT_SCHEMA, ...binding, summary: 'Fixture result', measurements: [], findings: [{ kind: 'uncertain', startSec: 900, endSec: 901, severity: 'low', confidence: 0.4, text: 'Synthetic test marker', evidence: 'Fixture only', proposedCorrection: null }] };
  const validated = Audio.validateStructuredAnalysis(structured, binding);
  assert.equal(validated.findings[0].startSec, 900, 'absolute segment offsets remain on the full-source timeline');
  const metadataResult = Audio.validateStructuredAnalysis(structured, binding, { provider: 'openai-responses', effectiveModelId: 'gpt-6.3-astra-2026-12-16', effectiveModelSource: 'observed_response', providerResponseId: 'resp-observed', runtimeStatus: 'live', usage: { inputTokens: 1234, outputTokens: 56 } });
  assert.equal(metadataResult.requestedModelId, Audio.MODEL_ID);
  assert.equal(metadataResult.effectiveModelId, 'gpt-6.3-astra-2026-12-16');
  assert.equal(metadataResult.effectiveModelSource, 'observed_response');
  assert.equal(metadataResult.registryRevision, Audio.PROVIDER_REGISTRY.revision);
  assert.deepEqual(metadataResult.usage, { inputTokens: 1234, outputTokens: 56 });
  const mockReceipt = Audio.buildMockResult(binding);
  assert.equal(mockReceipt.requestedModelId, Audio.MODEL_ID); assert.equal(mockReceipt.effectiveModelId, null); assert.equal(mockReceipt.effectiveModelSource, null);
  assert.equal(mockReceipt.runtimeStatus, 'mock'); assert.equal(mockReceipt.registryRevision, Audio.PROVIDER_REGISTRY.revision);
  assert.equal(mockReceipt.rateCardRevision, Audio.PROVIDER_REGISTRY.models[Audio.MODEL_ID].rateCard.revision);
  const capabilities = Audio.capabilitySnapshot();
  assert.equal(capabilities.astra.requestedModelId, Audio.MODEL_ID); assert.equal(capabilities.astra.effectiveModelId, null); assert.equal(capabilities.astra.effectiveModelSource, null);
  assert.equal(capabilities.astra.rateDate, new Date().toISOString().slice(0, 10)); assert.equal(capabilities.astra.rateCard.revision, datedEstimate.rateCardRevision);
  assert.throws(() => Audio.validateStructuredAnalysis({ ...structured, sourceSha256: 'b'.repeat(64) }, binding), e => e.code === 'analysis_binding_mismatch');
  assert.throws(() => Audio.validateStructuredAnalysis({ ...structured, schemaVersion: 'milad-astra-audio/99' }, binding), e => e.code === 'analysis_schema_version_mismatch');
  const jsonRoundTrip = JSON.parse(JSON.stringify(validated)); assert.deepEqual(jsonRoundTrip, validated, 'analysis export JSON must preserve schema binding and finding evidence');
  assert.throws(() => Audio.makeSmartCoverPlan({ analysis: null }), e => e.code === 'analysis_required');
  const approvedLyrics = '[Verse]\nایرانِ من، صدایِ روشنِ باران\n[Chorus]\nبمان به وزن و قافیهٔ مصوب';
  const stylePrompt = 'preserve approved Persian lyrics, controlled male baritone, no shouting';
  const plan = Audio.makeSmartCoverPlan({ analysis: { id: 'analysis1', status: 'mock' }, correctionMethod: 'no_generation', preserve: ['lyrics', 'melodic identity'], approvedLyrics, stylePrompt, modelPreference: 'v6.1', mode: 'full_songcraft' });
  assert.equal(plan.mode, 'full_songcraft'); assert.equal(plan.suno.approvedLyrics, approvedLyrics); assert.equal(plan.suno.stylePrompt, stylePrompt); assert.deepEqual(plan.stages[1].preserve, ['lyrics', 'melodic identity']);
  assert.deepEqual(JSON.parse(JSON.stringify(plan)), plan, 'Smart Cover JSON export must retain Persian text, workflow mode, and exact correction preferences');
  assert.equal(plan.stages.find(x => x.stage === 'E').maxGenerationRequests, 1); assert.equal(plan.stages.find(x => x.stage === 'E').generationRequestsUsed, 0);
  assert.throws(() => Audio.enforceSingleGeneration({ maxGenerationRequests: 1, generationRequestsUsed: 0, dispatchAvailable: false }), e => e.code === 'manual_required');
  assert.throws(() => Audio.enforceSingleGeneration({ maxGenerationRequests: 1, generationRequestsUsed: 1, dispatchAvailable: true }), e => e.code === 'generation_budget_exhausted');
  return { wavBytes: wav.length, plannedSegments: segments.length, nativePayloadType: payload.input[0].content[1].type, rateEstimateKind: inputEstimate.estimateKind, effectiveModelId: mockReceipt.effectiveModelId };
}

async function adapterMockTests() {
  const wavPath = path.join(root, 'adapter-fixture.wav'); fs.writeFileSync(wavPath, syntheticWav());
  const binding = { projectId: 'music-test', audioVersionId: 'v1', assetId: 'asset1', sourceSha256: 'c'.repeat(64), modelId: Audio.MODEL_ID, durationSec: 1 };
  const validOutput = { schemaVersion: Audio.RESULT_SCHEMA, ...binding, summary: 'Mocked provider response', measurements: [], findings: [] };
  const calls = [];
  const mockedFetch = async (url, options) => {
    calls.push({ url, options });
    if (url.endsWith('/files') && options.method === 'POST') return { ok: true, status: 200, json: async () => ({ id: 'file-mock123' }) };
    if (url.endsWith('/responses') && options.method === 'POST') return { ok: true, status: 200, json: async () => ({ id: 'resp-mock123', model: 'gpt-6.3-astra-2026-12-16', usage: { input_tokens: 1337, output_tokens: 88 }, output: [{ content: [{ type: 'output_text', text: JSON.stringify(validOutput) }] }] }) };
    if (url.endsWith('/files/file-mock123') && options.method === 'DELETE') return { ok: true, status: 200, json: async () => ({}) };
    throw new Error(`Unexpected mocked URL: ${url}`);
  };
  const result = await Astra.runAstraAudioAnalysis({ apiKey: 'mock-only-not-a-secret', filePath: wavPath, mimeType: 'audio/wav', filename: 'fixture.wav', binding, fetchImpl: mockedFetch });
  assert.equal(result.nativeInputType, 'input_audio'); assert.equal(result.analysis.summary, 'Mocked provider response'); assert.equal(result.cleanupComplete, true); assert.equal(result.inferenceRequested, true, 'a native Responses inference request must be accounted for');
  assert.equal(result.analysis.requestedModelId, Audio.MODEL_ID); assert.equal(result.analysis.effectiveModelId, 'gpt-6.3-astra-2026-12-16'); assert.equal(result.analysis.effectiveModelSource, 'observed_response');
  assert.deepEqual(result.analysis.usage, { inputTokens: 1337, outputTokens: 88 }); assert.equal(result.analysis.actualUsageCost.estimateStatus, 'estimated');
  assert.equal(calls.length, 3, 'mock adapter must upload once, request once, and delete the temporary provider file');
  const requestBody = JSON.parse(calls.find(c => c.url.endsWith('/responses')).options.body);
  assert.equal(requestBody.input[0].content[1].type, 'input_audio'); assert.equal(requestBody.input[0].content[1].file_id, 'file-mock123');
  assert.ok(requestBody.input[0].content[0].text.includes('Listen directly'));
  await assert.rejects(() => Astra.runAstraAudioAnalysis({ apiKey: 'mock-only-not-a-secret', filePath: wavPath, binding: { ...binding, modelId: 'unsupported' }, fetchImpl: mockedFetch }), e => e.code === 'analysis_binding_invalid');
  const malformedFetch = async (url, options) => {
    if (url.endsWith('/files') && options.method === 'POST') return { ok: true, status: 200, json: async () => ({ id: 'file-malformed123' }) };
    if (url.endsWith('/responses') && options.method === 'POST') return { ok: true, status: 200, json: async () => ({ id: 'resp-malformed123', output: [] }) };
    if (url.endsWith('/files/file-malformed123') && options.method === 'DELETE') return { ok: true, status: 200 };
    throw new Error(`Unexpected malformed-output URL: ${url}`);
  };
  await assert.rejects(() => Astra.runAstraAudioAnalysis({ apiKey: 'mock-only-not-a-secret', filePath: wavPath, mimeType: 'audio/wav', filename: 'fixture.wav', binding, fetchImpl: malformedFetch }), e => e.code === 'astra_output_missing' && e.outcome === 'provider_response_received' && e.inferenceRequested === true && e.remoteCleanupComplete === true && e.retryAllowed === false);
  const cleanupFailureFetch = async (url, options) => {
    if (url.endsWith('/files') && options.method === 'POST') return { ok: true, status: 200, json: async () => ({ id: 'file-cleanup123' }) };
    if (url.endsWith('/responses') && options.method === 'POST') return { ok: true, status: 200, json: async () => ({ id: 'resp-cleanup123', output: [{ content: [{ type: 'output_text', text: JSON.stringify(validOutput) }] }] }) };
    if (url.endsWith('/files/file-cleanup123') && options.method === 'DELETE') return { ok: false, status: 503 };
    throw new Error(`Unexpected cleanup-failure URL: ${url}`);
  };
  await assert.rejects(() => Astra.runAstraAudioAnalysis({ apiKey: 'mock-only-not-a-secret', filePath: wavPath, mimeType: 'audio/wav', filename: 'fixture.wav', binding, fetchImpl: cleanupFailureFetch }), e => e.code === 'astra_remote_file_cleanup_failed' && e.outcome === 'provider_response_received' && e.inferenceRequested === true && e.remoteCleanupComplete === false && e.retryAllowed === false);
  const malformedUploadFetch = async (url, options) => {
    if (url.endsWith('/files') && options.method === 'POST') return { ok: true, status: 200, json: async () => { throw new SyntaxError('synthetic malformed receipt'); } };
    throw new Error(`Unexpected malformed-upload URL: ${url}`);
  };
  await assert.rejects(() => Astra.runAstraAudioAnalysis({ apiKey: 'mock-only-not-a-secret', filePath: wavPath, mimeType: 'audio/wav', filename: 'fixture.wav', binding, fetchImpl: malformedUploadFetch }), e => e.code === 'astra_file_receipt_invalid' && e.outcome === 'unknown_after_upload' && e.remoteCleanupComplete === null && e.retryAllowed === false && !Audio.responsesRequestWasUsed(e));
  return { mockedRequests: calls.length, nativeInputType: result.nativeInputType, cleanupComplete: result.cleanupComplete, liveProviderCalls: 0 };
}

async function gatewayTests() {
  const { base, runtime: serverRuntime } = await launch();
  let r = await request(base, '/api/v1/auth/session', { method: 'POST', headers: { 'content-type': 'application/json', 'X-Milad-Synthetic': '1' }, body: JSON.stringify({ purpose: 'automated-test' }) });
  assert.equal(r.status, 200); assert.equal(r.data.synthetic, true);
  const caps = await request(base, '/api/v1/music/audio/capabilities', { headers: apiHeaders() });
  assert.equal(caps.status, 200); assert.equal(caps.data.astra.nativeAudio, true); assert.equal(caps.data.astra.executionEnabled, false);
  assert.equal(caps.data.astra.pricingStatus, 'documented_estimate_available'); assert.equal(caps.data.astra.rateCard.effectiveFrom, '2026-12-16');
  const openapi = (await request(base, '/api/v1/openapi.json')).data;
  assert.ok(openapi.paths['/api/v1/music/audio/assets']); assert.ok(openapi.paths['/api/v1/music/audio/analyses']); assert.ok(openapi.paths['/api/v1/music/audio/smart-cover-plans']);
  assert.deepEqual(openapi.components.schemas.AudioAnalysisRequest.properties.mode.enum, ['direct_astra', 'manual_work_codex', 'hybrid_astra_suno_dsp', 'mock']);
  assert.equal(openapi.components.schemas.AudioCostEstimate.properties.estimatedOutputCostUsd.type, 'number'); assert.equal(openapi.components.schemas.AudioCostEstimate.properties.estimatedTotalCostUsd.nullable, true); assert.equal(openapi.components.schemas.AudioAnalysisMetadata.properties.effectiveModelId.nullable, true);
  assert.match(openapi.paths['/api/v1/music/audio/analyses'].post.responses['503'].description, /unknown/);
  r = await request(base, '/api/v1/music/audio/capabilities'); assert.equal(r.status, 401, 'audio metadata must require authenticated scoped access');
  const project = await request(base, '/api/v1/projects', { method: 'POST', headers: keyHeaders('audio-project-create-001'), body: JSON.stringify({ id: 'music_audio_synthetic', title: 'Synthetic audio fixture project', kind: 'music', specialtyId: 'music', expectedRevision: 0 }) });
  assert.equal(project.status, 201); let revision = project.data.revision;
  const wav = syntheticWav(); const hash = crypto.createHash('sha256').update(wav).digest('hex');
  const uploadHeaders = { ...apiHeaders(), 'content-type': 'application/octet-stream', 'Idempotency-Key': 'audio-upload-fixture-001', 'X-Project-ID': 'music_audio_synthetic', 'X-Audio-Version-ID': 'audio_version_synthetic_1', 'X-Expected-Revision': String(revision), ...storageConsentHeaders('music_audio_synthetic', 'audio_version_synthetic_1', 'synthetic-fixture.wav', wav.length), 'X-Audio-Filename': 'synthetic-fixture.wav', 'X-Audio-Mime-Type': 'audio/wav' };
  r = await request(base, '/api/v1/music/audio/assets', { method: 'POST', headers: uploadHeaders, body: wav });
  assert.equal(r.status, 201, `synthetic WAV upload failed: ${JSON.stringify(r.data)}`); const asset = r.data.asset; revision = r.data.revision;
  assert.equal(asset.sourceSha256, hash); assert.equal(asset.immutable, true); assert.equal(fs.statSync(path.join(serverRuntime, 'audio-assets', `${hash}.blob`)).mode & 0o777, 0o600);
  const noStorageConsent = await request(base, '/api/v1/music/audio/assets', { method: 'POST', headers: { ...uploadHeaders, 'Idempotency-Key': 'audio-upload-no-consent-001', 'X-Audio-Local-Consent': undefined }, body: wav });
  assert.equal(noStorageConsent.status, 403); assert.equal(noStorageConsent.data.error, 'audio_storage_consent_required');
  const mismatchedStorageConsent = await request(base, '/api/v1/music/audio/assets', { method: 'POST', headers: { ...uploadHeaders, 'Idempotency-Key': 'audio-upload-consent-mismatch-001', 'X-Audio-Storage-Consent-Size-Bytes': String(wav.length + 1) }, body: wav });
  assert.equal(mismatchedStorageConsent.status, 403); assert.equal(mismatchedStorageConsent.data.error, 'audio_storage_consent_mismatch');
  const replay = await request(base, '/api/v1/music/audio/assets', { method: 'POST', headers: uploadHeaders, body: wav }); assert.equal(replay.status, 200); assert.equal(replay.data.asset.id, asset.id);
  const contentDenied = await request(base, `/api/v1/music/audio/assets/${asset.id}/content`); assert.equal(contentDenied.status, 401);
  const content = await fetch(`${base}/api/v1/music/audio/assets/${asset.id}/content`, { headers: apiHeaders() }); const bytes = Buffer.from(await content.arrayBuffer()); assert.equal(content.status, 200); assert.equal(crypto.createHash('sha256').update(bytes).digest('hex'), hash);
  const badBytes = Buffer.from('definitely not audio');
  const wrongFormat = await request(base, '/api/v1/music/audio/assets', { method: 'POST', headers: { ...apiHeaders(), 'content-type': 'application/octet-stream', 'Idempotency-Key': 'audio-upload-unsupported-001', 'X-Project-ID': 'music_audio_synthetic', 'X-Audio-Version-ID': 'audio_bad', 'X-Expected-Revision': String(revision), ...storageConsentHeaders('music_audio_synthetic', 'audio_bad', 'synthetic-bad.wav', badBytes.length), 'X-Audio-Filename': 'synthetic-bad.wav', 'X-Audio-Mime-Type': 'audio/wav' }, body: badBytes });
  assert.equal(wrongFormat.status, 415); assert.equal(wrongFormat.data.error, 'unsupported_audio_format');
  const missingAudio = await request(base, '/api/v1/music/audio/assets', { method: 'POST', headers: { ...apiHeaders(), 'content-type': 'application/octet-stream', 'Idempotency-Key': 'audio-upload-missing-001', 'X-Project-ID': 'music_audio_synthetic', 'X-Audio-Version-ID': 'audio_missing', 'X-Expected-Revision': String(revision), ...storageConsentHeaders('music_audio_synthetic', 'audio_missing', 'empty.wav', 0), 'X-Audio-Filename': 'empty.wav', 'X-Audio-Mime-Type': 'audio/wav' }, body: Buffer.alloc(0) });
  assert.equal(missingAudio.status, 422); assert.equal(missingAudio.data.error, 'audio_missing');
  const privatePath = path.join(serverRuntime, 'audio-assets', `${hash}.blob`); fs.renameSync(privatePath, `${privatePath}.hold`);
  let analysisBody = { projectId: 'music_audio_synthetic', audioVersionId: asset.audioVersionId, assetId: asset.id, mode: 'mock', operationId: 'audioop_fixture_missing', testFixture: true, expectedRevision: revision };
  let absent = await request(base, '/api/v1/music/audio/analyses', { method: 'POST', headers: keyHeaders('audio-no-file-001'), body: JSON.stringify(analysisBody) }); assert.equal(absent.status, 409); assert.equal(absent.data.error, 'audio_missing');
  fs.renameSync(`${privatePath}.hold`, privatePath);
  analysisBody = { ...analysisBody, operationId: 'audioop_fixture_mock', expectedRevision: await currentRevision(base) };
  r = await request(base, '/api/v1/music/audio/analyses', { method: 'POST', headers: keyHeaders('audio-analysis-mock-001'), body: JSON.stringify(analysisBody) });
  assert.equal(r.status, 201); assert.equal(r.data.analysis.status, 'mock'); assert.equal(r.data.analysis.nativeListening, false); assert.deepEqual(r.data.analysis.findings, []); revision = r.data.revision;
  assert.equal(r.data.analysis.requestedModelId, Audio.MODEL_ID); assert.equal(r.data.analysis.effectiveModelId, null); assert.equal(r.data.analysis.runtimeStatus, 'mock');
  assert.equal(r.data.analysis.registryRevision, Audio.PROVIDER_REGISTRY.revision); assert.equal(r.data.analysis.rateCardRevision, Audio.PROVIDER_REGISTRY.models[Audio.MODEL_ID].rateCard.revision);
  const analysisReplay = await request(base, '/api/v1/music/audio/analyses', { method: 'POST', headers: keyHeaders('audio-analysis-mock-001'), body: JSON.stringify(analysisBody) }); assert.equal(analysisReplay.status, 200); assert.equal(analysisReplay.data.replayed, true);
  const modelRejected = await request(base, '/api/v1/music/audio/analyses', { method: 'POST', headers: keyHeaders('audio-unsupported-model-001'), body: JSON.stringify({ projectId: 'music_audio_synthetic', audioVersionId: asset.audioVersionId, assetId: asset.id, mode: 'direct_astra', modelId: 'unsupported-model', externalAudioConsent: true, paidCallConsent: true, consentVersion: 'audio-third-party/1', consentAt: new Date().toISOString(), budget: { inputTokens: 1200, outputTokens: 4096, maxCostUsd: 1 }, operationId: 'audioop_unsupported_model', expectedRevision: revision }) });
  assert.equal(modelRejected.status, 422); assert.equal(modelRejected.data.error, 'native_audio_model_unsupported', 'unsupported model is rejected before credentials or provider dispatch');
  const history = await request(base, `/api/v1/music/audio/analyses?projectId=music_audio_synthetic`, { headers: apiHeaders() }); assert.equal(history.status, 200); assert.equal(history.data.analyses.length, 1); assert.equal(history.data.analyses[0].sourceSha256, hash);
  const projectRegistry = await request(base, '/api/v1/projects', { headers: apiHeaders() }); const storedProject = projectRegistry.data.projects.find(p => p.id === 'music_audio_synthetic');
  assert.ok(!storedProject.approvedVersionId && !storedProject.selectedFinalVersionId, 'analysis and mock result must never auto-approve or select an audio version');
  const planBody = { projectId: 'music_audio_synthetic', audioVersionId: asset.audioVersionId, analysisId: history.data.analyses[0].id, correctionMethod: 'no_generation', preserve: ['متن فارسی تأییدشده'], approvedLyrics: 'متن synthetic', stylePrompt: 'preserve approved Persian lyrics', modelPreference: 'v6.1', mode: 'production_only', expectedRevision: history.data.revision };
  const plan = await request(base, '/api/v1/music/audio/smart-cover-plans', { method: 'POST', headers: keyHeaders('smart-cover-plan-001'), body: JSON.stringify(planBody) });
  assert.equal(plan.status, 201); assert.equal(plan.data.plan.generationRequestsUsed, 0); assert.equal(plan.data.plan.maxGenerationRequests, 1); assert.equal(plan.data.plan.finalVersionSelected, false); assert.equal(plan.data.plan.plan.stages.find(s => s.stage === 'E').status, 'blocked');
  const planReplay = await request(base, '/api/v1/music/audio/smart-cover-plans', { method: 'POST', headers: keyHeaders('smart-cover-plan-001'), body: JSON.stringify(planBody) }); assert.equal(planReplay.status, 200); assert.equal(planReplay.data.plan.id, plan.data.plan.id);
  return { projectStatus: project.status, assetStatus: 201, analysisStatus: r.data.analysis.status, historyCount: history.data.analyses.length, generationRequestsUsed: plan.data.plan.generationRequestsUsed, liveProviderCalls: 0 };
}

async function ownerConsentTests() {
  await stop(); port += 1;
  runtime = path.join(root, 'runtime-owner-consent'); fs.mkdirSync(runtime, { recursive: true });
  child = spawn(process.execPath, [SERVER], { env: {
    ...process.env, PORT: String(port), MILAD_RUNTIME_DIR: runtime, NODE_ENV: 'production', MILAD_V7_MODE: '',
    MILAD_SYNTHETIC_TOKEN: '', MILAD_AUTH_TOKEN: 'service-test-only-token', MILAD_OWNER_TOKEN: 'owner-test-only-token',
    MILAD_OPENAI_RESPONSES_API_KEY: 'fake-test-credential-not-used', MILAD_AUDIO_LIVE_APPROVED: 'true',
  }, stdio: ['ignore', 'ignore', 'pipe'] });
  const base = `http://127.0.0.1:${port}`, ownerHeaders = { authorization: 'Bearer owner-test-only-token' };
  for (let i = 0; i < 100; i++) { try { const h = await request(base, '/api/v1/health'); if (h.status === 200) break; } catch (_) {} await new Promise(resolve => setTimeout(resolve, 35)); }
  let r = await request(base, '/api/v1/projects', { method: 'POST', headers: { ...ownerHeaders, 'content-type': 'application/json', 'Idempotency-Key': 'owner-audio-project-001' }, body: JSON.stringify({ id: 'owner_music_fixture', title: 'Owner synthetic consent fixture', kind: 'music', specialtyId: 'music', expectedRevision: 0 }) });
  assert.equal(r.status, 201); let revision = r.data.revision;
  const wav = syntheticWav();
  const consentDigest = require('node:crypto').createHash('sha256').update(wav).digest('hex');
  const altered = Buffer.from(wav);
  altered[altered.length - 1] ^= 1;
  const rejected = await request(base,'/api/v1/music/audio/assets',{method:'POST',headers:{...ownerHeaders,'content-type':'application/octet-stream','Idempotency-Key':'owner-audio-reject','X-Project-ID':'owner_music_fixture','X-Audio-Version-ID':'owner_audio_v1','X-Expected-Revision':String(revision),...storageConsentHeaders('owner_music_fixture','owner_audio_v1','synthetic-owner-fixture.wav',wav.length),'X-Audio-Filename':'synthetic-owner-fixture.wav','X-Audio-Mime-Type':'audio/wav','X-Audio-Storage-Consent-Sha256':consentDigest},body:altered});
  assert.equal(rejected.status,403);
  const upload = await request(base, '/api/v1/music/audio/assets', { method: 'POST', headers: { ...ownerHeaders, 'content-type': 'application/octet-stream', 'X-Audio-Storage-Consent-Sha256':consentDigest,'Idempotency-Key': 'owner-audio-upload-001', 'X-Project-ID': 'owner_music_fixture', 'X-Audio-Version-ID': 'owner_audio_v1', 'X-Expected-Revision': String(revision), ...storageConsentHeaders('owner_music_fixture', 'owner_audio_v1', 'synthetic-owner-fixture.wav', wav.length), 'X-Audio-Filename': 'synthetic-owner-fixture.wav', 'X-Audio-Mime-Type': 'audio/wav' }, body: wav });
  assert.equal(upload.status, 201); revision = upload.data.revision;
  const budget = { inputTokens: 1200, outputTokens: 4096, maxCostUsd: 0.001 };
  const common = { projectId: 'owner_music_fixture', audioVersionId: 'owner_audio_v1', assetId: upload.data.asset.id, mode: 'direct_astra', modelId: Audio.MODEL_ID, externalAudioConsent: true, paidCallConsent: true, consentVersion: 'audio-third-party/1', budget, consentReceipt: providerConsentReceipt({ projectId: 'owner_music_fixture', audioVersionId: 'owner_audio_v1', assetId: upload.data.asset.id, sourceSha256: upload.data.asset.sourceSha256, budget }), expectedRevision: revision };
  r = await request(base, '/api/v1/music/audio/analyses', { method: 'POST', headers: { ...ownerHeaders, 'content-type': 'application/json', 'Idempotency-Key': 'owner-invalid-consent-001' }, body: JSON.stringify({ ...common, operationId: 'ownerop_invalid_consent', consentReceipt: { ...common.consentReceipt, externalConfirmedAt: 'not-a-date' } }) });
  assert.equal(r.status, 403); assert.equal(r.data.error, 'provider_consent_required', 'invalid dates must fail closed instead of NaN bypass');
  r = await request(base, '/api/v1/music/audio/analyses', { method: 'POST', headers: { ...ownerHeaders, 'content-type': 'application/json', 'Idempotency-Key': 'owner-stale-consent-001' }, body: JSON.stringify({ ...common, operationId: 'ownerop_stale_consent', consentReceipt: { ...common.consentReceipt, externalConfirmedAt: new Date(Date.now() - 10 * 60 * 1000).toISOString() } }) });
  assert.equal(r.status, 403); assert.equal(r.data.error, 'provider_consent_required');
  r = await request(base, '/api/v1/music/audio/analyses', { method: 'POST', headers: { ...ownerHeaders, 'content-type': 'application/json', 'Idempotency-Key': 'owner-wrong-checksum-consent-001' }, body: JSON.stringify({ ...common, operationId: 'ownerop_wrong_checksum', consentReceipt: { ...common.consentReceipt, sourceSha256: 'f'.repeat(64) } }) });
  assert.equal(r.status, 403); assert.equal(r.data.error, 'provider_consent_required', 'provider consent must bind the exact immutable asset checksum');
  r = await request(base, '/api/v1/music/audio/analyses', { method: 'POST', headers: { ...ownerHeaders, 'content-type': 'application/json', 'Idempotency-Key': 'owner-changed-budget-consent-001' }, body: JSON.stringify({ ...common, operationId: 'ownerop_changed_budget', budget: { ...budget, maxCostUsd: 2 } }) });
  assert.equal(r.status, 403); assert.equal(r.data.error, 'provider_consent_required', 'changing the budget invalidates the paid-call consent');
  r = await request(base, '/api/v1/music/audio/analyses', { method: 'POST', headers: { ...ownerHeaders, 'content-type': 'application/json', 'Idempotency-Key': 'owner-low-cost-budget-001' }, body: JSON.stringify({ ...common, operationId: 'ownerop_low_cost_budget' }) });
  assert.equal(r.status, 422); assert.equal(r.data.error, 'budget_exceeded', 'input, maximum output and current dated price must fit the approved budget before dispatch');
  for (const [label, budget] of [['input', { inputTokens: 511, outputTokens: 4096, maxCostUsd: 1 }], ['output', { inputTokens: 1200, outputTokens: 4095, maxCostUsd: 1 }]]) {
    const receipt = { ...common.consentReceipt, budget };
    r = await request(base, '/api/v1/music/audio/analyses', { method: 'POST', headers: { ...ownerHeaders, 'content-type': 'application/json', 'Idempotency-Key': `owner-low-${label}-tokens-001` }, body: JSON.stringify({ ...common, operationId: `ownerop_low_${label}_tokens`, budget, consentReceipt: receipt }) });
    assert.equal(r.status, 422); assert.equal(r.data.error, 'budget_exceeded', `${label} token ceiling must be reserved before dispatch`);
  }
  const operations = await request(base, '/api/v1/music/audio/analyses?projectId=owner_music_fixture', { headers: ownerHeaders }); assert.equal(operations.status, 200); assert.equal(operations.data.operations.length, 0, 'blocked consent must not create an operation or call a provider');
  const serviceDenied = await request(base, '/api/v1/music/audio/capabilities', { headers: { authorization: 'Bearer service-test-only-token' } }); assert.equal(serviceDenied.status, 403, 'service identity without audio scope cannot inspect audio capabilities');
  return { invalidConsentAt: r.data.error, staleConsent: true, providerCalls: 0, scopedServiceDenied: true };
}

async function main() {
  try {
    const pure = await pureContractTests();
    const adapter = await adapterMockTests();
    const gateway = await gatewayTests();
    const consent = await ownerConsentTests();
    console.log('AUDIO_INTELLIGENCE_TEST_PASS');
    console.log(JSON.stringify({ pure, adapter, gateway, consent }, null, 2));
  } finally { await stop(); fs.rmSync(root, { recursive: true, force: true }); }
}
main().catch(e => { console.error(e.stack || e); process.exitCode = 1; });
