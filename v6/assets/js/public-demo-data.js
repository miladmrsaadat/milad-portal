/* Public demo fixture: synthetic content only. No owner or workspace records. */
(function (global) {
  'use strict';

  if (global.__PORTAL_PUBLIC_DEMO__ === true) {
    const createMemoryStorage = () => {
      const values = new Map();
      return {
        get length() { return values.size; },
        key(index) { return Array.from(values.keys())[index] ?? null; },
        getItem(key) { return values.has(String(key)) ? values.get(String(key)) : null; },
        setItem(key, value) { values.set(String(key), String(value)); },
        removeItem(key) { values.delete(String(key)); },
        clear() { values.clear(); },
      };
    };
    try { Object.defineProperty(global, 'localStorage', { configurable: true, value: createMemoryStorage() }); } catch (_) {
      try { Object.defineProperty(global.Storage.prototype, 'setItem', { configurable: true, value() {} }); Object.defineProperty(global.Storage.prototype, 'getItem', { configurable: true, value() { return null; } }); } catch (_) {}
    }
    try { Object.defineProperty(global, 'sessionStorage', { configurable: true, value: createMemoryStorage() }); } catch (_) {}
    try { Object.defineProperty(global, 'indexedDB', { configurable: true, value: undefined }); } catch (_) {}

    const nativeFetch = global.fetch.bind(global);
    global.fetch = (input, init = {}) => {
      let url;
      try { url = new URL(typeof input === 'string' ? input : input.url, global.location.href); } catch (_) { return Promise.reject(new TypeError('Blocked invalid request in public demo.')); }
      const method = String(init.method || (typeof input === 'object' && input.method) || 'GET').toUpperCase();
      if (url.origin !== global.location.origin || method !== 'GET') return Promise.reject(new TypeError('Public demo permits only same-origin GET requests.'));
      return nativeFetch(input, { ...init, credentials: 'omit' });
    };
    if (global.navigator && typeof global.navigator.sendBeacon === 'function') {
      try { Object.defineProperty(global.navigator, 'sendBeacon', { configurable: true, value() { return false; } }); } catch (_) {}
    }
    const lockFileInputs = () => document.querySelectorAll('input[type="file"]').forEach((input) => { input.disabled = true; input.setAttribute('aria-disabled', 'true'); });
    const lockExternalLinks = () => document.querySelectorAll('a[href]').forEach((link) => {
      try {
        if (new URL(link.href, global.location.href).origin !== global.location.origin) {
          link.setAttribute('aria-disabled', 'true'); link.setAttribute('tabindex', '-1');
          link.classList.add('public-demo-blocked'); link.title = 'پیوند بیرونی در دموی عمومی غیرفعال است';
        }
      } catch (_) { link.setAttribute('aria-disabled', 'true'); link.classList.add('public-demo-blocked'); }
    });
    const lockPublicDemoControls = () => { lockFileInputs(); lockExternalLinks(); };
    lockPublicDemoControls();
    if (global.MutationObserver) new MutationObserver(lockPublicDemoControls).observe(document.documentElement, { childList: true, subtree: true });
    document.addEventListener('click', (event) => {
      const link = event.target.closest && event.target.closest('a[href]');
      if (!link) return;
      try { if (new URL(link.href, global.location.href).origin !== global.location.origin) { event.preventDefault(); event.stopImmediatePropagation(); } } catch (_) { event.preventDefault(); event.stopImmediatePropagation(); }
    }, true);
    document.addEventListener('drop', (event) => { if (event.dataTransfer && event.dataTransfer.files && event.dataTransfer.files.length) { event.preventDefault(); event.stopImmediatePropagation(); } }, true);
  }

  const DAY = 86400000;
  const now = Date.now();
  const ago = (days) => new Date(now - days * DAY).toISOString();

  const SPECIALTIES = [
    { id: 'tech', code: '01', name: 'توسعهٔ فناوری', en: 'TECH DEVELOPMENT', accent: '#38bdf8', girl: '01', media: '01-tech-developer', stage: true, blurb: 'نمونه‌های ساختگی محصول و زیرساخت.' },
    { id: 'automation', code: '02', name: 'اتوماسیون', en: 'AUTOMATION', accent: '#a78bfa', girl: '02', media: '02-automation-specialist', stage: true, blurb: 'گردش‌کارهای نمونه و غیرقابل‌اجرا.' },
    { id: 'market', code: '04', name: 'تحقیق بازار', en: 'MARKET RESEARCH', accent: '#34d399', girl: '04', media: '04-market-researcher', stage: true, blurb: 'داده‌های فرضی برای نمایش رابط.' },
    { id: 'medical', code: '05', name: 'هوش مصنوعی پزشکی', en: 'MEDICAL AI', accent: '#22d3ee', girl: '05', media: '05-medical-ai-specialist', stage: true, blurb: 'پروژه‌های کاملاً ساختگی.' },
    { id: 'cyber', code: '06', name: 'امنیت سایبری', en: 'CYBERSECURITY', accent: '#fb7185', girl: '06', media: '06-cybersecurity-specialist', stage: true, blurb: 'سناریوهای فرضی امنیتی.' },
    { id: 'uiux', code: '07', name: 'طراحی UI/UX', en: 'UI / UX DESIGN', accent: '#f0abfc', girl: '07', media: '07-ui-ux-designer', stage: true, blurb: 'نمونه‌های طراحی رابط.' },
    { id: 'music', code: '08', name: 'موسیقی و صدا', en: 'MUSIC & AUDIO', accent: '#e879f9', girl: '08', media: '08-music-audio-producer', stage: true, blurb: 'نمونه‌های ساختگی پروژهٔ صوتی؛ بدون فایل صوتی.' },
    { id: 'graphic', code: '09', name: 'گرافیک و ویدئو', en: 'GRAPHIC & VIDEO', accent: '#fbbf24', girl: '09', media: '09-graphic-video-director', stage: true, blurb: 'نمونه‌های بصری فرضی.' },
    { id: 'content', code: '10', name: 'استراتژی محتوا', en: 'CONTENT STRATEGY', accent: '#93c5fd', girl: '10', media: '10-content-strategist', stage: true, blurb: 'ایده‌های ساختگی محتوا.' },
    { id: 'ops', code: '03', name: 'مدیریت پروژه', en: 'PROJECT MANAGEMENT', accent: '#e8b867', girl: '03', media: null, stage: false, blurb: 'نمونه‌های برنامه‌ریزی و پیگیری.' },
  ];
  const SPEC = Object.fromEntries(SPECIALTIES.map((item) => [item.id, item]));
  const ASSIGNEES = [
    { id: 'manual_demo', name: 'دستیار نمایشی', short: 'Demo', mark: 'D', color: '#83c8ff' },
    { id: 'review_demo', name: 'بازبین نمایشی', short: 'Review', mark: 'R', color: '#a78bfa' },
    { id: 'studio_demo', name: 'استودیوی نمونه', short: 'Studio', mark: 'S', color: '#e879f9' },
  ];
  const AI = Object.fromEntries(ASSIGNEES.map((item) => [item.id, item]));
  const TASK_STATUS = {
    draft: { name: 'پیش‌نویس', color: '#94a3b8', order: 0 },
    referred: { name: 'در صف', color: '#a78bfa', order: 1 },
    accepted: { name: 'پذیرفته‌شده', color: '#60a5fa', order: 2 },
    assigned: { name: 'واگذارشده', color: '#22d3ee', order: 3 },
    progress: { name: 'در حال اجرا', color: '#fbbf24', order: 4 },
    done: { name: 'انجام‌شده', color: '#34d399', order: 5 },
    archived: { name: 'بایگانی', color: '#64748b', order: 6 },
  };
  const PROJECT_STATUS = {
    idea: { name: 'ایده', color: '#a78bfa' }, active: { name: 'در جریان', color: '#22d3ee' },
    review: { name: 'در بازبینی', color: '#fbbf24' }, blocked: { name: 'متوقف', color: '#fb7185' },
    done: { name: 'تمام‌شده', color: '#34d399' }, archived: { name: 'بایگانی', color: '#64748b' },
  };
  const PRIORITY = {
    low: { name: 'کم', color: '#9ca3af' }, normal: { name: 'عادی', color: '#60a5fa' },
    high: { name: 'مهم', color: '#fbbf24' }, urgent: { name: 'فوری', color: '#fb7185' },
  };
  const MONTHS = ['فروردین', 'اردیبهشت', 'خرداد', 'تیر', 'مرداد', 'شهریور', 'مهر', 'آبان', 'آذر', 'دی', 'بهمن', 'اسفند'];
  const WORKSPACES = [
    { name: 'استودیوی نمونه', sub: 'Demo Studio', mark: 'DS', color: '#e879f9', url: '#/music', owner: false },
    { name: 'مدیریت نمونه', sub: 'Demo Projects', mark: 'DP', color: '#38bdf8', url: '#/registry', owner: false },
    { name: 'میز نمایشی', sub: 'Demo Desk', mark: 'DD', color: '#a78bfa', url: '#/dashboard', owner: false },
  ];
  const IMPORT_COLUMNS = ['id', 'title', 'aliases', 'kind', 'specialtyId', 'assigneeId', 'progress', 'status', 'priority', 'latestUpdate', 'source', 'verified', 'notes'];
  let sequence = 0;
  const uid = (prefix) => `${prefix}-demo-${(++sequence).toString(36)}`;

  function seedState() {
    const projectSeed = [
      ['demo_project_01', 'داشبورد نمونهٔ وضعیت سرویس‌ها', 'tech', 68, 'active', 'high', 2],
      ['demo_project_02', 'گردش‌کار آزمایشی گزارش هفتگی', 'automation', 42, 'active', 'normal', 4],
      ['demo_project_03', 'پژوهش فرضی تجربهٔ کاربران', 'market', 55, 'review', 'normal', 6],
      ['demo_project_04', 'استودیوی صوتی نمایشی', 'music', 31, 'active', 'normal', 3],
      ['demo_project_05', 'نمونهٔ بازطراحی رابط', 'uiux', 82, 'review', 'high', 1],
      ['demo_project_06', 'طرح محتوای ساختگی', 'content', 24, 'idea', 'low', 8],
    ];
    const projects = projectSeed.map(([id, title, specialtyId, progress, status, priority, days], index) => ({
      id, slug: id, title, aliases: [], kind: specialtyId === 'music' ? 'music' : 'project', specialtyId,
      assigneeId: index % 3 === 0 ? 'studio_demo' : index % 2 ? 'review_demo' : 'manual_demo',
      progress, status, priority, latestUpdate: ago(days), updatedAt: ago(days),
      notes: 'دادهٔ ساختگی برای نمایش؛ هیچ پروژهٔ واقعی را توصیف نمی‌کند.', source: 'نمونهٔ ساختگی',
      verified: false, sample: true, links: [], tasks: [], versions: specialtyId === 'music' ? [
        { id: 'demo_version_1', title: 'نسخهٔ نمایشی ۱', progress: 35, note: 'ساختگی؛ بدون فایل صوتی' },
        { id: 'demo_version_2', title: 'نسخهٔ نمایشی ۲', progress: 62, note: 'ساختگی؛ بدون فایل صوتی' },
      ] : [], screenshot: null, createdAt: ago(days + 20),
    }));
    const tasks = [
      ['demo_task_01', 'بازبینی چیدمان نمونه', 'review_demo', 'progress', 'normal', 'uiux', 2],
      ['demo_task_02', 'مرور داده‌های فرضی', 'manual_demo', 'done', 'low', 'market', 4],
      ['demo_task_03', 'آماده‌سازی فهرست نمایشی', 'studio_demo', 'draft', 'normal', 'music', 6],
      ['demo_task_04', 'بررسی سناریوی نمونه', 'review_demo', 'assigned', 'high', 'cyber', 8],
      ['demo_task_05', 'تنظیم متن آزمایشی', 'manual_demo', 'referred', 'low', 'content', 10],
      ['demo_task_06', 'مرور داشبورد ساختگی', 'studio_demo', 'done', 'normal', 'tech', 12],
    ].map(([id, title, assigneeId, status, priority, specialtyId, days]) => ({
      id, title, assigneeId, specialtyId, priority, status, createdAt: ago(days), updatedAt: ago(days),
      completedAt: status === 'done' ? ago(Math.max(1, days - 1)) : null,
      referredAt: ['referred', 'accepted', 'assigned', 'progress', 'done'].includes(status) ? ago(days) : null,
      sample: true, source: 'نمونهٔ ساختگی', history: [{ at: ago(days), ev: 'created', to: 'draft' }],
    }));
    return {
      version: 6, projects, tasks,
      finance: { sample: true, verified: false, unit: 'واحد فرضی', source: 'ارقام ساختگی برای نمایش', months: MONTHS.map((month, i) => ({ month, revenue: i < 5 ? [18, 21, 19, 24, 22][i] : null, cost: i < 5 ? [11, 13, 12, 14, 15][i] : null, ...(i < 5 ? { profit: [7, 8, 7, 10, 7][i] } : {}) })) },
      settings: { night: false, motion: true, showSample: true, financeUnlocked: false },
      calendar: {}, createdAt: now,
    };
  }

  global.PORTAL_DATA = { SPECIALTIES, SPEC, ASSIGNEES, AI, TASK_STATUS, PROJECT_STATUS, PRIORITY, WORKSPACES, MONTHS, IMPORT_COLUMNS, seedState, uid, DAY };
})(window);
