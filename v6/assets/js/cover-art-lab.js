(function (global) {
  'use strict';

  const MODES = ['Fast', 'Standard', 'Max'];
  const RATIOS = ['1:1', '9:16', '16:9'];
  const ROLES = [['subject', 'سوژه'], ['style', 'سبک'], ['color_lighting', 'رنگ و نور'], ['composition', 'ترکیب‌بندی']];
  const FIELDS = [
    ['mainSubject', 'سوژهٔ اصلی', 'مثلاً پرتره، شیء یا نشانهٔ بصری'],
    ['scene', 'محیط / صحنه', 'مکان، فصل یا زمینهٔ تصویری'],
    ['mood', 'حال‌وهوا', 'مثلاً آرام، اندوهگین، امیدبخش'],
    ['palette', 'پالت رنگی', 'رنگ‌های غالب و نسبت آن‌ها'],
    ['lighting', 'نورپردازی', 'مثلاً نرم، کنتراست بالا، غروب'],
    ['style', 'سبک / میزان واقع‌گرایی', 'عکاسی، تصویرسازی، مینیمال، واقع‌گرا…'],
    ['culturalHints', 'نشانه‌های فرهنگی / معماری', 'فقط cues مشخصی که می‌خواهید در تصویر دیده شوند'],
    ['avoid', 'موارد منفی / پرهیز', 'مواردی که نباید دیده شوند'],
  ];
  const STYLES = [
    { id: 'cinematic-blue', label: 'Cinematic blue', value: 'cinematic editorial photography, restrained navy and cyan palette, natural texture' },
    { id: 'iranian-noir', label: 'Iranian noir', value: 'cinematic Iranian urban night, architectural details only when specified, realistic documentary texture' },
    { id: 'minimal-cover', label: 'Minimal cover', value: 'minimal graphic cover, strong negative space, precise geometric composition' },
    { id: 'dreamlike', label: 'Dreamlike illustration', value: 'dreamlike hand-painted illustration, controlled detail, soft atmospheric light' },
    { id: 'photographic', label: 'Photographic portrait', value: 'photographic portrait, natural skin texture, editorial lighting, no artificial text' },
  ];
  const state = {
    projectId: '', capabilities: null, capabilityState: 'loading', covers: [], assets: [], applications: [], audioTargets: [], revision: 0,
    selectedAudioVersionId: '', canonicalSongId: '', providerId: 'portal-local', providerAccountId: '', providerSongId: '',
    loadedFor: '', busy: false, notice: 'پیش‌نویس prompt فقط در Portal ساخته می‌شود؛ Suno متصل نیست.',
    fields: Object.fromEntries(FIELDS.map(([key]) => [key, ''])), includeText: false, includeLogo: false,
    prompt: '', refinedPrompt: '', mode: 'Standard', aspectRatio: '1:1', generationType: 'new', parentCoverId: '',
    refs: [], candidateFile: null, candidateUrl: '', consent: null, sourceClaim: '', selectedCoverId: '',
    remoteUrls: new Map(), ctx: null,
  };

  function escapeHtml(value) { return String(value == null ? '' : value).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch])); }
  function q(selector, root = document) { return root.querySelector(selector); }
  function qa(selector, root = document) { return [...root.querySelectorAll(selector)]; }
  function selectedProject(projects = state.ctx?.projects || []) { const music = projects.filter(p => p.kind === 'music'); return music.find(p => p.id === state.projectId) || music[0] || null; }
  function roleLabel(role) { return (ROLES.find(item => item[0] === role) || [role, role])[1]; }
  function candidateStatus(status) { return ({ draft: 'پیش‌نویس', candidate: 'کاندید', approved: 'تأییدشده', applied: 'اعمال‌شده' })[status] || status || 'نامشخص'; }
  function clearConsent() { state.consent = null; const box = q('#coverStorageConsent'); if (box) box.checked = false; }
  function selectedAudioTarget() { return state.audioTargets.find(asset => asset.projectId === state.projectId && asset.id === state.selectedAudioVersionId) || null; }
  function selectedConsentFiles() { return [...state.refs.map(ref => ({ file: ref.file, role: 'reference' })), ...(state.candidateFile ? [{ file: state.candidateFile, role: 'candidate' }] : [])]; }
  async function sha256File(file) { const digest = await crypto.subtle.digest('SHA-256', await file.arrayBuffer()); return [...new Uint8Array(digest)].map(value => value.toString(16).padStart(2, '0')).join(''); }
  function targetFor(project) {
    const audio = selectedAudioTarget();
    if (!audio || audio.projectId !== project?.id) throw new Error('نسخهٔ صوتی دقیق را از فهرست انتخاب کنید.');
    const canonicalSongId = state.canonicalSongId.trim();
    if (!canonicalSongId) throw new Error('شناسهٔ مستقل آهنگ در Portal را وارد کنید.');
    const providerId = state.providerId || 'portal-local';
    const providerAccountId = state.providerAccountId.trim() || null;
    const providerSongId = state.providerSongId.trim() || null;
    if (providerId !== 'portal-local' && (!providerAccountId || !providerSongId)) throw new Error('برای هدف provider، شناسهٔ حساب و آهنگ هر دو لازم‌اند.');
    return { canonicalSongId, audioVersionId: audio.audioVersionId, audioAssetId: audio.id, audioSha256: audio.sourceSha256, providerId, providerAccountId, providerSongId };
  }
  function targetMatchesSelection(cover) {
    const target = cover?.target; const audio = selectedAudioTarget();
    return !!(target && audio && cover.projectId === state.projectId && target.canonicalSongId === state.canonicalSongId.trim() && target.audioVersionId === audio.audioVersionId && target.audioAssetId === audio.id && target.audioSha256 === audio.sourceSha256 && target.providerId === state.providerId && (target.providerAccountId || '') === state.providerAccountId.trim() && (target.providerSongId || '') === state.providerSongId.trim());
  }
  async function targetFingerprint(project, target) {
    const binding = { canonicalSongId: target.canonicalSongId, projectId: project.id, audioVersionId: target.audioVersionId, audioAssetId: target.audioAssetId, audioSha256: target.audioSha256, providerId: target.providerId, providerAccountId: target.providerAccountId, providerSongId: target.providerSongId };
    const bytes = new TextEncoder().encode(JSON.stringify(binding));
    const digest = await crypto.subtle.digest('SHA-256', bytes);
    return [...new Uint8Array(digest)].map(value => value.toString(16).padStart(2, '0')).join('');
  }
  function targetControlsMarkup(project) {
    const choices = state.audioTargets.filter(item => item.projectId === project?.id);
    const options = choices.map((item, index) => `<option value="${escapeHtml(item.id)}" ${item.id === state.selectedAudioVersionId ? 'selected' : ''}>نسخهٔ ${index + 1} · ${escapeHtml(item.filename || 'فایل صوتی')} · ${(item.sizeBytes / 1024).toFixed(0)} KB</option>`).join('');
    return `<div class="cover-lab__target" aria-labelledby="coverTargetTitle"><div><b id="coverTargetTitle">هدف دقیق کاور</b><small>پروژه، آهنگ، حساب provider و نسخهٔ صوتی به هم bind می‌شوند. نسخهٔ تازه به‌صورت خودکار انتخاب نمی‌شود.</small></div><label>نسخهٔ صوتی دقیق<select id="coverAudioVersion" class="select"><option value="">یک نسخه را انتخاب کنید</option>${options}</select></label><label>شناسهٔ مستقل آهنگ در Portal<input id="coverCanonicalSongId" class="input" maxlength="80" value="${escapeHtml(state.canonicalSongId)}" placeholder="مثلاً song_record_01"></label><label>Provider<select id="coverTargetProvider" class="select"><option value="portal-local" ${state.providerId === 'portal-local' ? 'selected' : ''}>فقط Portal · بدون sync بیرونی</option><option value="suno" ${state.providerId === 'suno' ? 'selected' : ''}>Suno · شناسه‌ها دستی و تأییدنشده</option></select></label><label>شناسهٔ حساب provider<input id="coverProviderAccountId" class="input" maxlength="80" value="${escapeHtml(state.providerAccountId)}" placeholder="برای Portal خالی بماند"></label><label>شناسهٔ آهنگ provider<input id="coverProviderSongId" class="input" maxlength="80" value="${escapeHtml(state.providerSongId)}" placeholder="برای Portal خالی بماند"></label><small class="cover-lab__target-note">نسخه‌های صوتی: ${choices.length} · تصویر و صوت پیش از approval/apply از نظر وجود و checksum بازبینی می‌شوند. اتصال Suno فعال نیست.</small></div>`;
  }
  function clearReferenceFiles() {
    state.refs.forEach(ref => { if (ref.url) URL.revokeObjectURL(ref.url); }); state.refs = [];
    const input = q('#coverReferences'); if (input) input.value = '';
  }
  function releaseFileUrls() {
    state.refs.forEach(ref => { if (ref.url) URL.revokeObjectURL(ref.url); });
    if (state.candidateUrl) URL.revokeObjectURL(state.candidateUrl);
    state.refs = []; state.candidateFile = null; state.candidateUrl = ''; state.consent = null;
    const references = q('#coverReferences'); if (references) references.value = '';
    const candidate = q('#coverCandidateFile'); if (candidate) candidate.value = '';
  }
  function releaseRemoteUrls() { for (const url of state.remoteUrls.values()) URL.revokeObjectURL(url); state.remoteUrls.clear(); }
  function resetPrompt() {
    state.fields = Object.fromEntries(FIELDS.map(([key]) => [key, '']));
    state.includeText = false; state.includeLogo = false; state.prompt = ''; state.refinedPrompt = '';
    state.mode = 'Standard'; state.aspectRatio = '1:1'; state.generationType = 'new'; state.parentCoverId = ''; state.selectedCoverId = ''; state.sourceClaim = '';
    releaseFileUrls(); clearConsent();
    paintBuilder();
  }
  function paintBuilder() {
    FIELDS.forEach(([key]) => { const input = q(`[data-cover-field="${key}"]`); if (input) input.value = state.fields[key] || ''; });
    const prompt = q('#coverPrompt'); if (prompt) prompt.value = state.prompt;
    const refined = q('#coverRefinedPrompt'); if (refined) refined.value = state.refinedPrompt;
    const mode = q('#coverMode'); if (mode) mode.value = state.mode;
    const ratio = q('#coverRatio'); if (ratio) ratio.value = state.aspectRatio;
    const type = q('#coverGenerationType'); if (type) { type.value = state.generationType; const edit = type.querySelector('option[value="edit"]'); if (edit) edit.disabled = !state.parentCoverId; }
    const includeText = q('#coverIncludeText'); if (includeText) includeText.checked = state.includeText;
    const includeLogo = q('#coverIncludeLogo'); if (includeLogo) includeLogo.checked = state.includeLogo;
    const source = q('#coverSourceSuno'); if (source) source.checked = state.sourceClaim === 'suno-visuals';
    paintReferences(); paintCandidatePreview(); syncConsentUI();
  }
  function fileSignature() {
    const projectId = q('#coverProject')?.value || state.projectId;
    return JSON.stringify({ projectId, audioVersionId: q('#coverAudioVersion')?.value || state.selectedAudioVersionId, canonicalSongId: q('#coverCanonicalSongId')?.value || state.canonicalSongId, providerId: q('#coverTargetProvider')?.value || state.providerId, providerAccountId: q('#coverProviderAccountId')?.value || state.providerAccountId, providerSongId: q('#coverProviderSongId')?.value || state.providerSongId, refs: state.refs.map(ref => [ref.file.name, ref.file.size, ref.file.lastModified, ref.role]), candidate: state.candidateFile ? [state.candidateFile.name, state.candidateFile.size, state.candidateFile.lastModified, 'candidate'] : null });
  }
  function consentValid() {
    const consent = state.consent; const at = Date.parse(consent?.confirmedAt || '');
    const selectedFiles = selectedConsentFiles();
    return !!(consent && consent.signature === fileSignature() && Array.isArray(consent.files) && consent.files.length === selectedFiles.length && consent.files.every((item, index) => item.file === selectedFiles[index].file && item.role === selectedFiles[index].role && /^[a-f0-9]{64}$/.test(item.sha256)) && Number.isFinite(at) && Math.abs(Date.now() - at) <= 5 * 60 * 1000);
  }
  function promptFromFields() {
    const labels = Object.fromEntries(FIELDS.map(([key, label]) => [key, label]));
    const parts = FIELDS.filter(([key]) => state.fields[key].trim()).map(([key]) => `${labels[key]}: ${state.fields[key].trim()}`);
    if (state.includeText) parts.push('Text on image: include only exact wording explicitly supplied by the user.');
    if (state.includeLogo) parts.push('Logo: use only an authorized image asset explicitly provided by the user.');
    else parts.push('Do not invent or add logos.');
    return parts.join('\n');
  }
  function syncFormState() {
    FIELDS.forEach(([key]) => { const el = q(`[data-cover-field="${key}"]`); if (el) state.fields[key] = el.value; });
    const p = q('#coverPrompt'); const refined = q('#coverRefinedPrompt');
    if (p) state.prompt = p.value; if (refined) state.refinedPrompt = refined.value;
    const mode = q('#coverMode'); const ratio = q('#coverRatio'); const type = q('#coverGenerationType');
    if (mode) state.mode = mode.value; if (ratio) state.aspectRatio = ratio.value; if (type) state.generationType = type.value;
    state.includeText = !!q('#coverIncludeText')?.checked; state.includeLogo = !!q('#coverIncludeLogo')?.checked;
  }
  function contextFor(project) {
    if (!project) return null;
    const version = (project.versions || []).find(v => v.id === (project.selectedFinalVersionId || project.approvedVersionId));
    const context = [project.title, project.genre, project.musicStyle, project.artworkConcept, version?.title].filter(v => typeof v === 'string' && v.trim());
    if (project.mood) state.fields.mood = String(project.mood);
    if (project.palette) state.fields.palette = String(project.palette);
    if (project.visualStyle || project.style) state.fields.style = String(project.visualStyle || project.style);
    state.fields.mainSubject = state.fields.mainSubject || project.title || '';
    return [...new Set(context)].join(' · ');
  }
  function assetById(assetId) { return state.assets.find(a => a.id === assetId); }
  function projectChoices(projects) {
    return projects.map(project => `<option value="${escapeHtml(project.id)}" ${project.id === state.projectId ? 'selected' : ''}>${escapeHtml(project.title)}</option>`).join('');
  }
  function referencesMarkup() {
    if (!state.refs.length) return '<p class="cover-lab__muted" id="coverReferenceSummary">هنوز تصویر مرجعی انتخاب نشده است؛ حداکثر چهار مرجع مجاز است.</p>';
    return `<div class="cover-lab__reference-list">${state.refs.map((ref, index) => `<div class="cover-lab__reference"><img src="${escapeHtml(ref.url)}" alt="پیش‌نمایش مرجع ${index + 1}"><div><b>${escapeHtml(ref.file.name)}</b><small>${escapeHtml(roleLabel(ref.role))} · ${(ref.file.size / 1024).toFixed(0)} KB</small><label>نقش<select data-cover-ref-role="${index}">${ROLES.map(([role, label]) => `<option value="${role}" ${role === ref.role ? 'selected' : ''}>${label}</option>`).join('')}</select></label></div><button type="button" class="cover-lab__remove" data-cover-remove-ref="${index}" aria-label="حذف مرجع ${index + 1}">×</button></div>`).join('')}</div>`;
  }
  function galleryMarkup() {
    if (!state.covers.length) return '<div class="v7-empty">هنوز draft یا candidate تصویری در registry مرکزی این آهنگ ثبت نشده است.</div>';
    const activeApplication = state.applications.slice().reverse().find(item => item.active && targetMatchesSelection(item));
    const currentCover = activeApplication && state.covers.find(item => item.id === activeApplication.coverId);
    const selected = selectedCover();
    const comparison = `<div class="cover-lab__comparison"><section><small>کاور فعلی برای همین هدف</small>${currentCover && assetById(currentCover.coverAssetId || currentCover.thumbnailAssetId) ? `<img data-cover-asset="${escapeHtml(currentCover.coverAssetId || currentCover.thumbnailAssetId)}" alt="کاور فعلی ${escapeHtml(currentCover.songTitle || '')}" loading="lazy"><b>${escapeHtml(currentCover.songTitle || 'کاور فعلی')}</b>` : '<div class="cover-lab__comparison-empty">برای این آهنگ/نسخه کاور فعالی ثبت نشده است.</div>'}</section><section><small>کاندید انتخاب‌شده برای مقایسه</small>${selected && targetMatchesSelection(selected) && assetById(selected.coverAssetId || selected.thumbnailAssetId) ? `<img data-cover-asset="${escapeHtml(selected.coverAssetId || selected.thumbnailAssetId)}" alt="کاندید انتخاب‌شده ${escapeHtml(selected.songTitle || '')}" loading="lazy"><b>${escapeHtml(selected.songTitle || 'کاندید')}</b>` : '<div class="cover-lab__comparison-empty">برای preview، یک تصویر را از گالری انتخاب کنید.</div>'}</section></div>`;
    return comparison + state.covers.slice().sort((a, b) => String(b.updatedAt || b.createdAt).localeCompare(String(a.updatedAt || a.createdAt))).slice(0, 8).map(cover => {
      const asset = assetById(cover.coverAssetId || cover.thumbnailAssetId);
      const selected = cover.id === state.selectedCoverId;
      const targetText = cover.target ? `نسخهٔ صوتی مشخص · ${cover.target.providerId === 'portal-local' ? 'فقط Portal' : 'هدف provider با شناسهٔ دستی'}` : 'هدف قدیمی/نامشخص · اقدام مسدود';
      const targetMatches = targetMatchesSelection(cover);
      const rawTarget = cover.target ? `${cover.projectId} · ${cover.target.canonicalSongId} · ${cover.target.audioVersionId} · ${cover.target.audioAssetId} · ${cover.target.providerId} · ${cover.target.providerAccountId || 'local'} · ${cover.target.providerSongId || 'local'} · ${cover.target.audioSha256} · ${cover.targetKey || ''}` : 'legacy-unresolved';
      return `<article class="cover-lab__candidate ${selected ? 'is-selected' : ''}" data-cover-card="${escapeHtml(cover.id)}"><button class="cover-lab__thumb" type="button" data-cover-select="${escapeHtml(cover.id)}" aria-label="انتخاب کاندید ${escapeHtml(cover.songTitle || '')}">${asset ? `<img data-cover-asset="${escapeHtml(asset.id)}" alt="کاور ${escapeHtml(cover.songTitle || '')}" loading="lazy">` : '<span>پیش‌نمایش ندارد</span>'}</button><div class="cover-lab__candidate-info"><div class="cover-lab__candidate-title"><b>${escapeHtml(cover.songTitle || 'بدون عنوان')}</b><span class="cover-lab__status cover-lab__status--${escapeHtml(cover.status)}">${candidateStatus(cover.status)}</span></div><small>${escapeHtml(cover.mode)} · ${escapeHtml(cover.aspectRatio)} · ${escapeHtml(cover.generationType)}</small><small>هدف: ${escapeHtml(targetText)}</small><small>${cover.sourceProvider === 'manual-import' ? (cover.sourceClaim === 'suno-visuals' ? 'ورود دستی · ادعای Suno تأییدنشده' : 'ورود دستی · بدون sync') : 'prompt draft · تولید نشده'}</small><small>${escapeHtml(cover.updatedAt || cover.createdAt || '')}</small><details class="cover-lab__ids"><summary>جزئیات فنی و شناسه‌های دقیق</summary><code>${escapeHtml(rawTarget)} · candidate=${escapeHtml(cover.id)}</code></details><div class="cover-lab__candidate-actions"><button type="button" class="btn btn--small btn--ghost" data-cover-target="${escapeHtml(cover.id)}">انتخاب همین هدف</button><button type="button" class="btn btn--small btn--ghost" data-cover-edit="${escapeHtml(cover.id)}">ساخت نسخهٔ ویرایش</button>${cover.status === 'candidate' ? `<button type="button" class="btn btn--small btn--ghost" data-cover-approve="${escapeHtml(cover.id)}" ${targetMatches ? '' : 'disabled'}>تأیید</button>` : ''}${cover.status === 'approved' ? `<button type="button" class="btn btn--small btn--solid" data-cover-apply="${escapeHtml(cover.id)}" ${targetMatches ? '' : 'disabled'}>اعمال به همین هدف</button>` : ''}</div>${targetMatches ? '' : '<small class="cover-lab__target-warning">برای اقدام، هدف دقیق این رکورد را انتخاب کنید.</small>'}</div></article>`;
    }).join('');
  }
  function statusSummary(project) {
    const count = status => state.covers.filter(cover => cover.status === status).length;
    const provider = state.capabilities?.provider;
    const visualCredits = state.capabilities?.credits?.visual?.balance;
    const songCredits = state.capabilities?.credits?.song?.balance;
    return `<div class="cover-lab__summary"><div><small>Provider / MCP</small><b>${escapeHtml(provider?.connectionStatus || 'not_connected')}</b></div><div><small>Visual credits</small><b>${visualCredits == null ? 'ناموجود' : escapeHtml(visualCredits)}</b><small>${visualCredits == null ? 'حساب متصل نیست' : 'موجودی گزارش‌شده'}</small></div><div><small>Song credits</small><b>${songCredits == null ? 'ناموجود' : escapeHtml(songCredits)}</b><small>${songCredits == null ? 'حساب متصل نیست' : 'موجودی گزارش‌شده'}</small></div><div><small>آخرین sync</small><b>${escapeHtml(provider?.lastSyncAt || 'هرگز')}</b></div><div><small>Registry / پروژه</small><b>${escapeHtml(String(state.revision || '—'))} · ${escapeHtml(project?.title || 'بدون پروژه')}</b></div><div><small>جریان</small><b>${count('draft')} draft · ${count('candidate')} candidate · ${count('approved')} approved · ${count('applied')} applied</b></div></div>`;
  }
  function applicationHistoryMarkup() {
    if (!state.applications.length) return '<small>هنوز کاوری روی هدف انتخاب‌شده اعمال نشده است.</small>';
    return state.applications.slice().reverse().slice(0, 5).map(item => {
      const cover = state.covers.find(record => record.id === item.coverId);
      const target = item.target || {};
      const raw = `${item.projectId} · ${item.songId} · ${target.audioVersionId || ''} · ${target.providerId || ''} · ${target.providerAccountId || ''} · ${target.providerSongId || ''} · ${item.coverId} · ${item.targetKey || ''}`;
      return `<div><b>${item.active ? 'کاور فعلی' : 'نسخهٔ تاریخی'} · ${escapeHtml(cover?.songTitle || 'بدون عنوان')}</b><span>${escapeHtml(item.syncState === 'provider_not_connected' ? 'فقط در registry خصوصی Portal' : item.syncState === 'portal_registry_only' ? 'فقط Portal' : 'وضعیت ثبت‌شده')} · ${escapeHtml(item.appliedAt || '')}</span><details class="cover-lab__ids"><summary>شناسه‌های دقیق هدف</summary><code>${escapeHtml(raw)}</code></details></div>`;
    }).join('');
  }
  function render(projects = []) {
    const project = selectedProject(projects);
    if (project && !state.projectId) state.projectId = project.id;
    return `<section class="v7-card v7-card--wide cover-lab" id="coverArtLab" aria-labelledby="coverArtLabTitle"><div class="cover-lab__header"><div><div class="v7-kicker">COVER ART LAB · SUNO VISUALS</div><h3 id="coverArtLabTitle">آزمایشگاه کاور موسیقی</h3><p>Prompt draft، ورود دستی تصویر، تأیید و اتصال به رکورد مرکزی آهنگ. تولید و sync واقعی Suno در این محیط در دسترس نیست.</p></div><span class="cover-lab__provider-badge">${state.capabilityState === 'ready' ? 'MANUAL / PROVIDER OFFLINE' : 'LOCAL REGISTRY · CHECKING'}</span></div>
      <div class="cover-lab__connection" id="coverConnectionSummary">${statusSummary(project)}</div>
      <div class="cover-lab__toolbar"><label>پروژهٔ موسیقی مادر<select id="coverProject" class="select" ${projects.length ? '' : 'disabled'}>${projectChoices(projects) || '<option value="">پروژهٔ موسیقی ثبت نشده است</option>'}</select></label><button type="button" class="btn btn--small btn--solid" id="coverNew">کاور تازه</button><a class="btn btn--small btn--ghost" href="https://suno.com/create" target="_blank" rel="noopener noreferrer">ادامهٔ دستی در Suno</a><button type="button" class="btn btn--small btn--ghost" id="coverExportPrompt">خروجی prompt</button></div>
      <div id="coverTargetControls">${targetControlsMarkup(project)}</div>
      <div class="cover-lab__notice" id="coverLabNotice" role="status" aria-live="polite">${escapeHtml(state.notice)}</div>
      <div class="cover-lab__layout"><div class="cover-lab__builder"><div class="cover-lab__section-head"><div><h4>ساخت prompt</h4><small>Magic Prompt فقط فیلدهای واردشده را محلی ترکیب می‌کند؛ مدل زبانی یا provider فراخوانی نمی‌شود.</small></div><div class="cover-lab__actions"><button type="button" class="btn btn--small btn--ghost" id="coverMagic">Magic Prompt</button><button type="button" class="btn btn--small btn--ghost" id="coverUseContext">Use latest song context</button><button type="button" class="btn btn--small btn--ghost" id="coverApprovedPreset">استفاده از سبک تأییدشده</button></div></div>
        <div class="cover-lab__fields">${FIELDS.map(([key, label, placeholder]) => `<label>${label}<input class="input" data-cover-field="${key}" maxlength="500" value="${escapeHtml(state.fields[key])}" placeholder="${escapeHtml(placeholder)}"></label>`).join('')}</div>
        <div class="cover-lab__chips"><b>راهنمای mood / palette</b><button type="button" data-cover-chip="mood" data-cover-value="اندوهگین، آرام، تأمل‌برانگیز">آرام و تأمل‌برانگیز</button><button type="button" data-cover-chip="mood" data-cover-value="امیدبخش، گرم، انسانی">امیدبخش</button><button type="button" data-cover-chip="palette" data-cover-value="navy, blue, restrained cyan, warm ivory highlights">Navy / blue / cyan</button><button type="button" data-cover-chip="palette" data-cover-value="emerald, deep teal, soft neutral highlights">Emerald / teal</button></div>
        <div class="cover-lab__styles"><b>Approved style presets · قابل ویرایش</b>${STYLES.map(preset => `<button type="button" data-cover-style="${preset.id}">${preset.label}</button>`).join('')}</div>
        <div class="cover-lab__toggles"><label><input type="checkbox" id="coverIncludeText" ${state.includeText ? 'checked' : ''}> متن روی کاور (فقط متن دقیقِ واردشده)</label><label><input type="checkbox" id="coverIncludeLogo" ${state.includeLogo ? 'checked' : ''}> لوگو (فقط فایل مجازِ ارائه‌شده)</label></div>
        <label class="cover-lab__prompt-label">Prompt اصلی<textarea class="input" id="coverPrompt" rows="4" maxlength="4000" placeholder="سوژه، ترکیب‌بندی و هدف تصویر را توضیح دهید…">${escapeHtml(state.prompt)}</textarea></label>
        <label class="cover-lab__prompt-label">Refined prompt · قابل ویرایش<textarea class="input" id="coverRefinedPrompt" rows="4" maxlength="4000" placeholder="نسخهٔ اصلاح‌شده را اینجا بازبینی کنید…">${escapeHtml(state.refinedPrompt)}</textarea></label>
        <div class="cover-lab__settings"><label>Visual mode<select class="select" id="coverMode">${MODES.map(mode => `<option value="${mode}" ${mode === state.mode ? 'selected' : ''}>${mode}${mode === 'Fast' ? ' · 1K' : mode === 'Standard' ? ' · 1K' : ' · 2K'}</option>`).join('')}</select></label><label>نسبت تصویر<select class="select" id="coverRatio">${RATIOS.map(ratio => `<option value="${ratio}" ${ratio === state.aspectRatio ? 'selected' : ''}>${ratio}</option>`).join('')}</select></label><label>نوع گردش‌کار<select class="select" id="coverGenerationType"><option value="new" ${state.generationType === 'new' ? 'selected' : ''}>کاور تازه</option><option value="song-context" ${state.generationType === 'song-context' ? 'selected' : ''}>براساس context آهنگ</option><option value="reference-based" ${state.generationType === 'reference-based' ? 'selected' : ''}>با تصویر مرجع</option><option value="edit" ${state.generationType === 'edit' ? 'selected' : ''}>ویرایش نسخهٔ موجود به candidate تازه</option></select></label></div>
        <div class="cover-lab__media"><section><h4>Reference images · حداکثر ۴</h4><input class="input" id="coverReferences" type="file" accept="image/png,image/jpeg,image/webp" multiple><small>برای هر تصویر نقش سوژه، سبک، رنگ/نور یا ترکیب‌بندی را مشخص کنید.</small><div id="coverReferenceList">${referencesMarkup()}</div></section><section><h4>Import candidate image</h4><input class="input" id="coverCandidateFile" type="file" accept="image/png,image/jpeg,image/webp"><small id="coverCandidatePreview">تصویر فقط پس از رضایت صریح در Portal خصوصی ذخیره می‌شود.</small><label class="cover-lab__claim"><input type="checkbox" id="coverSourceSuno" ${state.sourceClaim === 'suno-visuals' ? 'checked' : ''}> این فایل را خودم از Suno Visuals آورده‌ام (ادعای کاربر؛ sync یا تأیید provider نیست)</label></section></div>
        <label class="cover-lab__consent"><input type="checkbox" id="coverStorageConsent"> اجازه می‌دهم فایل‌های تصویریِ همین انتخاب، با نام و اندازهٔ فعلی، فقط در registry خصوصی Portal و زیر پروژهٔ انتخابی ذخیره شوند. هیچ فایلی به Suno ارسال نمی‌شود.</label>
        <div class="cover-lab__actions cover-lab__submit"><button type="button" class="btn btn--solid" id="coverSaveDraft">ثبت prompt به‌صورت Draft</button><button type="button" class="btn btn--ghost" id="coverImportCandidate">ثبت تصویر به‌صورت Candidate</button><button type="button" class="btn btn--ghost" id="coverGenerate" disabled aria-disabled="true" title="Suno Visuals متصل نیست؛ تولید در Portal غیرفعال است.">Generate · unavailable</button><button type="button" class="btn btn--ghost" id="coverEditSelected">ساخت edit draft از کاور انتخابی</button></div>
        <p class="cover-lab__provider-note">Suno MCP: <b>not connected</b> · generation/edit/library sync: unavailable · visual/song credits: unavailable · live requests sent: 0. برای کار دستی، prompt را خروجی بگیرید و هر هزینه‌ای را داخل حساب Suno خودتان بررسی کنید.</p></div>
        <aside class="cover-lab__gallery"><div class="cover-lab__section-head"><div><h4>گالری و تاریخچهٔ کاورها</h4><small>تصویر فعلی و کاندید انتخاب‌شده کنار هم؛ اصل‌های قبلی حفظ می‌شوند.</small></div><span class="cover-lab__count">${state.covers.length}</span></div><div id="coverGallery" class="cover-lab__gallery-list">${galleryMarkup()}</div><div class="cover-lab__applications"><h4>وضعیت اعمال به آهنگ</h4><div id="coverApplicationHistory">${applicationHistoryMarkup()}</div></div></aside></div></section>`;
  }

  function updateNotice(message, bad = false) {
    state.notice = message;
    const notice = q('#coverLabNotice'); if (notice) { notice.textContent = message; notice.classList.toggle('is-error', !!bad); }
  }
  function syncConsentUI() { const box = q('#coverStorageConsent'); if (box) box.checked = consentValid(); }
  function paintReferences() { const host = q('#coverReferenceList'); if (host) host.innerHTML = referencesMarkup(); }
  function paintCandidatePreview() { const host = q('#coverCandidatePreview'); if (!host) return; host.innerHTML = state.candidateFile ? `<img class="cover-lab__candidate-preview" src="${escapeHtml(state.candidateUrl)}" alt="پیش‌نمایش candidate"><span>${escapeHtml(state.candidateFile.name)} · ${(state.candidateFile.size / 1024).toFixed(0)} KB</span>` : 'تصویر فقط پس از رضایت صریح در Portal خصوصی ذخیره می‌شود.'; }
  function paintStatus() { const host = q('#coverConnectionSummary'); const project = selectedProject(); if (host) host.innerHTML = statusSummary(project); }
  async function paintGallery() {
    const host = q('#coverGallery'); if (host) host.innerHTML = galleryMarkup();
    const history = q('#coverApplicationHistory'); if (history) history.innerHTML = applicationHistoryMarkup();
    const count = q('.cover-lab__count'); if (count) count.textContent = String(state.covers.length);
    bindGalleryActions(); await hydrateGallery();
  }
  async function hydrateGallery() {
    if (!state.ctx) return;
    for (const image of qa('[data-cover-asset]')) {
      const assetId = image.dataset.coverAsset; const asset = assetById(assetId); if (!asset) continue;
      if (state.remoteUrls.has(assetId)) { image.src = state.remoteUrls.get(assetId); continue; }
      try { const response = await state.ctx.v7Fetch(asset.contentPath || `/api/v1/music/covers/assets/${encodeURIComponent(assetId)}/content`); const blob = await response.blob(); const url = URL.createObjectURL(blob); state.remoteUrls.set(assetId, url); image.src = url; }
      catch (_) { image.alt = 'تصویر خصوصی در دسترس نیست'; }
    }
  }
  async function loadCapabilities() {
    if (!state.ctx || state.capabilityState !== 'loading') return;
    state.capabilityState = 'checking';
    try { state.capabilities = await state.ctx.v7Api('/api/v1/music/covers/capabilities'); state.capabilityState = 'ready'; }
    catch (_) { state.capabilityState = 'unavailable'; state.capabilities = { provider: { connectionStatus: 'not_connected', lastSyncAt: null }, credits: { visual: { balance: null }, song: { balance: null } } }; }
    paintStatus(); const badge = q('.cover-lab__provider-badge'); if (badge) badge.textContent = 'MANUAL / PROVIDER OFFLINE';
  }
  async function loadRegistry(force = false) {
    const project = selectedProject(); if (!project || !state.ctx) { state.covers = []; state.assets = []; state.applications = []; state.revision = 0; paintGallery(); paintStatus(); return; }
    if (!force && state.loadedFor === project.id) return;
    state.loadedFor = project.id;
    try {
      const data = await state.ctx.v7Api(`/api/v1/music/covers?projectId=${encodeURIComponent(project.id)}`);
      if (state.projectId !== project.id) return;
      state.covers = data.covers || []; state.assets = data.assets || []; state.applications = data.applications || []; state.audioTargets = data.audioTargets || []; state.revision = data.revision || 0;
      paintTargetControls(project); paintStatus(); await paintGallery();
    } catch (error) { state.loadedFor = ''; state.covers = []; state.assets = []; state.applications = []; updateNotice(`خواندن registry متوقف شد: ${error.data?.error || error.message}`, true); paintGallery(); }
  }
  function bindGalleryActions() {
    qa('[data-cover-select]').forEach(button => button.addEventListener('click', () => { state.selectedCoverId = button.dataset.coverSelect; paintGallery(); }));
    qa('[data-cover-target]').forEach(button => button.addEventListener('click', () => { const cover = state.covers.find(item => item.id === button.dataset.coverTarget); if (cover) selectCoverTarget(cover); }));
    qa('[data-cover-edit]').forEach(button => button.addEventListener('click', () => startEdit(button.dataset.coverEdit)));
    qa('[data-cover-approve]').forEach(button => button.addEventListener('click', () => approve(button.dataset.coverApprove)));
    qa('[data-cover-apply]').forEach(button => button.addEventListener('click', () => apply(button.dataset.coverApply)));
  }
  function selectCoverTarget(cover) {
    if (!cover.target) return updateNotice('این رکورد قدیمی target صریح ندارد؛ فقط تاریخچهٔ آن قابل مشاهده است.', true);
    const audio = state.audioTargets.find(item => item.id === cover.target.audioAssetId && item.projectId === cover.projectId);
    if (!audio || audio.sourceSha256 !== cover.target.audioSha256 || audio.audioVersionId !== cover.target.audioVersionId) return updateNotice('نسخه یا checksum هدف در registry صوتی موجود نیست؛ اقدام مسدود شد.', true);
    state.selectedAudioVersionId = audio.id; state.canonicalSongId = cover.target.canonicalSongId; state.providerId = cover.target.providerId; state.providerAccountId = cover.target.providerAccountId || ''; state.providerSongId = cover.target.providerSongId || '';
    paintTargetControls(selectedProject()); paintGallery(); updateNotice(`هدف دقیق بارگذاری شد: ${audio.audioVersionId} · ${cover.target.providerId === 'portal-local' ? 'Portal محلی' : 'شناسه‌های provider دستی و تأییدنشده'}.`);
  }
  function paintTargetControls(project) {
    const host = q('#coverTargetControls'); if (!host) return;
    host.innerHTML = targetControlsMarkup(project);
    q('#coverAudioVersion')?.addEventListener('change', event => {
      state.selectedAudioVersionId = event.target.value;
      if (!state.canonicalSongId && state.selectedAudioVersionId) {
        const source = `${state.projectId}_${state.selectedAudioVersionId}`; let hash = 2166136261;
        for (let i = 0; i < source.length; i++) { hash ^= source.charCodeAt(i); hash = Math.imul(hash, 16777619); }
        state.canonicalSongId = `song_local_${(hash >>> 0).toString(16).padStart(8, '0')}`;
      }
      paintTargetControls(selectedProject()); clearConsent(); paintGallery();
    });
    q('#coverCanonicalSongId')?.addEventListener('input', event => { state.canonicalSongId = event.target.value; clearConsent(); paintGallery(); });
    q('#coverTargetProvider')?.addEventListener('change', event => { state.providerId = event.target.value; if (state.providerId === 'portal-local') { state.providerAccountId = ''; state.providerSongId = ''; } clearConsent(); paintTargetControls(selectedProject()); paintGallery(); });
    q('#coverProviderAccountId')?.addEventListener('input', event => { state.providerAccountId = event.target.value; clearConsent(); paintGallery(); });
    q('#coverProviderSongId')?.addEventListener('input', event => { state.providerSongId = event.target.value; clearConsent(); paintGallery(); });
  }
  function currentRevision() { return state.ctx.v7Api('/api/v1/projects').then(result => { state.revision = result.revision; return result.revision; }); }
  async function ensureProject(project) {
    await state.ctx.ensureCanonicalMusicProject(project);
    return currentRevision();
  }
  async function uploadImage(file, role, projectId, confirmedAt, revision, target, targetKey) {
    const consentedFile = state.consent?.files?.find(item => item.file === file && item.role === role);
    const actualSha256 = await sha256File(file);
    if (!consentedFile || consentedFile.sha256 !== actualSha256) throw new Error('بایت‌های تصویر با checksum همان فایل مورد رضایت برابر نیستند.');
    const response = await state.ctx.v7Fetch('/api/v1/music/covers/assets', { method: 'POST', headers: {
      'content-type': 'application/octet-stream', 'Idempotency-Key': `cover-upload-${crypto.randomUUID()}`,
      'X-Cover-Project-ID': projectId, 'X-Cover-Asset-Kind': role, 'X-Expected-Revision': String(revision),
      'X-Cover-Local-Consent': 'yes', 'X-Cover-Storage-Consent-At': confirmedAt,
      'X-Cover-Storage-Consent-Project-ID': projectId, 'X-Cover-Storage-Consent-Filename': encodeURIComponent(file.name),
      'X-Cover-Storage-Consent-Target-Key': targetKey, 'X-Cover-Target': JSON.stringify(target),
      'X-Cover-Storage-Consent-Size-Bytes': String(file.size), 'X-Cover-Storage-Consent-Sha256': actualSha256, 'X-Cover-Filename': encodeURIComponent(file.name),
      'X-Cover-Mime-Type': file.type,
    }, body: file });
    const data = await response.json(); state.revision = data.revision; return data.asset;
  }
  function buildPayload(project, target, references, coverAssetId = null) {
    syncFormState();
    return {
      projectId: project.id, target, audioVersionId: target.audioVersionId, title: project.title,
      prompt: state.prompt, refinedPrompt: state.refinedPrompt, promptParts: { ...state.fields, includeText: state.includeText, includeLogo: state.includeLogo },
      mode: state.mode, aspectRatio: state.aspectRatio, generationType: state.generationType, references,
      coverAssetId: coverAssetId || undefined, parentCoverId: state.parentCoverId || undefined,
      importedFrom: state.sourceClaim === 'suno-visuals' ? 'suno-visuals' : undefined,
      expectedRevision: state.revision,
    };
  }
  function selectedRefs() { return state.refs.map(ref => ({ assetId: ref.assetId, role: ref.role })).filter(ref => ref.assetId); }
  async function uploadRefs(projectId, revision, confirmedAt, target, targetKey) {
    for (const ref of state.refs) {
      if (!ref.assetId) { const asset = await uploadImage(ref.file, 'reference', projectId, confirmedAt, revision, target, targetKey); ref.assetId = asset.id; revision = state.revision; state.assets = [...state.assets.filter(a => a.id !== asset.id), asset]; }
    }
    return { references: selectedRefs(), revision };
  }
  function selectedCover() { return state.covers.find(cover => cover.id === state.selectedCoverId) || null; }
  function promptPartsCurrent() { syncFormState(); return { ...state.fields, includeText: state.includeText, includeLogo: state.includeLogo }; }
  async function saveDraft() {
    syncFormState(); const project = selectedProject(); if (!project) return updateNotice('ابتدا یک پروژهٔ موسیقی انتخاب کنید.', true);
    if (state.refs.length && !consentValid()) return updateNotice('برای ذخیرهٔ مراجع، رضایت خصوصی را برای همین فایل‌ها و پروژه ثبت کنید.', true);
    state.busy = true; setBusyButtons(true); updateNotice('در حال ثبت draft در registry مرکزی…');
    try {
      const target = targetFor(project); const targetKey = await targetFingerprint(project, target);
      let revision = await ensureProject(project); const references = state.refs.length ? await uploadRefs(project.id, revision, state.consent.confirmedAt, target, targetKey) : { references: [], revision };
      state.revision = references.revision; const payload = buildPayload(project, target, references.references);
      const result = await state.ctx.v7Api('/api/v1/music/covers', { method: 'POST', headers: { 'Idempotency-Key': `cover-draft-${crypto.randomUUID()}` }, body: JSON.stringify(payload) });
      state.revision = result.revision; state.loadedFor = ''; await loadRegistry(true); updateNotice('پیش‌نویس prompt در registry مرکزی Portal ثبت شد؛ تولید یا ارسال به provider انجام نشد.');
      clearReferenceFiles(); clearConsent(); paintReferences(); paintCandidatePreview(); syncConsentUI();
    } catch (error) { updateNotice(`ثبت draft متوقف شد: ${error.data?.error || error.message}`, true); }
    finally { state.busy = false; setBusyButtons(false); }
  }
  async function importCandidate() {
    syncFormState(); const project = selectedProject(); if (!project) return updateNotice('ابتدا یک پروژهٔ موسیقی انتخاب کنید.', true);
    if (!state.candidateFile) return updateNotice('یک تصویر PNG، JPEG یا WebP برای candidate انتخاب کنید.', true);
    if (!consentValid()) return updateNotice('ثبت candidate به رضایت خصوصی برای همان تصویر و پروژه نیاز دارد.', true);
    state.busy = true; setBusyButtons(true); updateNotice('در حال ذخیرهٔ خصوصی تصویر و ثبت candidate در registry مرکزی…');
    try {
      const target = targetFor(project); const targetKey = await targetFingerprint(project, target);
      let revision = await ensureProject(project); const references = state.refs.length ? await uploadRefs(project.id, revision, state.consent.confirmedAt, target, targetKey) : { references: [], revision };
      revision = references.revision; const candidateAsset = await uploadImage(state.candidateFile, 'candidate', project.id, state.consent.confirmedAt, revision, target, targetKey);
      state.assets = [...state.assets.filter(a => a.id !== candidateAsset.id), candidateAsset];
      const payload = buildPayload(project, target, references.references, candidateAsset.id);
      const result = await state.ctx.v7Api('/api/v1/music/covers', { method: 'POST', headers: { 'Idempotency-Key': `cover-candidate-${crypto.randomUUID()}` }, body: JSON.stringify(payload) });
      state.revision = result.revision; state.loadedFor = ''; await loadRegistry(true);
      updateNotice(`تصویر candidate ثبت شد. منبع: ورود دستی${result.cover.sourceClaim ? '؛ ادعای کاربر دربارهٔ Suno تأیید نشده است' : ''}. هیچ sync یا تولیدی انجام نشده است.`);
      releaseFileUrls(); state.consent = null; state.sourceClaim = ''; paintBuilder();
    } catch (error) { updateNotice(`ورود candidate متوقف شد: ${error.data?.error || error.message}`, true); }
    finally { state.busy = false; setBusyButtons(false); }
  }
  function setBusyButtons(busy) { ['#coverSaveDraft', '#coverImportCandidate'].forEach(selector => { const button = q(selector); if (button) button.disabled = busy; }); }
  async function approve(coverId) {
    const cover = state.covers.find(item => item.id === coverId); if (!cover) return;
    if (!targetMatchesSelection(cover)) return updateNotice('ابتدا پروژه، آهنگ و نسخهٔ دقیق همین candidate را انتخاب کنید.', true);
    if (!global.confirm(`کاور «${cover.songTitle}» برای نسخهٔ صوتی انتخاب‌شده تأیید شود؟ این فقط تأیید داخل Portal است.`)) return;
    try { const revision = await currentRevision(); const result = await state.ctx.v7Api(`/api/v1/music/covers/${encodeURIComponent(coverId)}/approve`, { method: 'POST', headers: { 'Idempotency-Key': `cover-approve-${crypto.randomUUID()}` }, body: JSON.stringify({ expectedRevision: revision, targetKey: cover.targetKey }) }); state.revision = result.revision; state.loadedFor = ''; await loadRegistry(true); updateNotice('Candidate برای target دقیق تأیید شد؛ provider فراخوانی نشد.'); }
    catch (error) { updateNotice(`تأیید انجام نشد: ${error.data?.error || error.message}`, true); }
  }
  async function apply(coverId) {
    const cover = state.covers.find(item => item.id === coverId); if (!cover) return;
    if (!targetMatchesSelection(cover)) return updateNotice('ابتدا پروژه، آهنگ و نسخهٔ دقیق همین candidate را انتخاب کنید.', true);
    if (!global.confirm(`کاور تأییدشدهٔ «${cover.songTitle}» را فقط به هدف ${cover.target.audioVersionId} اعمال می‌کنید؟ تاریخچه حفظ می‌شود.`)) return;
    try {
      let revision = await currentRevision();
      let result;
      try { result = await state.ctx.v7Api(`/api/v1/music/covers/${encodeURIComponent(coverId)}/apply`, { method: 'POST', headers: { 'Idempotency-Key': `cover-apply-${crypto.randomUUID()}` }, body: JSON.stringify({ expectedRevision: revision, targetKey: cover.targetKey }) }); }
      catch (error) {
        if (error.data?.error !== 'cover_replacement_confirmation_required' || !error.data.currentCoverId) throw error;
        if (!global.confirm('کاور فعلی همین آهنگ/حساب/نسخه جایگزین می‌شود و رکورد تاریخی آن باقی می‌ماند. تأیید می‌کنید؟')) return;
        revision = await currentRevision();
        result = await state.ctx.v7Api(`/api/v1/music/covers/${encodeURIComponent(coverId)}/apply`, { method: 'POST', headers: { 'Idempotency-Key': `cover-apply-replace-${crypto.randomUUID()}` }, body: JSON.stringify({ expectedRevision: revision, targetKey: cover.targetKey, replaceCurrentCoverId: error.data.currentCoverId }) });
      }
      state.revision = result.revision; state.loadedFor = ''; await loadRegistry(true); updateNotice(`کاور «${cover.songTitle}» در registry محلی Portal روی هدف انتخاب‌شده اعمال شد؛ کتابخانهٔ Suno تغییر نکرده است.`);
    } catch (error) { updateNotice(`اعمال کاور انجام نشد: ${error.data?.error || error.message}`, true); }
  }
  function startEdit(coverId) {
    const cover = state.covers.find(item => item.id === coverId); if (!cover) return;
    state.selectedCoverId = coverId; state.parentCoverId = cover.id; state.generationType = 'edit';
    state.prompt = cover.prompt || ''; state.refinedPrompt = cover.refinedPrompt || '';
    state.fields = { ...state.fields, ...(cover.promptParts || {}) };
    state.mode = cover.mode || 'Standard'; state.aspectRatio = cover.aspectRatio || '1:1';
    const type = q('#coverGenerationType'); if (type) { const option = type.querySelector('option[value="edit"]'); if (option) option.disabled = false; type.value = 'edit'; }
    const mode = q('#coverMode'); if (mode) mode.value = state.mode;
    const ratio = q('#coverRatio'); if (ratio) ratio.value = state.aspectRatio;
    const includeText = q('#coverIncludeText'); if (includeText) includeText.checked = state.fields.includeText === true;
    const includeLogo = q('#coverIncludeLogo'); if (includeLogo) includeLogo.checked = state.fields.includeLogo === true;
    const parent = q('#coverPrompt'); if (parent) parent.value = state.prompt;
    const refined = q('#coverRefinedPrompt'); if (refined) refined.value = state.refinedPrompt;
    FIELDS.forEach(([key]) => { const input = q(`[data-cover-field="${key}"]`); if (input) input.value = state.fields[key] || ''; });
    updateNotice('فرم ویرایش به‌صورت draft فرزند آماده شد. تصویر اصلی و تاریخچه دست‌نخورده می‌مانند؛ برای candidate تازه یک تصویر ویرایش‌شده را وارد کنید.');
    q('#coverArtLab')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
  function fillSongContext() {
    syncFormState(); const project = selectedProject(); if (!project) return updateNotice('برای استفاده از context، یک آهنگ انتخاب کنید.', true);
    const context = contextFor(project); FIELDS.forEach(([key]) => { const input = q(`[data-cover-field="${key}"]`); if (input) input.value = state.fields[key] || ''; });
    updateNotice(context ? `فقط عنوان/سبک و metadata موجود برای «${project.title}» وارد شد؛ متن کامل lyrics خودکار وارد نشده است.` : 'فقط context موجود پروژه استفاده شد؛ دادهٔ سبک یا mood ثبت‌شده پیدا نشد.');
  }
  function useApprovedPreset() {
    const approved = state.covers.find(cover => ['approved', 'applied'].includes(cover.status));
    if (!approved) return updateNotice('برای این پروژه هنوز preset تأییدشده‌ای وجود ندارد؛ از یک preset قابل‌ویرایش یا prompt تازه استفاده کنید.', true);
    state.fields.style = approved.promptParts?.style || approved.refinedPrompt || approved.prompt || '';
    const style = q('[data-cover-field="style"]'); if (style) style.value = state.fields.style;
    updateNotice('متن سبک از یک preset تأییدشده بارگذاری شد و قابل‌ویرایش است؛ تصویر تأییدشده تغییر نمی‌کند.');
  }
  function exportPrompt() {
    syncFormState(); const project = selectedProject(); const prompt = state.refinedPrompt || state.prompt || promptFromFields();
    const packageData = { schemaVersion: 'portal-cover-prompt/1', projectId: project?.id || null, songTitle: project?.title || null, provider: 'suno-visuals', providerStatus: 'not_connected', mode: state.mode, aspectRatio: state.aspectRatio, generationType: state.generationType, prompt, promptParts: promptPartsCurrent(), referenceCount: state.refs.length, source: 'local prompt draft; no provider request sent', createdAt: new Date().toISOString() };
    state.ctx.download(`cover-prompt-${project?.id || 'draft'}.json`, JSON.stringify(packageData, null, 2), 'application/json');
  }
  function setFiles(files) {
    state.refs.forEach(ref => { if (ref.url) URL.revokeObjectURL(ref.url); }); state.refs = [];
    clearConsent();
    const list = [...(files || [])]; if (list.length > 4) { const input = q('#coverReferences'); if (input) input.value = ''; updateNotice('بیش از چهار مرجع انتخاب شده؛ تعداد مجاز چهار فایل است.', true); return; }
    for (const [index, file] of list.entries()) {
      if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type) || file.size > 15 * 1024 * 1024) { updateNotice(`قالب یا اندازهٔ ${file.name} مجاز نیست؛ PNG، JPEG یا WebP تا ۱۵ MiB انتخاب کنید.`, true); state.refs = []; const input = q('#coverReferences'); if (input) input.value = ''; return; }
      state.refs.push({ file, role: ROLES[index % ROLES.length][0], url: URL.createObjectURL(file), assetId: null });
    }
    clearConsent(); paintReferences(); updateNotice(state.refs.length ? `${state.refs.length} مرجع فقط در مرورگر انتخاب شد؛ برای ذخیره باید رضایت خصوصی را ثبت کنید.` : 'تصویر مرجعی انتخاب نشده است.');
  }
  function bind(projects, ctx) {
    state.ctx = { ...ctx, projects };
    const project = selectedProject(projects); if (project && !state.projectId) state.projectId = project.id;
    const projectSelect = q('#coverProject');
    if (projectSelect) projectSelect.addEventListener('change', () => {
      if (state.projectId !== projectSelect.value) { releaseRemoteUrls(); resetPrompt(); state.projectId = projectSelect.value; state.selectedAudioVersionId = ''; state.canonicalSongId = ''; state.providerId = 'portal-local'; state.providerAccountId = ''; state.providerSongId = ''; state.loadedFor = ''; state.covers = []; state.assets = []; state.applications = []; state.audioTargets = []; state.revision = 0; ctx.renderMusic(); }
    });
    q('#coverNew')?.addEventListener('click', () => { resetPrompt(); state.loadedFor = ''; updateNotice('فرم تازه برای همین آهنگ آماده شد؛ draft قبلی حذف یا تغییر نمی‌کند.'); paintGallery(); paintStatus(); });
    q('#coverMagic')?.addEventListener('click', () => { syncFormState(); state.prompt = promptFromFields(); const prompt = q('#coverPrompt'); if (prompt) prompt.value = state.prompt; updateNotice('Magic Prompt به‌صورت محلی از فیلدهای بالا ترکیب شد؛ هیچ مدل یا provider فراخوانی نشد.'); });
    q('#coverUseContext')?.addEventListener('click', fillSongContext);
    q('#coverApprovedPreset')?.addEventListener('click', useApprovedPreset);
    q('#coverExportPrompt')?.addEventListener('click', exportPrompt);
    q('#coverSaveDraft')?.addEventListener('click', saveDraft);
    q('#coverImportCandidate')?.addEventListener('click', importCandidate);
    q('#coverEditSelected')?.addEventListener('click', () => { const cover = selectedCover(); if (cover) startEdit(cover.id); else updateNotice('ابتدا یک رکورد از gallery انتخاب کنید.', true); });
    q('#coverPrompt')?.addEventListener('input', event => { state.prompt = event.target.value; });
    q('#coverRefinedPrompt')?.addEventListener('input', event => { state.refinedPrompt = event.target.value; });
    FIELDS.forEach(([key]) => q(`[data-cover-field="${key}"]`)?.addEventListener('input', event => { state.fields[key] = event.target.value; }));
    q('#coverMode')?.addEventListener('change', event => { state.mode = event.target.value; });
    q('#coverRatio')?.addEventListener('change', event => { state.aspectRatio = event.target.value; });
    const editOption = q('#coverGenerationType option[value="edit"]'); if (editOption) editOption.disabled = !state.parentCoverId;
    q('#coverGenerationType')?.addEventListener('change', event => { if (event.target.value === 'edit' && !state.parentCoverId) { event.target.value = 'new'; state.generationType = 'new'; return updateNotice('برای edit، ابتدا از Gallery گزینهٔ «ساخت نسخهٔ ویرایش» را روی یک رکورد انتخاب کنید.', true); } state.generationType = event.target.value; if (state.generationType !== 'edit') { state.parentCoverId = ''; const option = event.target.querySelector('option[value="edit"]'); if (option) option.disabled = true; } });
    q('#coverIncludeText')?.addEventListener('change', event => { state.includeText = event.target.checked; });
    q('#coverIncludeLogo')?.addEventListener('change', event => { state.includeLogo = event.target.checked; });
    qa('[data-cover-chip]').forEach(button => button.addEventListener('click', () => { const key = button.dataset.coverChip; state.fields[key] = button.dataset.coverValue; const input = q(`[data-cover-field="${key}"]`); if (input) input.value = state.fields[key]; }));
    qa('[data-cover-style]').forEach(button => button.addEventListener('click', () => { const style = STYLES.find(item => item.id === button.dataset.coverStyle); if (!style) return; state.fields.style = style.value; const input = q('[data-cover-field="style"]'); if (input) input.value = style.value; updateNotice(`Preset «${style.label}» انتخاب شد و همچنان قابل ویرایش است.`); }));
    q('#coverReferences')?.addEventListener('change', event => setFiles(event.target.files));
    q('#coverReferenceList')?.addEventListener('change', event => { const select = event.target.closest('[data-cover-ref-role]'); if (!select) return; const ref = state.refs[Number(select.dataset.coverRefRole)]; if (ref) { ref.role = select.value; clearConsent(); } });
    q('#coverReferenceList')?.addEventListener('click', event => { const button = event.target.closest('[data-cover-remove-ref]'); if (!button) return; const index = Number(button.dataset.coverRemoveRef); const ref = state.refs[index]; if (ref?.url) URL.revokeObjectURL(ref.url); state.refs.splice(index, 1); clearConsent(); paintReferences(); });
    q('#coverCandidateFile')?.addEventListener('change', event => {
      if (state.candidateUrl) URL.revokeObjectURL(state.candidateUrl); state.candidateFile = event.target.files?.[0] || null; state.candidateUrl = '';
      if (state.candidateFile && !['image/png', 'image/jpeg', 'image/webp'].includes(state.candidateFile.type)) { state.candidateFile = null; event.target.value = ''; updateNotice('قالب تصویر باید PNG، JPEG یا WebP باشد.', true); }
      else if (state.candidateFile && state.candidateFile.size > 15 * 1024 * 1024) { state.candidateFile = null; event.target.value = ''; updateNotice('حداکثر اندازهٔ هر تصویر ۱۵ MiB است.', true); }
      else if (state.candidateFile) state.candidateUrl = URL.createObjectURL(state.candidateFile);
      clearConsent(); paintCandidatePreview();
    });
    q('#coverSourceSuno')?.addEventListener('change', event => { state.sourceClaim = event.target.checked ? 'suno-visuals' : ''; });
    q('#coverStorageConsent')?.addEventListener('change', async event => {
      if (!event.target.checked) { state.consent = null; return; }
      if (!state.refs.length && !state.candidateFile) { event.target.checked = false; updateNotice('ابتدا یک یا چند فایل تصویری انتخاب کنید؛ رضایت فقط برای فایل‌های حاضر ثبت می‌شود.', true); return; }
      try { targetFor(selectedProject()); } catch (error) { event.target.checked = false; updateNotice(error.message, true); return; }
      const signature = fileSignature(); const files = selectedConsentFiles(); event.target.disabled = true;
      updateNotice('در حال محاسبهٔ checksum محلی فایل‌ها؛ هیچ فایلی هنوز آپلود نشده است.');
      try {
        const records = await Promise.all(files.map(async item => ({ ...item, sha256: await sha256File(item.file) })));
        if (signature !== fileSignature() || records.length !== selectedConsentFiles().length || records.some((item, index) => item.file !== selectedConsentFiles()[index].file)) throw new Error('انتخاب فایل یا target هنگام ثبت consent تغییر کرد.');
        state.consent = { signature, confirmedAt: new Date().toISOString(), files: records };
        updateNotice('رضایت خصوصی برای نام، اندازه، SHA-256 و target فعلی ثبت شد؛ فایل فقط به Portal خصوصی می‌رود و اعتبار consent پنج دقیقه است.');
      } catch (error) { state.consent = null; event.target.checked = false; updateNotice(`ثبت رضایت انجام نشد: ${error.message}`, true); }
      finally { event.target.disabled = false; }
    });
    qa('[data-cover-ref-role]').forEach(select => select.addEventListener('change', () => clearConsent()));
    setBusyButtons(state.busy); paintTargetControls(selectedProject()); paintStatus(); paintCandidatePreview(); paintGallery();
    loadCapabilities(); loadRegistry(false);
  }
  function open(projectId) {
    if (projectId && state.projectId !== projectId) { releaseRemoteUrls(); resetPrompt(); state.loadedFor = ''; state.covers = []; state.assets = []; state.applications = []; }
    if (projectId) state.projectId = projectId;
    if (!location.hash.startsWith('#/music')) { location.hash = '#/music'; return; }
    state.ctx?.renderMusic?.();
    setTimeout(() => q('#coverArtLab')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 50);
  }
  function scroll() { q('#coverArtLab')?.scrollIntoView({ behavior: 'smooth', block: 'start' }); }

  global.PortalCoverArtLab = { render, bind, open, scroll, selectedProjectId: () => state.projectId };
})(window);
