'use strict';

const crypto = require('crypto');

const MIB = 1024 * 1024;
const MODEL_ID = 'gpt-6.3-astra';
const RESULT_SCHEMA = 'milad-astra-audio/1';
const LIMITS = Object.freeze({
  uploadBytes: 100 * MIB,
  inlineBytes: 50 * MIB,
  decodedBytesPerRequest: 64 * MIB,
  secondsPerFile: 20 * 60,
  maxOutputTokens: 4096,
  defaultSegmentSeconds: 15 * 60,
  maxSegmentsPerAnalysis: 24,
});
const CONTAINERS = Object.freeze({
  wav: { extensions: ['.wav', '.wave'], mime: ['audio/wav', 'audio/x-wav', 'audio/vnd.wave'] },
  mp3: { extensions: ['.mp3'], mime: ['audio/mpeg', 'audio/mp3'] },
  flac: { extensions: ['.flac'], mime: ['audio/flac', 'audio/x-flac'] },
  ogg: { extensions: ['.ogg', '.oga', '.opus'], mime: ['audio/ogg', 'audio/opus'] },
  m4a: { extensions: ['.m4a', '.mp4'], mime: ['audio/mp4', 'audio/x-m4a'] },
  webm: { extensions: ['.webm'], mime: ['audio/webm'] },
});

function fail(code, message, status = 422, details = {}) {
  const e = new Error(message);
  e.code = code;
  e.status = status;
  e.details = details;
  return e;
}

function checksum(buffer) {
  return crypto.createHash('sha256').update(buffer).digest('hex');
}

function sniffContainer(buffer) {
  if (!Buffer.isBuffer(buffer)) buffer = Buffer.from(buffer || []);
  if (buffer.length >= 12 && buffer.toString('ascii', 0, 4) === 'RIFF' && buffer.toString('ascii', 8, 12) === 'WAVE') return 'wav';
  if (buffer.length >= 4 && buffer.toString('ascii', 0, 4) === 'fLaC') return 'flac';
  if (buffer.length >= 4 && buffer.toString('ascii', 0, 4) === 'OggS') return 'ogg';
  if (buffer.length >= 12 && buffer.toString('ascii', 4, 8) === 'ftyp') return 'm4a';
  if (buffer.length >= 4 && buffer[0] === 0x1a && buffer[1] === 0x45 && buffer[2] === 0xdf && buffer[3] === 0xa3) return 'webm';
  let offset = buffer.subarray(0, 3).toString('ascii') === 'ID3' ? 10 : 0;
  for (; offset < Math.min(buffer.length - 1, 65536); offset++) {
    if (buffer[offset] === 0xff && (buffer[offset + 1] & 0xe0) === 0xe0) return 'mp3';
  }
  return null;
}

function validateUpload({ filename, mimeType, size, header }) {
  if (!Number.isSafeInteger(size) || size <= 0) throw fail('audio_missing', 'A non-empty audio file is required.', 422);
  if (size > LIMITS.uploadBytes) throw fail('audio_too_large', 'Audio file exceeds the 100 MiB upload limit.', 413, { maxBytes: LIMITS.uploadBytes });
  if (typeof filename !== 'string' || filename.length < 1 || filename.length > 255 || /[\\/\0]/.test(filename) || filename === '.' || filename === '..') throw fail('invalid_audio_filename', 'Audio filename is invalid.', 422);
  const ext = require('path').extname(filename).toLowerCase();
  const claimedMime = String(mimeType || '').toLowerCase().split(';')[0].trim();
  const actual = sniffContainer(Buffer.from(header || []));
  if (!actual || !CONTAINERS[actual]) throw fail('unsupported_audio_format', 'Audio container signature is unsupported.', 415);
  const rule = CONTAINERS[actual];
  if (!rule.extensions.includes(ext)) throw fail('audio_extension_mismatch', 'Filename extension does not match the detected audio container.', 415, { detectedContainer: actual });
  if (claimedMime && claimedMime !== 'application/octet-stream' && !rule.mime.includes(claimedMime)) throw fail('audio_mime_mismatch', 'Declared MIME type does not match the detected audio container.', 415, { detectedContainer: actual });
  return { container: actual, filename, mimeType: rule.mime[0], size };
}

function planSegments({ durationSec, sampleRate, channels, bytesPerSample = 4, targetSeconds = LIMITS.defaultSegmentSeconds, decodedByteLimit = LIMITS.decodedBytesPerRequest }) {
  if (!Number.isFinite(durationSec) || durationSec <= 0 || durationSec > 6 * 60 * 60) throw fail('invalid_audio_duration', 'Duration must be greater than zero and no more than six hours.', 422);
  if (!Number.isInteger(sampleRate) || sampleRate < 8000 || sampleRate > 192000) throw fail('invalid_sample_rate', 'Sample rate is missing or outside the accepted range.', 422);
  if (!Number.isInteger(channels) || channels < 1 || channels > 8) throw fail('invalid_channel_count', 'Channel count must be between 1 and 8.', 422);
  if (![2, 4].includes(bytesPerSample)) throw fail('invalid_sample_width', 'Sample width must be 16-bit or 32-bit.', 422);
  const bytesPerSecond = sampleRate * channels * bytesPerSample;
  const maxByDecodedBytes = Math.floor(decodedByteLimit / bytesPerSecond);
  const chunkSeconds = Math.min(LIMITS.secondsPerFile, targetSeconds, maxByDecodedBytes);
  if (chunkSeconds < 1) throw fail('decoded_audio_limit', 'One second of decoded audio exceeds the per-request limit.', 413);
  const count = Math.ceil(durationSec / chunkSeconds);
  if (count > LIMITS.maxSegmentsPerAnalysis) throw fail('too_many_audio_segments', 'Recording needs too many segments for one analysis.', 413, { maxSegments: LIMITS.maxSegmentsPerAnalysis });
  const segments = [];
  for (let index = 0; index < count; index++) {
    const offsetSec = index * chunkSeconds;
    const endSec = Math.min(durationSec, offsetSec + chunkSeconds);
    segments.push({ index, offsetSec, durationSec: endSec - offsetSec, endSec, estimatedDecodedBytes: Math.ceil((endSec - offsetSec) * bytesPerSecond) });
  }
  return segments;
}

function estimateInputTokens(durationSec) {
  if (!Number.isFinite(durationSec) || durationSec <= 0) throw fail('invalid_audio_duration', 'A valid audio duration is required for an estimate.', 422);
  return Math.ceil((durationSec / 60) * 1200);
}

function estimateInputCostUsd(durationSec) {
  const tokens = estimateInputTokens(durationSec);
  return { inputTokens: tokens, estimatedUsd: Math.round((tokens * 8 / 1_000_000) * 10000) / 10000, rateUsdPerMillionInputTokens: 8, rateSource: 'OpenAI GPT-6.3 Astra announcement, checked 2026-12-16; estimate excludes output tokens and account-specific adjustments.' };
}

function responsesRequestWasUsed(outcome = {}) {
  return outcome.inferenceRequested === true || ['unknown_after_request', 'provider_response_received'].includes(outcome.outcome) || typeof outcome.providerResponseId === 'string';
}

function buildNativeResponsesPayload({ fileId, prompt, model = MODEL_ID }) {
  if (model !== MODEL_ID) throw fail('native_audio_model_unsupported', 'Native audio understanding is configured for GPT-6.3 Astra only.', 422, { supportedModel: MODEL_ID });
  if (typeof fileId !== 'string' || !/^[A-Za-z0-9_-]{1,200}$/.test(fileId)) throw fail('audio_file_id_required', 'A valid uploaded file ID is required for native input_audio.', 422);
  const instruction = typeof prompt === 'string' && prompt.trim()
    ? prompt.trim()
    : 'Listen to the supplied audio directly. Return JSON only. Separate measured results, audible observations, inferred causes and uncertain judgments. Never invent exact BPM, key, Iranian dastgah, instrument identity or measurements. Give timestamped findings with severity, confidence, evidence and a proposed correction.';
  return {
    model: MODEL_ID,
    max_output_tokens: LIMITS.maxOutputTokens,
    input: [{ role: 'user', content: [
      { type: 'input_text', text: instruction },
      { type: 'input_audio', file_id: fileId },
    ] }],
  };
}

function validateStructuredAnalysis(value, binding) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw fail('analysis_schema_invalid', 'Analysis result must be a JSON object.', 422);
  const requiredBinding = ['projectId', 'audioVersionId', 'assetId', 'sourceSha256', 'modelId'];
  for (const field of requiredBinding) {
    if (!binding || typeof binding[field] !== 'string' || value[field] !== binding[field]) throw fail('analysis_binding_mismatch', `Analysis result is not bound to the requested ${field}.`, 409, { field });
  }
  if (value.schemaVersion !== RESULT_SCHEMA) throw fail('analysis_schema_version_mismatch', 'Analysis result schema version is unsupported.', 422, { expected: RESULT_SCHEMA });
  if (!Number.isFinite(binding.durationSec) || binding.durationSec <= 0 || binding.durationSec > 6 * 60 * 60) throw fail('invalid_audio_duration', 'The bound source duration is invalid.', 422);
  if (!Array.isArray(value.findings) || value.findings.length > 300) throw fail('analysis_findings_invalid', 'findings must be an array of at most 300 entries.', 422);
  const types = new Set(['measured', 'audible', 'inferred', 'uncertain']);
  const severities = new Set(['low', 'medium', 'high']);
  const findings = value.findings.map((f, i) => {
    if (!f || typeof f !== 'object' || !types.has(f.kind) || !severities.has(f.severity) || !Number.isFinite(f.confidence) || f.confidence < 0 || f.confidence > 1 || !Number.isFinite(f.startSec) || !Number.isFinite(f.endSec) || f.startSec < 0 || f.endSec < f.startSec || f.endSec > binding.durationSec || typeof f.evidence !== 'string' || !f.evidence.trim() || f.evidence.length > 1000 || typeof f.text !== 'string' || !f.text.trim() || f.text.length > 1000 || (f.proposedCorrection != null && (typeof f.proposedCorrection !== 'string' || f.proposedCorrection.length > 1000))) {
      throw fail('analysis_finding_invalid', `findings[${i}] is invalid or has timestamps outside the audio.`, 422, { index: i });
    }
    return { kind: f.kind, startSec: f.startSec, endSec: f.endSec, severity: f.severity, confidence: f.confidence, evidence: f.evidence.trim(), text: f.text.trim(), proposedCorrection: f.proposedCorrection ? f.proposedCorrection.trim() : null };
  });
  if (typeof value.summary !== 'string' || value.summary.length > 3000) throw fail('analysis_summary_invalid', 'summary must be a string of at most 3000 characters.', 422);
  const measurements = value.measurements == null ? [] : value.measurements;
  if (!Array.isArray(measurements) || measurements.length > 100) throw fail('analysis_measurements_invalid', 'measurements must be an array of at most 100 entries.', 422);
  for (const [i, m] of measurements.entries()) {
    if (!m || typeof m.name !== 'string' || !m.name.trim() || m.name.length > 80 || (typeof m.value !== 'number' && typeof m.value !== 'string') || typeof m.unit !== 'string' || m.unit.length > 40 || typeof m.method !== 'string' || m.method.length > 200 || (m.evidence != null && (typeof m.evidence !== 'string' || m.evidence.length > 1000))) throw fail('analysis_measurement_invalid', `measurements[${i}] is invalid.`, 422, { index: i });
    if (typeof m.value === 'number' && !Number.isFinite(m.value)) throw fail('analysis_measurement_invalid', `measurements[${i}] must use a finite value.`, 422, { index: i });
  }
  return {
    schemaVersion: RESULT_SCHEMA,
    projectId: binding.projectId,
    audioVersionId: binding.audioVersionId,
    assetId: binding.assetId,
    sourceSha256: binding.sourceSha256,
    modelId: binding.modelId,
    summary: value.summary.trim(),
    measurements: measurements.map(m => ({ name: m.name.trim(), value: m.value, unit: m.unit, method: m.method, evidence: m.evidence || null })),
    findings,
  };
}

function buildMockResult(binding) {
  return {
    schemaVersion: RESULT_SCHEMA,
    projectId: binding.projectId,
    audioVersionId: binding.audioVersionId,
    assetId: binding.assetId,
    sourceSha256: binding.sourceSha256,
    modelId: 'mock-audio-fixture',
    summary: 'Mock only: no listening, inference, or musical analysis was performed.',
    measurements: [],
    findings: [],
    provenance: { kind: 'mock', transport: 'deterministic-test-provider' },
  };
}

function makeSmartCoverPlan({ analysis, correctionMethod = 'no_generation', preserve = [], approvedLyrics = null, stylePrompt = '', modelPreference = 'v6.1', mode = 'production_only' }) {
  const methods = new Set(['no_generation', 'local_processing', 'replace_section', 'full_cover']);
  if (!analysis || !['verified', 'mock'].includes(analysis.status)) throw fail('analysis_required', 'A saved analysis record is required before preparing ASTRA SMART COVER.', 409);
  if (!methods.has(correctionMethod)) throw fail('correction_method_invalid', 'A supported corrective method is required.', 422);
  if (!['production_only', 'full_songcraft'].includes(mode)) throw fail('workflow_mode_invalid', 'Existing Music Studio workflow mode must be preserved.', 422);
  if (typeof stylePrompt !== 'string' || stylePrompt.length > 999) throw fail('style_prompt_too_long', 'English style prompt must remain below 1,000 characters.', 422);
  if (modelPreference !== 'v6.1') throw fail('suno_model_unverified', 'Only the owner-configured v6.1 preference is represented; runtime entitlement and Standard/Max are unverified.', 422);
  if (!Array.isArray(preserve) || preserve.length > 40 || preserve.some(x => typeof x !== 'string' || x.length > 300)) throw fail('preservation_checklist_invalid', 'Preserve checklist is invalid.', 422);
  if (approvedLyrics != null && (typeof approvedLyrics !== 'string' || approvedLyrics.length > 30000)) throw fail('lyrics_invalid', 'Approved lyrics must be UTF-8 text within the size limit.', 422);
  return {
    workflow: 'ASTRA SMART COVER',
    schemaVersion: 'milad-astra-smart-cover/1',
    sourceAnalysisId: analysis.id || null,
    mode,
    stages: [
      { stage: 'A', status: analysis.status === 'verified' ? 'ready' : 'mock_only', action: 'Analyze original audio and approved production structure' },
      { stage: 'B', status: 'prepared', preserve: [...preserve], changePlan: 'Owner must review and approve the proposed changes.' },
      { stage: 'C', status: 'selected', method: correctionMethod },
      { stage: 'D', status: 'manual_required', action: 'Build the SUNO PRODUCTION HANDOFF v1.0 package; preserve approved source fields.' },
      { stage: 'E', status: 'blocked', maxGenerationRequests: 1, generationRequestsUsed: 0, reason: 'No Suno MCP tool schema or authorized production dispatcher is connected in this runtime.' },
      { stage: 'F', status: 'pending', action: 'Compare original and candidate with native audio understanding after an authorized provider result.' },
      { stage: 'G', status: 'pending', action: 'Keep every candidate; require explicit final-version selection.' },
    ],
    suno: { modelPreference, maxMode: 'not_verified', wild: false, stylePrompt, approvedLyrics, settings: 'Not Specified unless a live official tool capability supplies them.' },
    createdAt: new Date().toISOString(),
  };
}

function enforceSingleGeneration(operation) {
  if (!operation || operation.maxGenerationRequests !== 1 || !Number.isInteger(operation.generationRequestsUsed) || operation.generationRequestsUsed < 0) throw fail('generation_budget_invalid', 'Operation must define a one-request generation budget.', 422);
  if (operation.generationRequestsUsed >= 1) throw fail('generation_budget_exhausted', 'ASTRA SMART COVER allows no second generation request under its default budget.', 409);
  if (operation.dispatchAvailable !== true) throw fail('manual_required', 'No verified Suno MCP dispatcher is available; no generation request was sent.', 409);
  return true;
}

function capabilitySnapshot({ openAIKeyConfigured = false, livePolicyEnabled = false, sunoToolSchemaLoaded = false } = {}) {
  return {
    schemaVersion: 'milad-audio-capabilities/1',
    astra: {
      modelId: MODEL_ID,
      nativeAudio: true,
      configured: !!openAIKeyConfigured,
      executionEnabled: !!openAIKeyConfigured && !!livePolicyEnabled,
      status: openAIKeyConfigured && livePolicyEnabled ? 'configured_not_live_tested' : 'blocked_manual_required',
    },
    sunoMcp: {
      schemaLoaded: !!sunoToolSchemaLoaded,
      status: sunoToolSchemaLoaded ? 'schema_loaded_authorization_required' : 'blocked_manual_required',
      generationDispatchEnabled: false,
    },
    limits: { ...LIMITS },
    modes: ['direct_astra', 'manual_work_codex', 'hybrid_astra_suno_dsp'],
  };
}

module.exports = {
  CONTAINERS,
  LIMITS,
  MODEL_ID,
  RESULT_SCHEMA,
  buildMockResult,
  buildNativeResponsesPayload,
  capabilitySnapshot,
  checksum,
  enforceSingleGeneration,
  estimateInputCostUsd,
  estimateInputTokens,
  fail,
  makeSmartCoverPlan,
  planSegments,
  responsesRequestWasUsed,
  sniffContainer,
  validateStructuredAnalysis,
  validateUpload,
};
