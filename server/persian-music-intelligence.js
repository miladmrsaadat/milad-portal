'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const SCHEMA_VERSION = 'milad-persian-music-intelligence/1';
const V01_SCHEMA = 'miladsuno.persian-intelligence.v0.1';
const CATALOG_PATH = path.join(__dirname, 'data', 'persian-music-knowledge-v0.1.json');
const CATALOG_RAW = fs.readFileSync(CATALOG_PATH);
const CATALOG = JSON.parse(CATALOG_RAW.toString('utf8'));
const CATALOG_SHA256 = crypto.createHash('sha256').update(CATALOG_RAW).digest('hex');
const MAX_LEGACY_BYTES = 1024 * 1024;
const WORKFLOWS = Object.freeze(['full_songcraft', 'production_only']);
const RIGHTS = Object.freeze(['not_applicable', 'authorized', 'pending', 'unknown']);

function fail(code, message, status = 422, details = {}) {
  const e = new Error(message); e.code = code; e.status = status; e.details = details; return e;
}
function validId(value) { return typeof value === 'string' && /^[A-Za-z0-9][A-Za-z0-9_-]{0,79}$/.test(value); }
function str(value, name, max, optional = true) {
  if (value == null && optional) return '';
  if (typeof value !== 'string' || value.length > max) throw fail('pimi_invalid_field', `${name} must be a string of at most ${max} UTF-16 code units.`);
  return value;
}
function unicodeLength(value) { return Array.from(String(value || '')).length; }
function catalogSnapshot() {
  return { schemaVersion: SCHEMA_VERSION, sourceSchema: V01_SCHEMA, version: CATALOG.version, status: CATALOG.status, sourceArtifact: 'persian-music/derived/knowledge.json (verbatim extracted source)', sourceSha256: CATALOG_SHA256, styles: CATALOG.styles, sections: CATALOG.sections, criteria: CATALOG.criteria };
}
function validatePreflight(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw fail('pimi_invalid_request', 'Preflight must be a JSON object.');
  const projectId = input.projectId;
  if (!validId(projectId)) throw fail('pimi_project_required', 'projectId must be a stable canonical project ID.');
  const workflow = input.workflow || 'full_songcraft';
  if (!WORKFLOWS.includes(workflow)) throw fail('pimi_workflow_invalid', 'workflow must be full_songcraft or production_only.');
  const styleId = input.styleId == null ? null : Number(input.styleId);
  if (styleId != null && (!Number.isInteger(styleId) || !CATALOG.styles.some(item => item.id === styleId))) throw fail('pimi_style_invalid', 'styleId must identify one of the 16 catalog styles.');
  const stylePrompt = str(input.stylePrompt || '', 'stylePrompt', 12000);
  const stylePromptLength = unicodeLength(stylePrompt);
  if (stylePromptLength >= 1000) throw fail('pimi_style_prompt_too_long', 'Style prompt must be fewer than 1000 Unicode code points.', 422, { unicodeLength: stylePromptLength, maximumExclusive: 1000 });
  const lyrics = str(input.approvedLyrics == null ? '' : input.approvedLyrics, 'approvedLyrics', 30000);
  const title = str(input.title || '', 'title', 200);
  const genreFamily = str(input.genreFamily || '', 'genreFamily', 120);
  const form = str(input.form || '', 'form', 120);
  const dastgah = str(input.dastgah || '', 'dastgah', 120);
  const avaz = str(input.avaz || '', 'avaz', 120);
  const region = str(input.region || '', 'region', 120);
  const language = str(input.language || 'fa', 'language', 80);
  const meter = str(input.meter || '', 'meter', 80);
  const tempo = input.tempo == null || input.tempo === '' ? null : Number(input.tempo);
  if (tempo != null && (!Number.isFinite(tempo) || tempo < 20 || tempo > 300)) throw fail('pimi_tempo_invalid', 'tempo must be between 20 and 300 BPM or null.');
  const vocalStyle = str(input.vocalStyle || '', 'vocalStyle', 160);
  const arrangement = str(input.arrangement || '', 'arrangement', 12000);
  const energyArc = str(input.energyArc || '', 'energyArc', 4000);
  const mode = input.mode || workflow;
  if (!WORKFLOWS.includes(mode)) throw fail('pimi_mode_invalid', 'mode must be full_songcraft or production_only.');
  const referenceRights = input.referenceRights == null ? [] : input.referenceRights;
  if (!Array.isArray(referenceRights) || referenceRights.length > 20) throw fail('pimi_references_invalid', 'referenceRights must contain at most 20 entries.');
  const references = referenceRights.map((r, i) => {
    if (!r || typeof r !== 'object' || Array.isArray(r)) throw fail('pimi_reference_invalid', `referenceRights[${i}] must be an object.`);
    const name = str(r.name || '', `referenceRights[${i}].name`, 240);
    const url = str(r.url || '', `referenceRights[${i}].url`, 2000);
    const rights = r.rights || 'unknown';
    if (!RIGHTS.includes(rights)) throw fail('pimi_reference_rights_invalid', `referenceRights[${i}].rights is unsupported.`);
    const authorized = r.authorized === true;
    return { name, url, rights, authorized, provenance: str(r.provenance || '', `referenceRights[${i}].provenance`, 500) };
  });
  const manualChecks = input.manualChecks == null ? [] : input.manualChecks;
  if (!Array.isArray(manualChecks) || manualChecks.length > 32 || manualChecks.some(c => !c || typeof c.label !== 'string' || c.label.length > 200 || typeof c.checked !== 'boolean')) throw fail('pimi_manual_checks_invalid', 'manualChecks must contain labeled boolean checks.');
  const instrumentRoles = input.instrumentRoles == null ? [] : input.instrumentRoles;
  if (!Array.isArray(instrumentRoles) || instrumentRoles.length > 32 || instrumentRoles.some(x => typeof x !== 'string' || x.length > 200)) throw fail('pimi_instruments_invalid', 'instrumentRoles must contain short strings.');
  const expectedRevision = input.expectedRevision;
  if (!Number.isInteger(expectedRevision) || expectedRevision < 0) throw fail('pimi_revision_required', 'expectedRevision must be a non-negative integer.', 409);
  const audioVersionId = input.audioVersionId == null || input.audioVersionId === '' ? null : input.audioVersionId;
  if (audioVersionId != null && !validId(audioVersionId)) throw fail('pimi_audio_version_invalid', 'audioVersionId is invalid.');
  const approvedLyricsSha256 = crypto.createHash('sha256').update(lyrics, 'utf8').digest('hex');
  const warnings = [];
  if (references.some(r => (r.name || r.url) && (r.rights !== 'authorized' || !r.authorized))) warnings.push('reference_rights_review_required');
  if (manualChecks.some(c => !c.checked)) warnings.push('manual_preflight_incomplete');
  if (!lyrics && vocalStyle !== 'instrumental') warnings.push('approved_lyrics_missing');
  return {
    projectId, audioVersionId, workflow, mode, title, approvedLyrics: lyrics, approvedLyricsSha256,
    styleId, catalogVersion: String(CATALOG.version), stylePrompt, stylePromptUnicodeLength: stylePromptLength,
    genreFamily, form, dastgah, avaz, region, language, meter, tempo, vocalStyle, arrangement, energyArc,
    instrumentRoles: [...instrumentRoles], referenceRights: references, manualChecks: manualChecks.map(c => ({ label: c.label, checked: c.checked })),
    sourceEvidence: Array.isArray(input.sourceEvidence) ? input.sourceEvidence.slice(0, 50) : [], warnings,
    legacySourceRaw: typeof input.legacySourceRaw === 'string' ? input.legacySourceRaw : null,
    legacySourceSha256: typeof input.legacySourceRaw === 'string' ? crypto.createHash('sha256').update(input.legacySourceRaw, 'utf8').digest('hex') : null,
  };
}
function adaptV01(rawText) {
  if (typeof rawText !== 'string' || Buffer.byteLength(rawText, 'utf8') > MAX_LEGACY_BYTES) throw fail('pimi_legacy_size_invalid', 'Legacy v0.1 JSON must be text under 1 MiB.', 413);
  let old;
  try { old = JSON.parse(rawText); } catch (_) { throw fail('pimi_legacy_json_invalid', 'Legacy v0.1 JSON could not be parsed.'); }
  if (!old || old.schema !== V01_SCHEMA) throw fail('pimi_legacy_schema_invalid', `schema must be ${V01_SCHEMA}.`);
  if (old.productionAuthorized === true) throw fail('pimi_production_authorization_rejected', 'Import cannot carry production authorization.');
  const style = old.styleTemplate && typeof old.styleTemplate === 'object' ? old.styleTemplate : {};
  const settings = old.settings && typeof old.settings === 'object' ? old.settings : {};
  const preflight = old.preflight && typeof old.preflight === 'object' ? old.preflight : {};
  const qa = old.audioQA && typeof old.audioQA === 'object' ? old.audioQA : {};
  const legacyPermission = settings.permission === true;
  return {
    projectId: old.projectId || '', audioVersionId: old.audioVersionId || null,
    title: old.title == null ? '' : old.title, approvedLyrics: old.lyrics == null ? '' : old.lyrics,
    styleId: Number.isInteger(Number(style.id)) ? Number(style.id) : null,
    stylePrompt: old.stylePrompt == null ? '' : old.stylePrompt,
    genreFamily: old.genreFamily || '', form: old.form || '', dastgah: old.dastgah || '', avaz: old.avaz || '', region: old.region || '', language: old.language || 'fa', meter: old.meter || '', tempo: old.tempo == null ? null : old.tempo,
    vocalStyle: settings.vocal || '', arrangement: old.arrangement || '', energyArc: old.energyArc || '',
    instrumentRoles: Array.isArray(old.instrumentRoles) ? old.instrumentRoles : [],
    referenceRights: settings.reference ? [{ name: String(settings.reference), url: '', rights: 'unknown', authorized: false, provenance: `Imported v0.1; legacy permission flag=${legacyPermission}; external rights were not independently verified.` }] : [],
    manualChecks: Array.isArray(preflight.manualChecks) ? preflight.manualChecks.filter(x => x && typeof x.name === 'string').map(x => ({ label: x.name, checked: x.checked === true })) : [],
    sourceEvidence: [], workflow: old.workflow || 'full_songcraft', mode: old.mode || old.workflow || 'full_songcraft',
    legacySourceRaw: rawText,
  };
}
function exportV01(record) {
  if (record && typeof record.legacySourceRaw === 'string' && crypto.createHash('sha256').update(record.legacySourceRaw, 'utf8').digest('hex') === record.legacySourceSha256) return { raw: record.legacySourceRaw, preservedOriginalBytes: true };
  const styleTemplate = CATALOG.styles.find(x => x.id === record.styleId) || null;
  const old = { schema: V01_SCHEMA, knowledgeStatus: CATALOG.status, title: record.title || '', lyrics: record.approvedLyrics || '', stylePrompt: record.stylePrompt || '', styleTemplate, arrangement: record.arrangement || '', settings: { model: 'Suno v6.1', maxMode: true, vocal: record.vocalStyle || '', reference: record.referenceRights?.[0]?.name || '', permission: record.referenceRights?.[0]?.authorized === true, audioInfluence: null, availabilityVerified: false }, preflight: { manualChecks: (record.manualChecks || []).map(c => ({ name: c.label, checked: c.checked })), warnings: record.warnings || [], automatedLanguageAnalysis: false }, audioQA: { score: null, verdict: 'در انتظار ارزیابی شنیداری کامل', criteria: CATALOG.criteria.map(c => ({ ...c, value: null })), critical: false, listened: false, history: [] }, productionAuthorized: false, _pimi: { projectId: record.projectId, audioVersionId: record.audioVersionId || null, catalogVersion: record.catalogVersion, unknownFieldsPreserved: false } };
  return { raw: JSON.stringify(old, null, 2), preservedOriginalBytes: false };
}
function scoreEvaluation(scores, listened, critical) {
  if (!Array.isArray(scores) || scores.length !== CATALOG.criteria.length) return { status: 'incomplete', total: null, verdict: 'unknown', missingScores: CATALOG.criteria.length };
  let missing = 0; let total = 0;
  scores.forEach((value, i) => { if (value == null) missing++; else if (!Number.isInteger(value) || value < 0 || value > CATALOG.criteria[i].max) throw fail('pimi_score_invalid', `scores[${i}] must be an integer within 0..${CATALOG.criteria[i].max}.`); else total += value; });
  if (!listened || missing) return { status: 'incomplete', total: null, verdict: 'unknown', missingScores: missing, listeningEvidence: listened === true };
  if (critical) return { status: 'complete', total, verdict: 'blocked_critical_failure', missingScores: 0, listeningEvidence: true };
  return { status: 'complete', total, verdict: total >= 85 ? 'recommended_internal_threshold' : 'needs_review', missingScores: 0, listeningEvidence: true };
}
function createPersianMusicApi(ctx) {
  const { loadDb, withWriteLock, requireScope, SCOPES, requireIdempotency, expectedRevision, persistDb, audit, receipt, now, id, json, error, readJsonBody, AUDIO_DIR } = ctx;
  function project(db, projectId) {
    const p = db.projects.find(x => x.id === projectId);
    if (!p) throw error('pimi_project_not_found', 'The canonical project does not exist in the shared registry.', 422);
    if (p.kind !== 'music') throw error('pimi_project_kind_mismatch', 'PIMI can only attach to canonical music projects.', 422);
    return p;
  }
  async function savePreflight(req, res, user, importing = false) {
    requireScope(user, SCOPES.audio);
    const incoming = await readJsonBody(req);
    let input = incoming;
    if (importing) {
      if (typeof incoming.raw !== 'string') throw error('pimi_legacy_json_required', 'raw must contain the exact imported v0.1 UTF-8 JSON string.', 422);
      try { input = adaptV01(incoming.raw); } catch (e) { throw error(e.code, e.message, e.status, e.details); }
      input.projectId = incoming.projectId || input.projectId;
      input.audioVersionId = incoming.audioVersionId || input.audioVersionId;
      input.expectedRevision = incoming.expectedRevision;
    }
    let data;
    try { data = validatePreflight(input); } catch (e) { throw error(e.code, e.message, e.status, e.details); }
    const key = requireIdempotency(req);
    const fingerprint = crypto.createHash('sha256').update(JSON.stringify({ actor: user.id, path: req.url, input: incoming })).digest('hex');
    const result = await withWriteLock(async () => {
      const x = loadDb(); x.db.persianPreflights = Array.isArray(x.db.persianPreflights) ? x.db.persianPreflights : []; x.db.pimiIdempotency = x.db.pimiIdempotency || {};
      const prior = x.db.pimiIdempotency[key];
      if (prior) { if (prior.fingerprint !== fingerprint) throw error('idempotency_conflict', 'PIMI idempotency key is bound to another actor, route, or payload.', 409); return { response: { ...prior.response, replayed: true }, status: 200 }; }
      expectedRevision(input, x.db); if (x.db.emergencyStop) throw error('emergency_stop', 'Gateway emergency stop is active.', 423);
      project(x.db, data.projectId);
      if (data.audioVersionId && !x.db.audioAssets.some(a => a.projectId === data.projectId && a.audioVersionId === data.audioVersionId)) throw error('pimi_audio_version_mismatch', 'audioVersionId must be a version registered for this project.', 409);
      const record = { id: id('pimi'), ...data, revision: x.db.revision + 1, createdAt: now(), updatedAt: now(), createdBy: user.id, history: [] };
      x.db.persianPreflights.push(record); x.db.revision++;
      const r = receipt(x.db, { id: id('op'), type: importing ? 'music.pimi.import.v0.1' : 'music.pimi.preflight.save' }, { recordId: record.id, projectId: record.projectId, styleId: record.styleId, catalogVersion: record.catalogVersion, approvedLyricsSha256: record.approvedLyricsSha256, legacySourceSha256: record.legacySourceSha256 }, 'completed');
      const response = { record, receipt: r, revision: x.db.revision };
      x.db.pimiIdempotency[key] = { fingerprint, response, savedAt: now() };
      audit(importing ? 'music.pimi.imported' : 'music.pimi.preflight_saved', { actor: user.id, recordId: record.id, projectId: record.projectId, catalogVersion: record.catalogVersion, approvedLyricsSha256: record.approvedLyricsSha256, legacySourceSha256: record.legacySourceSha256 });
      persistDb(x.db); return { response, status: 201 };
    });
    return json(res, result.status, result.response);
  }
  async function saveEvaluation(req, res, user) {
    requireScope(user, SCOPES.audio);
    const input = await readJsonBody(req); const key = requireIdempotency(req);
    const fingerprint = crypto.createHash('sha256').update(JSON.stringify({ actor: user.id, path: req.url, input })).digest('hex');
    const result = await withWriteLock(async () => {
      const x = loadDb(); x.db.persianPreflights = Array.isArray(x.db.persianPreflights) ? x.db.persianPreflights : []; x.db.persianEvaluations = Array.isArray(x.db.persianEvaluations) ? x.db.persianEvaluations : []; x.db.pimiIdempotency = x.db.pimiIdempotency || {};
      const prior = x.db.pimiIdempotency[key]; if (prior) { if (prior.fingerprint !== fingerprint) throw error('idempotency_conflict', 'PIMI idempotency key is bound to another actor, route, or payload.', 409); return { response: { ...prior.response, replayed: true }, status: 200 }; }
      expectedRevision(input, x.db); if (x.db.emergencyStop) throw error('emergency_stop', 'Gateway emergency stop is active.', 423);
      project(x.db, input.projectId);
      const preflight = x.db.persianPreflights.find(p => p.id === input.preflightId && p.projectId === input.projectId);
      if (!preflight) throw error('pimi_preflight_scope_mismatch', 'Preflight record must belong to this project.', 409);
      const asset = x.db.audioAssets.find(a => a.projectId === input.projectId && a.audioVersionId === input.audioVersionId && a.sourceSha256 === input.audioSha256);
      if (!asset) throw error('pimi_audio_binding_mismatch', 'Evaluation version and checksum must match an immutable audio asset in this project.', 409);
      if (!fs.existsSync(path.join(AUDIO_DIR, `${asset.sourceSha256}.blob`))) throw error('pimi_audio_bytes_missing', 'Exact audio bytes for this version are unavailable; listening QA cannot be recorded.', 409);
      const score = scoreEvaluation(input.scores, input.listened === true, input.critical === true);
      const reviewer = typeof input.reviewer === 'string' ? input.reviewer.slice(0, 120) : '';
      const notes = typeof input.notes === 'string' ? input.notes.slice(0, 4000) : '';
      const record = { id: id('pmqa'), projectId: input.projectId, preflightId: preflight.id, audioVersionId: input.audioVersionId, audioSha256: input.audioSha256, scores: Array.isArray(input.scores) ? input.scores : [], critical: input.critical === true, listened: input.listened === true, reviewer, notes, ...score, createdAt: now(), createdBy: user.id, revision: x.db.revision + 1, evidenceKind: 'manual_review', catalogVersion: String(CATALOG.version) };
      x.db.persianEvaluations.push(record); x.db.revision++;
      const r = receipt(x.db, { id: id('op'), type: 'music.pimi.qa.save' }, { recordId: record.id, projectId: record.projectId, audioVersionId: record.audioVersionId, audioSha256: record.audioSha256, status: record.status, total: record.total }, 'completed');
      const response = { evaluation: record, receipt: r, revision: x.db.revision }; x.db.pimiIdempotency[key] = { fingerprint, response, savedAt: now() };
      audit('music.pimi.qa_saved', { actor: user.id, recordId: record.id, projectId: record.projectId, audioVersionId: record.audioVersionId, audioSha256: record.audioSha256, status: record.status, total: record.total });
      persistDb(x.db); return { response, status: 201 };
    });
    return json(res, result.status, result.response);
  }
  async function handle(req, res, user, pathname, url) {
    if (!pathname.startsWith('/api/v1/music/persian-intelligence')) return false;
    if (pathname === '/api/v1/music/persian-intelligence/catalog' && req.method === 'GET') { requireScope(user, SCOPES.read); return json(res, 200, catalogSnapshot()); }
    if (pathname === '/api/v1/music/persian-intelligence/preflights' && req.method === 'GET') {
      requireScope(user, SCOPES.read); const x = loadDb(); const pid = url.searchParams.get('projectId');
      const records = (x.db.persianPreflights || []).filter(v => !pid || v.projectId === pid);
      return json(res, 200, { schemaVersion: SCHEMA_VERSION, revision: x.db.revision, records, evaluations: (x.db.persianEvaluations || []).filter(v => !pid || v.projectId === pid) });
    }
    if (pathname === '/api/v1/music/persian-intelligence/preflights' && req.method === 'POST') return savePreflight(req, res, user, false);
    if (pathname === '/api/v1/music/persian-intelligence/import-v0.1' && req.method === 'POST') return savePreflight(req, res, user, true);
    const exportMatch = pathname.match(/^\/api\/v1\/music\/persian-intelligence\/preflights\/([A-Za-z0-9_-]+)\/export-v0\.1$/);
    if (exportMatch && req.method === 'GET') {
      requireScope(user, SCOPES.read);
      const record = (loadDb().db.persianPreflights || []).find(item => item.id === exportMatch[1]);
      if (!record) throw error('pimi_preflight_not_found', 'PIMI preflight record was not found.', 404);
      return json(res, 200, { ...exportV01(record), schema: V01_SCHEMA, recordId: record.id });
    }
    if (pathname === '/api/v1/music/persian-intelligence/evaluations' && req.method === 'POST') return saveEvaluation(req, res, user);
    return false;
  }
  return { handle };
}

module.exports = { SCHEMA_VERSION, V01_SCHEMA, MAX_LEGACY_BYTES, catalogSnapshot, validatePreflight, adaptV01, exportV01, unicodeLength, scoreEvaluation, createPersianMusicApi };
