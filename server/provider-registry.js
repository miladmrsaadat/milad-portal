'use strict';

const REGISTRY_SCHEMA_ID = 'portal-astra-provider-model-registry/1';
const REGISTRY_REVISION = '2026-12-16.1';
const RATE_CARD_REVISION = 'openai-gpt-6.3-astra-rates/2026-12-16';
const CHECKED_AT = '2026-12-16';
const ASTRA_MODEL_ID = 'gpt-6.3-astra';
const STATUS_VOCABULARY = Object.freeze({
  runtime: Object.freeze(['configured', 'mock', 'live', 'blocked', 'stale', 'unknown']),
  lifecycle: Object.freeze(['current', 'current_alias', 'deprecated', 'retired', 'unknown']),
  evidence: Object.freeze(['documented', 'observed', 'documented_only', 'unknown']),
});
const EFFECTIVE_MODEL_SOURCE_VOCABULARY = Object.freeze(['observed_response', 'documented_redirect']);

// Public documentation only. These are published rates, not an entitlement,
// account check, runtime observation, or guarantee of actual billed cost.
const CATALOG = Object.freeze({
  schemaId: REGISTRY_SCHEMA_ID,
  revision: REGISTRY_REVISION,
  checkedAt: CHECKED_AT,
  statusVocabulary: STATUS_VOCABULARY,
  effectiveModelSourceVocabulary: EFFECTIVE_MODEL_SOURCE_VOCABULARY,
  models: Object.freeze({
    [ASTRA_MODEL_ID]: Object.freeze({
      provider: 'openai',
      requestedModelId: ASTRA_MODEL_ID,
      modelIdKind: 'named_model_id',
      aliases: Object.freeze([]),
      effectiveModelId: null,
      effectiveModelSource: null,
      lifecycleStatus: 'current',
      runtimeStatus: 'blocked',
      configurationStatus: 'unknown',
      evidenceStatus: 'documented',
      supports: Object.freeze({
        inputModalities: Object.freeze(['text', 'image', 'audio']),
        outputModalities: Object.freeze(['text']),
        nativeAudioUnderstanding: true,
      }),
      rateCard: Object.freeze({
        revision: RATE_CARD_REVISION,
        priceUnit: 'USD per 1,000,000 tokens',
        currency: 'USD',
        effectiveFrom: CHECKED_AT,
        checkedAt: CHECKED_AT,
        sourceUrl: 'https://developers.openai.com/api/docs/models/gpt-6.3-astra',
        pricingSourceUrl: 'https://developers.openai.com/api/docs/pricing',
        rates: Object.freeze({
          shortContext: Object.freeze({
            inputUsdPerMillionTokens: 8,
            cachedInputUsdPerMillionTokens: 0.4,
            cacheWrite30mUsdPerMillionTokens: 10,
            cacheWrite12hUsdPerMillionTokens: 20,
            outputUsdPerMillionTokens: 40,
            contextRule: 'Standard processing rates for up to 272,000 input tokens.',
          }),
          longContext: Object.freeze({
            appliesWhenInputTokensExceed: 272000,
            appliesTo: 'entire_request',
            inputUsdPerMillionTokens: 16,
            cachedInputUsdPerMillionTokens: 0.8,
            cacheWrite30mUsdPerMillionTokens: 20,
            cacheWrite12hUsdPerMillionTokens: 40,
            outputUsdPerMillionTokens: 60,
          }),
          processingTiers: Object.freeze({
            standard: 'Rates above are Standard processing rates. Batch is half Standard; Fast is twice Standard. See official pricing source.',
          }),
        }),
        evidenceStatus: 'documented_only',
      }),
      sourceUrl: 'https://developers.openai.com/api/docs/models/gpt-6.3-astra',
      checkedAt: CHECKED_AT,
    }),
    'chat-latest': Object.freeze({
      provider: 'openai',
      requestedModelId: 'chat-latest',
      modelIdKind: 'moving_alias',
      aliases: Object.freeze([]),
      effectiveModelId: null,
      effectiveModelSource: null,
      lifecycleStatus: 'current_alias',
      runtimeStatus: 'blocked',
      configurationStatus: 'unknown',
      evidenceStatus: 'documented',
      supports: Object.freeze({
        inputModalities: Object.freeze(['text', 'image']),
        outputModalities: Object.freeze(['text']),
        nativeAudioUnderstanding: false,
      }),
      rateCard: null,
      sourceUrl: 'https://developers.openai.com/api/docs/models/chat-latest',
      checkedAt: CHECKED_AT,
    }),
  }),
});

function resolveRequestedModel(provider, requestedModelId) {
  if (typeof provider !== 'string' || typeof requestedModelId !== 'string') return null;
  const model = CATALOG.models[requestedModelId];
  if (!model || model.provider !== provider || model.modelIdKind === 'moving_alias') return null;
  return model;
}

function rateCardAppliesOnDate(rateCard, date) {
  if (!rateCard || typeof rateCard.effectiveFrom !== 'string' || typeof date !== 'string') return false;
  const day = /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : null;
  const start = /^\d{4}-\d{2}-\d{2}$/.test(rateCard.effectiveFrom) ? rateCard.effectiveFrom : null;
  const end = rateCard.validThrough == null ? null : (/^\d{4}-\d{2}-\d{2}$/.test(rateCard.validThrough) ? rateCard.validThrough : undefined);
  if (!day || !start || end === undefined || day < start || (end && day > end)) return false;
  return true;
}

function getRateCard(provider, requestedModelId, date = CHECKED_AT) {
  const model = resolveRequestedModel(provider, requestedModelId);
  if (!model?.rateCard || !rateCardAppliesOnDate(model.rateCard, date)) return null;
  return model.rateCard;
}

module.exports = {
  ASTRA_MODEL_ID,
  CATALOG,
  RATE_CARD_REVISION,
  REGISTRY_REVISION,
  REGISTRY_SCHEMA_ID,
  getRateCard,
  rateCardAppliesOnDate,
  resolveRequestedModel,
};
