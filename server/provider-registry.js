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

// Private text operations only. No fallback to a published or historical price.
// Monetary amounts are integer micro-USD. Rates are micro-USD per million tokens.
const digest = value => require('node:crypto').createHash('sha256').update(JSON.stringify(value)).digest('hex');
const positive = x => Number.isSafeInteger(x) && x > 0;
const canonicalTime = v => typeof v==='string' && Number.isFinite(Date.parse(v)) && new Date(v).toISOString()===v;
function textPolicy(provider, model, at=Date.now(), raw=process.env.MILAD_TEXT_POLICY) {
  try {
    const policy=JSON.parse(raw);
    const c=policy.cards[provider];
    const official=provider==='gpt'?['developers.openai.com','platform.openai.com','openai.com']:['ai.google.dev','cloud.google.com'];
    if(policy.schema!=='milad-text-policy/1'||!['gpt','gemini'].includes(provider)||c.model!==model||
      !/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,99}$/.test(model)||/(^|-)latest$/i.test(model)||
      ![c.revision,c.region,c.tier].every(x=>typeof x==='string'&&/^[\w.-]{1,60}$/.test(x))||
      c.currency!=='USD'||c.lifecycle!=='current'||c.entitled!==true||c.retentionApproved!==true||
      c.allInclusiveCeiling!==true||![policy.totalLimit,c.inputRate,c.outputRate,c.contextTokens,c.outputTokens].every(positive)||
      c.outputTokens>c.contextTokens||c.contextTokens>1e7||!Array.isArray(c.panels)||!c.panels.length||
      ![c.checkedAt,c.start,c.end].every(canonicalTime)||Date.parse(c.checkedAt)>at||
      at-Date.parse(c.checkedAt)>7*86400000||Date.parse(c.start)>at||Date.parse(c.end)<=at)return null;
    const url=new URL(c.source);
    if(url.protocol!=='https:'||!official.includes(url.hostname)||url.search||url.hash||url.username||url.password||url.port)return null;
    const estimate=ceiling(c,c.contextTokens,c.outputTokens);
    if(!positive(estimate)||estimate>policy.totalLimit)return null;
    return {revision:c.revision,region:c.region,tier:c.tier,expiresAt:c.end,start:c.start,checkedAt:c.checkedAt,
      source:c.source,panels:c.panels,policyHash:digest([provider,c,policy.totalLimit]),estimate,totalLimit:policy.totalLimit,
      outputTokens:c.outputTokens,contextTokens:c.contextTokens,inputRate:c.inputRate,outputRate:c.outputRate};
  }catch{return null}
}
function ceiling(c,input,output){
  return Number((BigInt(input)*BigInt(c.inputRate)+BigInt(output)*BigInt(c.outputRate)+999999n)/1000000n);
}
function held(entries){
  return entries.reduce((sum,e)=>sum+(e.reservation?.estimate||0),0);
}
function reserve(entries,record,policy,input) {
  if(!policy||record.policyHash!==policy.policyHash||input.policyHash!==record.policyHash||
     !policy.panels.includes(record.panel)||input.maxMicroUSD!==policy.estimate||
     Buffer.byteLength(record.text,'utf8')+policy.outputTokens+512>policy.contextTokens||
     held(entries)+policy.estimate>policy.totalLimit)return false;
  record.reservation={...policy,actualMicroUSD:null,currency:'USD',state:'reserved'};
  return true;
}
function usageReceipt(record,data) {
  const gpt=record.provider==='gpt',u=gpt?data.usage:data.usageMetadata;
  // OpenAI output_tokens already includes reasoning. Gemini reports thoughts separately.
  const input=gpt?u?.input_tokens:u?.promptTokenCount;
  const output=gpt?u?.output_tokens:u?.candidatesTokenCount;
  const extra=gpt?0:u?.thoughtsTokenCount??0;
  const total=gpt?u?.total_tokens:u?.totalTokenCount;
  const policy=record.reservation;
  if(!policy||![input,output,extra,total].every(n=>Number.isSafeInteger(n)&&n>=0)||
    !input||!output||input+output+extra!==total||input>policy.contextTokens||output+extra>policy.outputTokens)return null;
  return {input,output:output+extra,total,usageCeiling:ceiling(policy,input,output+extra)};
}
// Only explicitly reusable public tool/system prefixes may enter this memory cache.
function prefixCache(now=Date.now){
  const values=new Map();
  function key(ctx){
    const fields=['tenant','session','provider','model','revision','retention'];
    if(ctx?.visibility!=='public-system'||ctx.reuse!==true||
       fields.some(f=>typeof ctx[f]!=='string'||!ctx[f].trim()))return null;
    return digest(fields.map(f=>ctx[f]));
  }
  return {
    set(ctx,prefix,ttl){
      const k=key(ctx);
      if(!k||!positive(ttl)||ttl>300000||typeof prefix!=='string'||!prefix||prefix.length>8192)return false;
      if(values.size>=128)values.delete(values.keys().next().value);
      values.set(k,{prefix,end:now()+ttl});return true;
    },
    get(ctx){
      const k=key(ctx),v=values.get(k);
      if(!v||v.end<=now()){values.delete(k);return null}
      return v.prefix;
    },
    clear(){values.clear()}
  };
}
module.exports.text={textPolicy,reserve,held,usageReceipt,prefixCache};
