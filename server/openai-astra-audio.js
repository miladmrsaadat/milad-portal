'use strict';

const fs = require('fs');
const { buildNativeResponsesPayload, validateStructuredAnalysis, estimateTotalCostUsd, fail } = require('./audio-intelligence');

const API_BASE = 'https://api.openai.com/v1';

function findOutputText(response) {
  for (const item of response?.output || []) {
    for (const part of item?.content || []) {
      if (part?.type === 'output_text' && typeof part.text === 'string') return part.text;
    }
  }
  throw fail('astra_output_missing', 'The provider returned no structured text output.', 502);
}

function analysisPrompt(binding) {
  return [
    'Listen directly to the supplied audio using native audio understanding. Do not analyze a transcript alone.',
    'Return one JSON object only with schemaVersion, projectId, audioVersionId, assetId, sourceSha256, modelId, summary, measurements, findings.',
    `Bind the response exactly to schemaVersion=milad-astra-audio/1, projectId=${binding.projectId}, audioVersionId=${binding.audioVersionId}, assetId=${binding.assetId}, sourceSha256=${binding.sourceSha256}, modelId=gpt-6.3-astra.`,
    'Classify each finding kind as measured, audible, inferred, or uncertain. Include startSec, endSec, severity (low/medium/high), confidence (0..1), evidence and proposedCorrection. Keep measurements empty unless independently measured and name the method and units.',
    'Do not invent exact BPM, musical key, Iranian dastgah, instrument identity, timestamps, pronunciation defects, or technical measurements. Mark uncertain when evidence is ambiguous. Return no lyrics transcript unless the audio clearly supports it.',
  ].join('\n');
}

async function runAstraAudioAnalysis({ apiKey, filePath, mimeType, filename, binding, fetchImpl = globalThis.fetch, signal = AbortSignal.timeout(90000) }) {
  if (typeof apiKey !== 'string' || apiKey.length < 10) throw fail('provider_not_configured', 'Dedicated server-side Astra API credentials are not configured.', 503);
  if (typeof fetchImpl !== 'function') throw fail('fetch_unavailable', 'The server runtime does not provide fetch().', 503);
  if (!binding || !binding.projectId || !binding.audioVersionId || !binding.assetId || !/^[a-f0-9]{64}$/.test(binding.sourceSha256 || '') || binding.modelId !== 'gpt-6.3-astra') throw fail('analysis_binding_invalid', 'The server-side analysis binding is incomplete.', 422);
  const bytes = fs.readFileSync(filePath);
  if (!bytes.length) throw fail('audio_missing', 'Audio asset is empty.', 422);
  if (bytes.length > 100 * 1024 * 1024) throw fail('audio_too_large', 'Audio asset exceeds the upload size limit.', 413);

  let remoteFileId = null;
  let providerResponseId = null;
  let analysis = null;
  let fileUploadRequested = false;
  let inferenceRequested = false;
  let responsesResponseReceived = false;
  let cleanupComplete = null;
  let failure = null;
  try {
    const form = new FormData();
    form.set('purpose', 'user_data');
    form.set('file', new Blob([bytes], { type: mimeType || 'application/octet-stream' }), filename || 'audio-upload');
    fileUploadRequested = true;
    const uploaded = await fetchImpl(`${API_BASE}/files`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${apiKey}` },
      body: form,
      signal,
    });
    if (!uploaded.ok) {
      const e = fail('astra_file_upload_failed', 'OpenAI rejected the authorized audio upload.', 502, { providerStatus: uploaded.status, retryAllowed: false });
      e.externalRequestStarted = true;
      throw e;
    }
    let fileReceipt;
    try { fileReceipt = await uploaded.json(); }
    catch (_) { throw fail('astra_file_receipt_invalid', 'OpenAI file upload returned an unreadable receipt; remote cleanup cannot be confirmed.', 502, { retryAllowed: false }); }
    if (typeof fileReceipt?.id !== 'string' || !/^file-[A-Za-z0-9_-]+$/.test(fileReceipt.id)) {
      const e = fail('astra_file_receipt_invalid', 'OpenAI returned an invalid file receipt.', 502, { retryAllowed: false });
      e.externalRequestStarted = true;
      throw e;
    }
    remoteFileId = fileReceipt.id;

    const payload = buildNativeResponsesPayload({ fileId: remoteFileId, prompt: analysisPrompt(binding) });
    inferenceRequested = true;
    const response = await fetchImpl(`${API_BASE}/responses`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal,
    });
    responsesResponseReceived = true;
    if (!response.ok) {
      const e = fail('astra_analysis_failed', 'OpenAI Responses API did not return a successful analysis.', 502, { providerStatus: response.status, retryAllowed: false, outcome: 'provider_response_received' });
      e.externalRequestStarted = true;
      throw e;
    }
    const responseBody = await response.json();
    providerResponseId = typeof responseBody.id === 'string' ? responseBody.id : null;
    const observedModelId = typeof responseBody.model === 'string' && responseBody.model.trim() ? responseBody.model : null;
    const usage = responseBody.usage && typeof responseBody.usage === 'object' ? {
      inputTokens: Number.isInteger(responseBody.usage.input_tokens) ? responseBody.usage.input_tokens : null,
      outputTokens: Number.isInteger(responseBody.usage.output_tokens) ? responseBody.usage.output_tokens : null,
    } : null;
    const text = findOutputText(responseBody);
    let parsed;
    try { parsed = JSON.parse(text); } catch (_) { throw fail('astra_output_invalid_json', 'Astra output was not valid JSON; the operation is retained for review and will not be retried automatically.', 502, { retryAllowed: false, providerResponseId }); }
    const rateDate = new Date().toISOString().slice(0, 10);
    const actualUsageCost = usage && Number.isInteger(usage.inputTokens) && Number.isInteger(usage.outputTokens)
      ? estimateTotalCostUsd({ inputTokens: usage.inputTokens, outputTokens: usage.outputTokens, durationSec: binding.durationSec, rateDate })
      : null;
    analysis = validateStructuredAnalysis(parsed, binding, {
      provider: 'openai-responses',
      effectiveModelId: observedModelId,
      effectiveModelSource: observedModelId ? 'observed_response' : null,
      providerResponseId,
      runtimeStatus: 'live',
      usage,
    });
    analysis.actualUsageCost = actualUsageCost ? { ...actualUsageCost, status: 'estimated_from_provider_usage' } : { status: 'unknown_provider_usage_missing', estimatedTotalCostUsd: null };
  } catch (e) {
    failure = e;
    if (fileUploadRequested && !remoteFileId && typeof failure === 'object') {
      failure.outcome = 'unknown_after_upload';
      failure.remoteCleanupComplete = null;
      failure.retryAllowed = false;
    }
  } finally {
    if (remoteFileId) {
      try {
        const deleted = await fetchImpl(`${API_BASE}/files/${encodeURIComponent(remoteFileId)}`, {
          method: 'DELETE',
          headers: { Authorization: `Bearer ${apiKey}` },
          signal: AbortSignal.timeout(15000),
        });
        cleanupComplete = deleted.ok || deleted.status === 404;
      } catch (_) { cleanupComplete = false; }
    }
  }
  if (failure) {
    if (cleanupComplete === false) {
      const e = fail('astra_remote_file_cleanup_failed', 'Provider file deletion failed; the analysis is not accepted as verified and needs manual privacy review.', 502, { retryAllowed: false, providerErrorCode: failure.code || 'provider_error' });
      e.outcome = responsesResponseReceived ? 'provider_response_received' : inferenceRequested ? 'unknown_after_request' : fileUploadRequested ? 'unknown_after_upload' : 'not_started';
      e.inferenceRequested = inferenceRequested; e.providerResponseId = providerResponseId; e.remoteFileId = remoteFileId; e.remoteCleanupComplete = false; e.retryAllowed = false;
      throw e;
    }
    if (typeof failure === 'object') {
    if (inferenceRequested) failure.outcome = responsesResponseReceived ? 'provider_response_received' : 'unknown_after_request';
      failure.providerResponseId = failure.providerResponseId || providerResponseId;
      failure.remoteFileId = failure.remoteFileId || remoteFileId;
      failure.remoteCleanupComplete = cleanupComplete;
      failure.inferenceRequested = inferenceRequested;
      failure.retryAllowed = false;
    }
    throw failure;
  }
  if (cleanupComplete === false) {
    const e = fail('astra_remote_file_cleanup_failed', 'Provider file deletion failed; the analysis is not accepted as verified and needs manual privacy review.', 502, { retryAllowed: false });
    e.outcome = responsesResponseReceived ? 'provider_response_received' : inferenceRequested ? 'unknown_after_request' : 'not_started';
    e.inferenceRequested = inferenceRequested; e.providerResponseId = providerResponseId; e.remoteFileId = remoteFileId; e.remoteCleanupComplete = false; e.retryAllowed = false;
    throw e;
  }
  return { analysis, providerResponseId, remoteFileId, cleanupComplete, nativeInputType: 'input_audio', inferenceRequested };
}

module.exports = { API_BASE, analysisPrompt, findOutputText, runAstraAudioAnalysis };
