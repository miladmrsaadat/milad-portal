/* ==========================================================================
   MILAD AI COMMAND PORTAL v6 — data model & seed fixtures
   Every record carries provenance. Demo rows are sample:true and are always
   labelled «نمایشی» in the UI. Unknown progress is null, never invented.
   ========================================================================== */
(function (global) {
  'use strict';

  const DAY = 86400000;
  const NOW = Date.now();
  const ago = (d) => new Date(NOW - d * DAY).toISOString();
  const at = (iso) => new Date(iso + 'T12:00:00+03:30').getTime();

  /* ------------------------------- specialties ------------------------------ */
  const SPECIALTIES = [
    { id: 'tech',       code: '01', name: 'توسعه فناوری',        en: 'TECH DEVELOPMENT',      accent: '#38bdf8', girl: '01', media: '01-tech-developer',        stage: true,  blurb: 'کدنویسی، محصولات وب و موبایل، زیرساخت و ابزارهای داخلی.' },
    { id: 'automation', code: '02', name: 'اتوماسیون',            en: 'AUTOMATION',            accent: '#a78bfa', girl: '02', media: '02-automation-specialist', stage: true,  blurb: 'جریان‌های کاری، اتصال ابزارها و حذف کارهای تکراری.' },
    { id: 'market',     code: '04', name: 'تحقیق بازار',          en: 'MARKET RESEARCH',       accent: '#34d399', girl: '04', media: '04-market-researcher',     stage: true,  blurb: 'تحلیل رقبا، تقاضا و فرصت‌های بازار خدمات و محصولات.' },
    { id: 'medical',    code: '05', name: 'هوش مصنوعی پزشکی',     en: 'MEDICAL AI',            accent: '#22d3ee', girl: '05', media: '05-medical-ai-specialist', stage: true,  blurb: 'ابزارهای تحلیل، آموزش و محتوای تخصصی حوزهٔ پزشکی.' },
    { id: 'cyber',      code: '06', name: 'امنیت سایبری',         en: 'CYBERSECURITY',         accent: '#fb7185', girl: '06', media: '06-cybersecurity-specialist', stage: true, blurb: 'پایش دسترسی‌ها، بازبینی دارایی‌ها و کاهش ریسک.' },
    { id: 'uiux',       code: '07', name: 'طراحی UI/UX',          en: 'UI / UX DESIGN',        accent: '#f0abfc', girl: '07', media: '07-ui-ux-designer',        stage: true,  blurb: 'تجربهٔ کاربری، سیستم طراحی و رابط‌های محصول.' },
    { id: 'music',      code: '08', name: 'موسیقی و صدا',         en: 'MUSIC & AUDIO',         accent: '#e879f9', girl: '08', media: '08-music-audio-producer',  stage: true,  blurb: 'ترانه، تنظیم، نسخه‌ها و کیفیت صدای پروژه‌های موسیقی.' },
    { id: 'graphic',    code: '09', name: 'گرافیک و ویدئو',       en: 'GRAPHIC & VIDEO',       accent: '#fbbf24', girl: '09', media: '09-graphic-video-director', stage: true, blurb: 'عکاسی، پوستر، تیزر و روایت تصویری برند.' },
    { id: 'content',    code: '10', name: 'استراتژی محتوا',       en: 'CONTENT STRATEGY',      accent: '#93c5fd', girl: '10', media: '10-content-strategist',    stage: true,  blurb: 'تقویم محتوا، روایت برند و انتشار چندکاناله.' },
    { id: 'ops',        code: '03', name: 'مدیریت پروژه',         en: 'PROJECT MANAGEMENT',    accent: '#e8b867', girl: '03', media: null,                      stage: false, blurb: 'برنامه‌ریزی، پیگیری تحویل، ریسک و هماهنگی تیم.' }
  ];
  const SPEC = Object.fromEntries(SPECIALTIES.map((s) => [s.id, s]));

  /* -------------------------------- assignees ------------------------------- */
  /* Order is contractual: Suno, GPT, Claude, Gemini, Google gravity, Muse, Manus, Kimi, Pinterest */
  const ASSIGNEES = [
    { id: 'suno',    name: 'Suno',           short: 'Suno',   mark: 'S',  color: '#ffd166' },
    { id: 'gpt',     name: 'GPT',            short: 'GPT',    mark: 'G',  color: '#10a37f' },
    { id: 'claude',  name: 'Claude',         short: 'Claude', mark: 'C',  color: '#d97757' },
    { id: 'gemini',  name: 'Gemini',         short: 'Gemini', mark: 'Ge', color: '#4f8cff' },
    { id: 'gravity', name: 'Google gravity', short: 'Gravity',mark: 'GG', color: '#8ab4f8' },
    { id: 'muse',    name: 'Muse',           short: 'Muse',   mark: 'M',  color: '#a78bfa' },
    { id: 'manus',   name: 'Manus',          short: 'Manus',  mark: 'Ma', color: '#e5e7eb' },
    { id: 'kimi',    name: 'Kimi',           short: 'Kimi',   mark: 'K',  color: '#7dd3fc' },
    { id: 'pinterest', name: 'Pinterest',    short: 'Pinterest', mark: 'P', color: '#e60023' }
  ];
  const AI = Object.fromEntries(ASSIGNEES.map((a) => [a.id, a]));

  /* -------------------------------- taxonomies ------------------------------ */
  const TASK_STATUS = {
    draft:    { name: 'پیش‌نویس',      color: '#94a3b8', order: 0 },
    referred: { name: 'در صف سارا',    color: '#a78bfa', order: 1 },
    accepted: { name: 'پذیرفته‌شده',   color: '#60a5fa', order: 2 },
    assigned: { name: 'واگذارشده',     color: '#22d3ee', order: 3 },
    progress: { name: 'در حال اجرا',   color: '#fbbf24', order: 4 },
    done:     { name: 'انجام‌شده',     color: '#34d399', order: 5 },
    archived: { name: 'بایگانی',       color: '#64748b', order: 6 }
  };
  const PROJECT_STATUS = {
    idea:     { name: 'ایده',          color: '#a78bfa' },
    active:   { name: 'در جریان',      color: '#22d3ee' },
    review:   { name: 'در بازبینی',    color: '#fbbf24' },
    blocked:  { name: 'متوقف',         color: '#fb7185' },
    done:     { name: 'تمام‌شده',      color: '#34d399' },
    archived: { name: 'بایگانی',       color: '#64748b' }
  };
  const PRIORITY = {
    low:    { name: 'کم',   color: '#9ca3af' },
    normal: { name: 'عادی', color: '#60a5fa' },
    high:   { name: 'مهم',  color: '#fbbf24' },
    urgent: { name: 'فوری', color: '#fb7185' }
  };

  /* --------------------------------- helpers -------------------------------- */
  let seq = 0;
  const uid = (p) => `${p}-${(++seq).toString(36)}${Math.random().toString(36).slice(2, 5)}`;

  function project(o) {
    return Object.assign({
      id: uid('prj'), slug: '', title: '', aliases: [], kind: 'project',
      specialtyId: 'tech', assigneeId: null, progress: null, status: 'active',
      priority: 'normal', latestUpdate: '', notes: '', source: '', verified: false,
      sample: false, links: [], tasks: [], versions: [], screenshot: null,
      createdAt: NOW, updatedAt: NOW
    }, o);
  }

  /* ------------------------------ real records ------------------------------ */
  const realProjects = [
    project({ id: 'prj-vierateb', slug: 'vierateb-portal', title: 'VieraTeb Portal', kind: 'software', specialtyId: 'medical', assigneeId: 'manus', status: 'active', priority: 'high', latestUpdate: at('2026-11-20'), updatedAt: at('2026-11-20'), source: 'فهرست اولیهٔ Codex', notes: '' }),
    project({ id: 'prj-persian-muse', slug: 'persian-muse-v1', title: 'PERSIAN_MUSE_V1', kind: 'music', specialtyId: 'music', assigneeId: 'suno', status: 'active', priority: 'high', latestUpdate: at('2026-11-18'), updatedAt: at('2026-11-18'), source: 'فهرست اولیهٔ Codex' }),
    project({ id: 'prj-miladsuno', slug: 'miladsuno', title: 'MiladSuno', kind: 'music', specialtyId: 'music', assigneeId: 'suno', status: 'active', priority: 'high', latestUpdate: at('2026-11-22'), updatedAt: at('2026-11-22'), source: 'فهرست اولیهٔ Codex' }),
    project({ id: 'prj-milagram', slug: 'milagram', title: 'Milagram', kind: 'software', specialtyId: 'tech', assigneeId: 'manus', status: 'active', priority: 'high', latestUpdate: at('2026-11-19'), updatedAt: at('2026-11-19'), source: 'فهرست اولیهٔ Codex' }),
    project({ id: 'prj-shahgol', slug: 'shahgol-duel', title: 'Shahgol Duel', kind: 'game', specialtyId: 'tech', assigneeId: 'manus', status: 'active', priority: 'normal', latestUpdate: at('2026-11-15'), updatedAt: at('2026-11-15'), source: 'فهرست اولیهٔ Codex' }),
    project({ id: 'prj-zang', slug: 'zang-e-akhar-sara', title: 'Zang-e-Akhar-Sara', kind: 'music', specialtyId: 'music', assigneeId: 'suno', status: 'active', priority: 'normal', latestUpdate: at('2026-11-12'), updatedAt: at('2026-11-12'), source: 'فهرست اولیهٔ Codex' }),
    project({ id: 'prj-sara-voice', slug: 'sara-voice-assistant', title: 'Sara Voice Assistant', kind: 'agent', specialtyId: 'automation', assigneeId: 'gpt', status: 'idea', priority: 'normal', latestUpdate: at('2026-11-10'), updatedAt: at('2026-11-10'), source: 'فهرست اولیهٔ Codex' }),
    project({ id: 'prj-idea-studio', slug: 'milad-idea-studio', title: 'Milad Idea Studio', kind: 'product', specialtyId: 'content', assigneeId: 'muse', status: 'active', priority: 'normal', latestUpdate: at('2026-11-08'), updatedAt: at('2026-11-08'), source: 'فهرست اولیهٔ Codex' })
  ];

  const musicLeads = [
    'باربد', 'زندگی سگی / فواید سگ بودن', 'پدرم، کجایی؟', 'کفن‌دزد', 'بیا بنویسیم',
    'وطن / مردم ایران', 'چاپلوسی نکنید…', 'دادگاه خدا', 'گله از زمونه'
  ].map((title, i) => project({
    id: 'prj-music-lead-' + (i + 1), slug: 'music-lead-' + (i + 1), title,
    kind: 'music', specialtyId: 'music', assigneeId: 'suno', status: 'idea', priority: 'normal',
    latestUpdate: at('2026-10-' + String(12 + i).padStart(2, '0')), updatedAt: at('2026-10-' + String(12 + i).padStart(2, '0')),
    source: 'فهرست اولیهٔ موسیقی — نیازمند تأیید', aliases: title.indexOf('/') > -1 ? title.split('/').map((s) => s.trim()) : []
  }));

  /* ------------------------------ demo fixtures ----------------------------- */
  const demoSeed = [
    ['tech', 'داشبورد پایش سرورهای شرکت', 62, 'manus', 'active', 'high', 3],
    ['tech', 'ربات گزارش‌ساز هفتگی', 38, 'gpt', 'active', 'normal', 6],
    ['automation', 'جریان خودکار ارسال فاکتورها', 71, 'gpt', 'active', 'high', 2],
    ['automation', 'اتصال فرم تماس به CRM', 24, 'manus', 'review', 'normal', 9],
    ['market', 'تحقیق بازار خدمات پرترهٔ پزشکی', 45, 'gemini', 'active', 'high', 4],
    ['market', 'تحلیل رقبای محلی', 80, 'gpt', 'review', 'normal', 7],
    ['medical', 'دستیار تحلیل تصاویر بالینی', 33, 'manus', 'active', 'urgent', 5],
    ['medical', 'پایگاه دانش فتوگرافی پزشکی', 57, 'claude', 'active', 'normal', 11],
    ['cyber', 'بازبینی دسترسی حساب‌های ابری', 18, 'manus', 'blocked', 'urgent', 1],
    ['cyber', 'پایش دارایی‌های دیجیتال', 52, 'kimi', 'active', 'normal', 8],
    ['uiux', 'بازطراحی فرم رزرو نوبت', 66, 'claude', 'active', 'high', 3],
    ['uiux', 'سیستم طراحی تیرهٔ پورتال', 89, 'manus', 'review', 'normal', 10],
    ['music', 'شب‌های تهران — نسخهٔ دوم', 41, 'suno', 'active', 'normal', 2],
    ['music', 'تنظیم مجدد قطعهٔ قدیمی', 27, 'suno', 'review', 'low', 13],
    ['graphic', 'تیزر معرفی کلینیک', 74, 'manus', 'active', 'high', 4],
    ['graphic', 'بستهٔ پوستر پاییز', 95, 'claude', 'done', 'normal', 12],
    ['content', 'تقویم محتوایی ماهانه', 58, 'muse', 'active', 'normal', 6],
    ['content', 'کمپین ویدئوی کوتاه', 36, 'gemini', 'active', 'high', 9],
    ['ops', 'استقرار چرخهٔ بازبینی پروژه‌ها', 48, 'manus', 'review', 'normal', 7]
  ];
  const demoProjects = demoSeed.map(([spec, title, progress, ai, status, priority, days], i) => project({
    id: 'prj-demo-' + (i + 1), slug: 'demo-' + (i + 1), title, kind: 'project',
    specialtyId: spec, assigneeId: ai, progress, status, priority,
    latestUpdate: ago(days + 60), updatedAt: ago(days + 60), source: 'دادهٔ نمایشی', sample: true
  }));

  /* demo music works with versions (clearly sample) */
  const demoMusic = [
    { id: 'prj-demo-music-1', title: 'شب‌های تهران', versions: [
      { id: 'v1', title: 'نسخهٔ ۱ — دمو', progress: 20, note: 'دادهٔ نمایشی' },
      { id: 'v2', title: 'نسخهٔ ۲ — تنظیم', progress: 55, note: 'دادهٔ نمایشی' },
      { id: 'v3', title: 'ریمیکس', progress: 70, note: 'دادهٔ نمایشی' }] },
    { id: 'prj-demo-music-2', title: 'پرواز کاغذی', versions: [
      { id: 'v1', title: 'نسخهٔ ۱', progress: 30, note: 'دادهٔ نمایشی' },
      { id: 'v2', title: 'نسخهٔ ۲', progress: 80, note: 'دادهٔ نمایشی' }] },
    { id: 'prj-demo-music-3', title: 'کوچه‌های خیس', versions: [
      { id: 'v1', title: 'نسخهٔ ۱', progress: 10, note: 'دادهٔ نمایشی' },
      { id: 'v2', title: 'نسخهٔ ۲', progress: 40, note: 'دادهٔ نمایشی' },
      { id: 'v3', title: 'نسخهٔ نهایی', progress: 65, note: 'دادهٔ نمایشی' }] }
  ].map((m, i) => project({
    id: m.id, slug: m.id, title: m.title, kind: 'music', specialtyId: 'music', assigneeId: 'suno',
    progress: m.versions[m.versions.length - 1].progress, status: 'active', priority: 'normal',
    latestUpdate: ago(65 + i * 3), updatedAt: ago(65 + i * 3), source: 'دادهٔ نمایشی', sample: true,
    versions: m.versions
  }));

  /* ------------------------------- demo tasks ------------------------------- */
  const taskSeed = [
    ['بازبینی قرارداد همکاری کلینیک', 'manus', 'referred', 'urgent', 'ops', 2],
    ['استخراج گزارش فروش مهر و آبان', 'gpt', 'progress', 'high', 'market', 5],
    ['ساخت نسخهٔ اول لندینگ نوبت‌دهی', 'claude', 'assigned', 'high', 'uiux', 7],
    ['به‌روزرسانی آرشیو ترانه‌ها', 'suno', 'done', 'normal', 'music', 9],
    ['بررسی دسترسی‌های ابری', 'manus', 'accepted', 'urgent', 'cyber', 12],
    ['ترجمهٔ خلاصهٔ جلسهٔ فنی', 'gemini', 'done', 'low', 'content', 14],
    ['طراحی تقویم محتوا', 'muse', 'progress', 'normal', 'content', 17],
    ['پایش تیکت‌های پشتیبانی', 'manus', 'draft', 'normal', 'automation', 20],
    ['تحلیل بازخورد مشتریان', 'gpt', 'done', 'normal', 'market', 22],
    ['آماده‌سازی فایل نهایی چاپ', 'claude', 'done', 'high', 'graphic', 25],
    ['هماهنگی جلسهٔ تصمیم پروژه', 'manus', 'referred', 'high', 'ops', 28],
    ['بازبینی امنیتی فرم تماس', 'kimi', 'progress', 'urgent', 'cyber', 31],
    ['ساخت ویدئوی کوتاه معرفی', 'gemini', 'assigned', 'normal', 'graphic', 35],
    ['تحقیق رقبا برای موزهٔ دیجیتال', 'gpt', 'done', 'normal', 'market', 38],
    ['به‌روزرسانی نسخهٔ موبایل', 'manus', 'progress', 'high', 'tech', 42],
    ['نوشتن متن پیام پایان سال', 'claude', 'draft', 'low', 'content', 47]
  ];
  const demoTasks = taskSeed.map(([title, ai, status, priority, spec, days], i) => {
    const created = new Date(NOW - days * DAY).toISOString();
    const completed = status === 'done' ? new Date(NOW - Math.max(1, days - 1) * DAY).toISOString() : null;
    return {
      id: 'tsk-demo-' + (i + 1), title, assigneeId: ai, specialtyId: spec,
      priority, status, createdAt: created, updatedAt: created, completedAt: completed,
      referredAt: ['referred', 'accepted', 'assigned', 'progress', 'done'].includes(status) ? created : null,
      sample: true, source: 'دادهٔ نمایشی', history: [{ at: created, ev: 'created', to: 'draft' }]
    };
  });

  /* ----------------------------- demo finance ------------------------------- */
  const MONTHS = ['فروردین', 'اردیبهشت', 'خرداد', 'تیر', 'مرداد', 'شهریور', 'مهر', 'آبان', 'آذر', 'دی', 'بهمن', 'اسفند'];
  const demoFinance = {
    sample: true, verified: false, unit: 'میلیون تومان',
    source: 'دادهٔ نمایشی — جایگزین صورت‌های مالی تأییدشده',
    months: MONTHS.map((m, i) => {
      if (i > 7) return { month: m, revenue: null, cost: null };
      const revenue = [520, 610, 580, 690, 730, 705, 760, 810][i];
      const cost = [330, 350, 360, 390, 410, 405, 420, 440][i];
      return { month: m, revenue, cost, profit: revenue - cost };
    })
  };

  /* -------------------------------- settings -------------------------------- */
  const WORKSPACES = [
    { name: 'استودیوی موسیقی', sub: 'Music Studio', mark: 'MS', color: '#e879f9', url: 'https://milad-music-studio.miladmrsaadat.chatgpt.site', owner: true },
    { name: 'ایده استودیو', sub: 'Idea Studio', mark: 'IS', color: '#8b5cf6', url: 'https://milad-idea-studio.miladmrsaadat.chatgpt.site', owner: true },
    { name: 'پروژه هاب', sub: 'Project Hub', mark: 'PH', color: '#22d3ee', url: 'https://milad-project-hub.miladmrsaadat.chatgpt.site', owner: true },
    { name: 'آزمایشگاه APK', sub: 'Milagram Lab', mark: 'ML', color: '#fbbf24', url: 'https://milagram-apk-lab.miladmrsaadat.chatgpt.site', owner: true }
  ];

  const IMPORT_COLUMNS = ['id', 'title', 'aliases', 'kind', 'specialtyId', 'assigneeId', 'progress', 'status', 'priority', 'latestUpdate', 'source', 'verified', 'notes'];

  function seedState() {
    return {
      version: 6,
      projects: [...realProjects, ...musicLeads, ...demoProjects, ...demoMusic],
      tasks: demoTasks,
      finance: demoFinance,
      settings: { night: false, motion: true, showSample: true, financeUnlocked: false },
      calendar: {},
      createdAt: NOW
    };
  }

  global.PORTAL_DATA = {
    SPECIALTIES, SPEC, ASSIGNEES, AI, TASK_STATUS, PROJECT_STATUS, PRIORITY,
    WORKSPACES, MONTHS, IMPORT_COLUMNS, seedState, uid, DAY
  };
})(window);
