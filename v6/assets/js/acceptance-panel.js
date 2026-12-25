/* ==========================================================================
   MILAD AI COMMAND PORTAL — Owner Acceptance Panel (master prompt §16)
   Standalone, dependency-free. Seed: progress report 2026-12-25 module table
   + audit gates. Owner decisions persist in localStorage only.
   Mount: window.renderAcceptancePanel(host, { toast })  |  route: #/acceptance
   ========================================================================== */
(function (root, factory) {
  'use strict';
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) { root.AcceptancePanel = api; root.renderAcceptancePanel = api.mount; }
})(typeof window !== 'undefined' ? window : null, function () {
  'use strict';

  const STORE_KEY = 'msp_v6_acceptance_v1';
  const VERDICTS = ['approved', 'rejected', 'needs-change'];
  const VERDICT_FA = { approved: 'تأیید شده', rejected: 'رد شده', 'needs-change': 'اصلاح لازم', pending: 'در انتظار بررسی' };
  const ENG_FA = { done: 'انجام‌شده', partial: 'جزئی', blocked: 'مسدود', not_run: 'اجرا نشده', owner: 'نیازمند تأیید مالک', phase2: 'فاز دوم', open: 'ناتمام' };

  /* [id, title, module, page, feature, completion%, priority, engStatus, expected, actual] */
  const SEED = [
    ['acc-06', 'بازیابی و ممیزی مخزن', 'ممیزی (۰۶)', '#/analysis', 'گزارش ممیزی و تعیین خط اصلی PR7', 100, 'P0', 'done',
      'یک خط توسعه‌ی مشخص و بدون دوباره‌کاری', 'انجام‌شده؛ PR7 شامل PR4+PR5 و بدون کانفلیکت (ممیزی ۲۵ دسامبر)'],
    ['acc-07', 'ماتریس پذیرش یکپارچه', 'پذیرش (۰۷)', 'release/open.csv', 'رجیستری پذیرش با همه‌ی فیلدهای پرامپت', 45, 'P0', 'partial',
      'همه‌ی بندها با وضعیت، اولویت و شواهد در یک رجیستری', '۶۷ ردیف باز: ۵۸ partial، ۵ blocked، ۴ not_run؛ اولویت‌ها ۱۲ P0، ۴۵ P1، ۱۰ P2'],
    ['acc-a', 'مرکز فرماندهی', 'مرکز فرماندهی (A)', '#/dashboard', 'داشبورد، تسک سریع، نمودارها، تقویم شمسی', 70, 'P0', 'partial',
      'همه‌ی شاخص‌ها به داده‌ی واقعی وصل باشند', 'داشبورد v6/v7 هست؛ اتصال همه‌ی شاخص‌ها به داده‌ی واقعی کامل نیست'],
    ['acc-b', 'رجیستری پروژه‌ها', 'پروژه‌ها (B)', '#/registry', 'کارت، فیلتر، واردات/خروجی JSON', 65, 'P0', 'partial',
      'CRUD کامل با تاریخچه و تصمیم‌ها', 'مسیر و کارت و فیلتر هست؛ CRUD کامل و تاریخچه/تصمیم‌ها ناتمام'],
    ['acc-c', 'MILAD COMMAND و ارجاع به سارا', 'کامند (C)', '#/command', 'تسک، ارجاع به سارا، سرور محلی و outbox', 60, 'P0', 'partial',
      'منبع حقیقت مشترک و همگام‌سازی زنده', 'ارجاع محلی کار می‌کند و صفحه‌ی تسک تازه می‌شود؛ همگام‌سازی زنده تأیید نشده'],
    ['acc-d', 'مدیریت ایجنت‌ها', 'ایجنت‌ها (D)', '#/connections', 'پروفایل و وضعیت اتصال providerها', 40, 'P1', 'partial',
      'اتصال زنده‌ی providerها با وضعیت صادقانه', 'نمایشی/محلی است؛ درخواست زنده تا امروز صفر بوده'],
    ['acc-e', 'میز سارا', 'سارا (E)', '#/sara', 'گفت‌وگوی متنی، سشن، دیکته روی دستگاه', 55, 'P0', 'partial',
      'گفت‌وگوی کامل متنی و صوتی با سارا', 'Phase 1 متن/سشن و دیکته هست؛ صدای زنده تأیید نشده'],
    ['acc-f', 'استودیو موسیقی', 'موسیقی (F)', '#/music', 'کتابخانه، کاور، هوش موسیقی فارسی', 55, 'P1', 'partial',
      'آماده‌سازی و تولید موسیقی از داخل پورتال', 'prepare-only؛ اجرای زنده‌ی Suno داخل پورتال نیست (MCP سارا جدا برقرار است)'],
    ['acc-g', 'ویدیو و خلاقانه', 'ویدیو (G)', '#/film', 'آماده‌سازی فیلم و زیرنویس زمان‌بندی‌شده', 45, 'P2', 'partial',
      'تولید و خروجی ویدیو از پورتال', 'prepare-only؛ تولید واقعی ویدیو نیست'],
    ['acc-h', 'استودیو کاراکتر', 'کاراکتر (H)', '#/production', 'رفرنس و هویت ثابت کاراکتر', 50, 'P2', 'partial',
      'گردش‌کار کامل تولید با هویت ثابت', 'رفرنس‌ها حفظ شده؛ گردش‌کار کامل تولید ناتمام'],
    ['acc-i', 'سوشال و محتوا', 'سوشال (I)', '#/missions', 'برنامه‌ریزی و انتشار محتوا', 40, 'P2', 'partial',
      'برنامه‌ریزی و انتشار با مجوز مالک', 'برنامه‌ریزی محلی؛ انتشار بیرونی نیازمند مجوز و اتصال'],
    ['acc-j', 'دانش و پژوهش و MindVault', 'دانش (J)', '#/toop', 'مرکز دانش یکپارچه و مرز MindVault', 55, 'P1', 'partial',
      'مرکز دانش یکپارچه با مرز روشن MindVault', 'اسناد در ریپو و توپ هست؛ مرکز یکپارچه ناتمام'],
    ['acc-k', 'پرامپت، اسکیل و پلاگین', 'اسکیل‌ها (K)', '#/prompt-hub', 'مدیریت نسخه و فعال‌سازی اسکیل‌ها', 50, 'P2', 'partial',
      'مدیریت کامل نسخه/فعال‌سازی', '۹ اسکیل در .agents/skills؛ مدیریت کامل ناتمام'],
    ['acc-l', 'کسب‌وکار و ایده', 'ایده (L)', '#/ideas', 'رجیستری ایده و ارزیابی تجاری', 45, 'P2', 'partial',
      'ارزیابی تجاری ساخت‌یافته‌ی ایده‌ها', 'رجیستری محلی هست؛ ارزیابی ساخت‌یافته ناتمام'],
    ['acc-m', 'دفتر سه‌بعدی', 'سه‌بعدی (M)', '—', 'محیط سه‌بعدی دفتر', 20, 'P2', 'phase2',
      'در فاز دوم ساخته شود و MVP را عقب نیندازد', 'حفظ‌شده برای فاز دوم'],
    ['acc-09', 'قفل بصری UI/UX', 'قفل بصری (۰۹)', '#/ + #/dashboard + #/music', 'تطابق Home/داشبورد/Music با چهار مرجع مصوب در ۱۰۸۰×۱۹۲۰', 35, 'P0', 'owner',
      'دارک سرمه‌ای/مشکی سینمایی، RTL و Vazirmatn، بدون اسکرول، مطابق رفرنس‌ها', 'با رفرنس‌ها تفاوت دارد؛ مهم‌ترین گیت و فقط با چشم مالک بسته می‌شود'],
    ['acc-10', 'معماری داده و همگام‌سازی', 'داده (۱۰)', 'سرور محلی', 'بک‌اند مشترک و مهاجرت امن داده', 45, 'P1', 'partial',
      'داده‌ی مشترک و همگام بین دستگاه‌ها', 'localStorage/IndexedDB + سرور محلی؛ بک‌اند مشترک کامل نیست'],
    ['acc-11', 'API و MCP', 'اتصال‌ها (۱۱)', '#/connections', 'آداپتورهای provider بدون کلید در فرانت', 40, 'P1', 'partial',
      'اتصال زنده‌ی تأییدشده با کلید بیرون از فرانت', 'آداپتور محلی/mock؛ کلید در فرانت نیست؛ اتصال زنده تأیید نشده'],
    ['acc-12', 'اتوماسیون و گزارش', 'اتوماسیون (۱۲)', '#/missions', 'گزارش و زمان‌بندی خودکار', 40, 'P2', 'partial',
      'زمان‌بندی واقعی گزارش‌ها', 'گزارش دستی/محلی؛ زمان‌بندی واقعی کامل نیست'],
    ['acc-13', 'امنیت و انتشار', 'امنیت (۱۳)', 'release/', 'اسکن امنیتی و جداسازی داده‌ی خصوصی', 25, 'P0', 'blocked',
      'اسکن پاس و هیچ داده‌ی خصوصی در خروجی عمومی', 'اسکن BLOCKED_UPGRADE_REQUIRED؛ انتشار عمومی ممنوع تا اسکن و تأیید جدا'],
    ['acc-15', 'تست و رگرسیون', 'تست (۱۵)', 'qa/v7', 'سوئیت‌های qa/v7 و رگرسیون PR4', 55, 'P1', 'partial',
      'CI خودکار و تست دستگاه واقعی سبز', 'سوئیت‌ها هست؛ CI خودکار و تست دستگاه واقعی نیست'],
    ['acc-16', 'پنل پذیرش مالک (همین پنل)', 'پذیرش مالک (۱۶)', '#/acceptance', 'بررسی، تأیید/رد، فیدبک پایدار و خروجی اصلاحات', 90, 'P0', 'owner',
      'مالک هر بند را در پرتره ببیند، رأی و فیدبک بدهد و گزارش اصلاحات بگیرد', 'ساخته شد؛ پذیرش نهایی با بررسی مالک روی مانیتور پرتره'],
    ['acc-17', 'گیت MVP و مرج', 'گیت MVP (۱۷)', 'PR #7', 'مرج به main فقط با تأیید صریح مالک', 50, 'P0', 'open',
      'مسیرهای روزانه + قفل بصری + پذیرش مالک، بعد مرج', 'نرسیده؛ قفل بصری، همگام‌سازی و پذیرش مالک باز است'],
    ['acc-gate-device', 'تست دستگاه واقعی', 'گیت دستگاه', 'clients/windows + android', 'ویندوز، گوشی از Tailscale، جفت‌سازی، صدا و screen reader', 15, 'P1', 'not_run',
      'چک‌لیست دستگاه روی سخت‌افزار واقعی تیک بخورد', 'اجرا نشده؛ وابسته به SSH کامپیوتر'],
    ['acc-gate-provider', 'اتصال زنده‌ی providerها', 'گیت اتصال', '#/connections', 'Suno، Astra، Gemini Live و مدل‌های Google', 20, 'P1', 'not_run',
      'درخواست زنده‌ی موفق و وضعیت صادقانه در پورتال', 'تأیید نشده؛ Suno از MCP سارا جدا پوشش داده می‌شود'],
    ['acc-toop', 'توپ / MILAD MINDVAULT', 'توپ', '#/toop', 'گرفتن، دسته‌بندی، جست‌وجوی فارسی، جاروبرقی، بکاپ', 80, 'P1', 'partial',
      'P0 کامل: آکاردئون، چک‌لیست/تسک و taxonomy نهایی', 'هسته و جاروبرقی و بکاپ ساخته شد؛ آکاردئون کامل و taxonomy نهایی باز است'],
    ['acc-bugs', 'شش باگ P2 کدکس', 'کیفیت', 'v6/assets/js/app.js', 'لینک عمیق، پشتیبان، ارجاع سارا، ویدیو، تایم‌زون، آکاردئون', 100, 'P1', 'done',
      'هر شش مورد اصلاح و با node --check تأیید شود', 'چهار مورد در PR7 بود؛ ارجاع سارا و حفظ کارت باز در 8d142dc اصلاح شد'],
    ['acc-pin', 'تصمیم PIN پشتیبان و DISPLAY_TEST_MULTIPLIER', 'تصمیم مالک', 'پشتیبان/مالی', 'بازگرداندن PIN از پشتیبان و ضریب نمایش مالی', 0, 'P1', 'owner',
      'تصمیم صریح مالک پیش از هر تغییر', 'PIN عمداً در خروجی نیست؛ ضریب نمایش طبق دستور دست نخورده'],
  ];

  const ITEMS = SEED.map(([id, title, module, page, feature, completion, priority, engStatus, expected, actual]) =>
    ({ id, title, module, page, feature, completion, priority, engStatus, expected, actual }));

  const norm = (v) => String(v || '').toLocaleLowerCase('fa')
    .replace(/[يى]/g, 'ی').replace(/ك/g, 'ک').replace(/ة/g, 'ه')
    .replace(/[ً-ٰٟ]/g, '').replace(/‌/g, ' ').replace(/\s+/g, ' ').trim();

  /* ---------------- pure state logic (unit-tested) ---------------- */
  function emptyState() { return { version: 1, decisions: {}, updatedAt: null }; }

  function sanitize(raw) {
    const s = emptyState();
    if (!raw || typeof raw !== 'object' || !raw.decisions || typeof raw.decisions !== 'object') return s;
    for (const item of ITEMS) {
      const d = raw.decisions[item.id];
      if (!d || typeof d !== 'object') continue;
      const verdict = VERDICTS.includes(d.verdict) ? d.verdict : null;
      const feedback = typeof d.feedback === 'string' ? d.feedback.slice(0, 4000) : '';
      if (verdict || feedback.trim()) s.decisions[item.id] = { verdict, feedback, updatedAt: d.updatedAt || null };
    }
    s.updatedAt = raw.updatedAt || null;
    return s;
  }

  function createStore(storage, nowFn) {
    const now = nowFn || (() => new Date().toISOString());
    let state = emptyState();
    try { state = sanitize(JSON.parse(storage.getItem(STORE_KEY) || 'null')); } catch (_) { state = emptyState(); }
    const persist = () => { try { storage.setItem(STORE_KEY, JSON.stringify(state)); return true; } catch (_) { return false; } };
    const touch = (id) => {
      const d = state.decisions[id] || (state.decisions[id] = { verdict: null, feedback: '', updatedAt: null });
      d.updatedAt = now(); state.updatedAt = d.updatedAt;
      if (!d.verdict && !d.feedback.trim()) delete state.decisions[id];
      return persist();
    };
    return {
      get state() { return state; },
      decision: (id) => state.decisions[id] || { verdict: null, feedback: '', updatedAt: null },
      setVerdict(id, verdict) {
        if (!ITEMS.some((i) => i.id === id)) return false;
        if (verdict !== null && !VERDICTS.includes(verdict)) return false;
        (state.decisions[id] || (state.decisions[id] = { verdict: null, feedback: '' })).verdict = verdict;
        return touch(id);
      },
      setFeedback(id, feedback) {
        if (!ITEMS.some((i) => i.id === id)) return false;
        (state.decisions[id] || (state.decisions[id] = { verdict: null, feedback: '' })).feedback = String(feedback || '').slice(0, 4000);
        return touch(id);
      },
      reset() { state = emptyState(); return persist(); },
      reload() { try { state = sanitize(JSON.parse(storage.getItem(STORE_KEY) || 'null')); } catch (_) { state = emptyState(); } return state; },
    };
  }

  function verdictOf(state, id) { const d = state.decisions[id]; return (d && d.verdict) || 'pending'; }
  function isModified(state, id) {
    const d = state.decisions[id];
    return !!d && (d.verdict === 'rejected' || d.verdict === 'needs-change' || (!!d.feedback.trim() && d.verdict !== 'approved'));
  }

  function filterItems(state, f) {
    const q = norm(f && f.query);
    return ITEMS.filter((i) => {
      if (f && f.module && i.module !== f.module) return false;
      if (f && f.priority && i.priority !== f.priority) return false;
      if (f && f.status) {
        const v = verdictOf(state, i.id);
        if (f.status === 'modified' ? !isModified(state, i.id)
          : VERDICTS.includes(f.status) || f.status === 'pending' ? v !== f.status
          : i.engStatus !== f.status) return false;
      }
      if (q && !norm([i.title, i.module, i.page, i.feature, i.expected, i.actual].join(' ')).includes(q)) return false;
      return true;
    });
  }

  function summarize(state) {
    const s = { total: ITEMS.length, approved: 0, rejected: 0, needsChange: 0, pending: 0, modified: 0, reviewedPct: 0, approvedPct: 0, avgCompletion: 0 };
    let sum = 0;
    for (const i of ITEMS) {
      sum += i.completion;
      const v = verdictOf(state, i.id);
      if (v === 'approved') s.approved++; else if (v === 'rejected') s.rejected++;
      else if (v === 'needs-change') s.needsChange++; else s.pending++;
      if (isModified(state, i.id)) s.modified++;
    }
    s.reviewedPct = s.total ? Math.round(((s.total - s.pending) / s.total) * 100) : 0;
    s.approvedPct = s.total ? Math.round((s.approved / s.total) * 100) : 0;
    s.avgCompletion = s.total ? Math.round(sum / s.total) : 0;
    return s;
  }

  function neighbor(list, currentId, dir) {
    if (!list.length) return null;
    const idx = list.findIndex((i) => i.id === currentId);
    if (idx < 0) return dir > 0 ? list[0] : list[list.length - 1];
    return list[(idx + dir + list.length) % list.length];
  }

  function buildCorrectionReport(state, dateStr) {
    const s = summarize(state);
    const rows = ITEMS.filter((i) => isModified(state, i.id));
    const lines = [
      '# گزارش اصلاحات پذیرش مالک — پورتال میلاد', '',
      '- تاریخ: ' + (dateStr || new Date().toISOString().slice(0, 10)),
      '- مبنا: گزارش پیشرفت و ممیزی ۲۵ دسامبر ۲۰۲۶ (برنچ sara/portal-consolidation)',
      `- جمع‌بندی: ${s.total} بند | تأیید ${s.approved} | رد ${s.rejected} | اصلاح لازم ${s.needsChange} | در انتظار ${s.pending} | نیازمند اقدام ${rows.length}`,
      '', '## موارد نیازمند اقدام (ردشده / اصلاح‌لازم / دارای فیدبک)', '',
    ];
    if (!rows.length) lines.push('موردی ثبت نشده است.', '');
    for (const i of rows) {
      const d = state.decisions[i.id] || {};
      lines.push(`### ${i.title} — ${VERDICT_FA[verdictOf(state, i.id)]}`,
        `- شناسه: \`${i.id}\` | ماژول: ${i.module} | صفحه: \`${i.page}\` | اولویت: ${i.priority}`,
        `- قابلیت: ${i.feature} | تکمیل مهندسی: ${i.completion}٪ | وضعیت مهندسی: ${ENG_FA[i.engStatus] || i.engStatus}`,
        `- رفتار مورد انتظار: ${i.expected}`,
        `- نتیجه‌ی واقعی تست: ${i.actual}`,
        `- فیدبک مالک: ${d.feedback && d.feedback.trim() ? d.feedback.trim() : '—'}`, '');
    }
    const ok = ITEMS.filter((i) => verdictOf(state, i.id) === 'approved');
    lines.push('## تأییدشده‌ها', '', ok.length ? ok.map((i) => `- ${i.title} (\`${i.id}\`)`).join('\n') : '—', '');
    return lines.join('\n');
  }

  /* ---------------- browser UI ---------------- */
  function mount(host, opts) {
    if (!host || typeof document === 'undefined') return null;
    const toast = (opts && opts.toast) || (() => {});
    const demo = typeof window !== 'undefined' && window.__PORTAL_PUBLIC_DEMO__ === true;
    const memory = { _v: {}, getItem(k) { return this._v[k] || null; }, setItem(k, v) { this._v[k] = v; } };
    const store = createStore(demo ? memory : window.localStorage);
    const fa = (n) => new Intl.NumberFormat('fa-IR').format(Number(n) || 0);
    const esc = (v) => String(v == null ? '' : v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    const el = (tag, props, ...kids) => { const n = Object.assign(document.createElement(tag), props || {}); n.append(...kids.filter(Boolean)); return n; };
    const ui = { query: '', module: '', priority: '', status: '', currentId: ITEMS[0].id };

    const summary = el('div', { className: 'acc-summary' });
    const search = el('input', { className: 'acc-input', type: 'search', placeholder: 'جست‌وجو در بندها…', dir: 'auto' });
    search.setAttribute('aria-label', 'جست‌وجو در بندهای پذیرش');
    const mkSelect = (label, pairs) => {
      const s = el('select', { className: 'acc-input' });
      s.setAttribute('aria-label', label);
      s.append(el('option', { value: '', textContent: label }));
      for (const [v, t] of pairs) s.append(el('option', { value: v, textContent: t }));
      return s;
    };
    const moduleSel = mkSelect('همه‌ی ماژول‌ها', [...new Set(ITEMS.map((i) => i.module))].map((m) => [m, m]));
    const prioritySel = mkSelect('همه‌ی اولویت‌ها', [['P0', 'P0 — حیاتی'], ['P1', 'P1 — مهم'], ['P2', 'P2 — فاز بعد']]);
    const statusSel = mkSelect('همه‌ی وضعیت‌ها', [
      ['pending', 'در انتظار بررسی'], ['approved', 'تأیید شده'], ['rejected', 'رد شده'],
      ['needs-change', 'اصلاح لازم'], ['modified', 'نیازمند اقدام'],
      ...Object.entries(ENG_FA).map(([v, t]) => [v, 'مهندسی: ' + t]),
    ]);
    const exportBtn = el('button', { type: 'button', className: 'acc-btn acc-btn--solid', textContent: 'خروجی گزارش اصلاحات' });
    const resetBtn = el('button', { type: 'button', className: 'acc-btn acc-btn--ghost', textContent: 'پاک‌کردن رأی‌ها' });
    const filters = el('div', { className: 'acc-filters' }, search, moduleSel, prioritySel, statusSel, exportBtn, resetBtn);
    const list = el('div', { className: 'acc-list', role: 'listbox' });
    list.setAttribute('aria-label', 'فهرست بندهای پذیرش');
    const detail = el('section', { className: 'acc-detail' });
    const root = el('section', { className: 'acc', dir: 'rtl', lang: 'fa' },
      el('header', { className: 'acc-head' },
        el('div', {}, el('h2', { textContent: 'پنل پذیرش مالک' }),
          el('p', { textContent: 'بخش ۱۶ پرامپت اصلی · مبنا: گزارش پیشرفت و ممیزی ۲۵ دسامبر ۲۰۲۶ · رأی و فیدبک فقط در همین مرورگر ذخیره می‌شود' + (demo ? ' · نسخه‌ی نمایشی: ذخیره خاموش است' : '') })),
        summary),
      filters,
      el('div', { className: 'acc-body' }, list, detail));
    host.replaceChildren(root);

    const chip = (text, cls) => `<span class="acc-chip ${cls || ''}">${esc(text)}</span>`;
    function drawSummary() {
      const s = summarize(store.state);
      summary.innerHTML =
        `<div class="acc-rail" role="progressbar" aria-label="پیشرفت بررسی مالک" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${s.reviewedPct}" style="--level:${s.reviewedPct}%"><i></i><b>${fa(s.reviewedPct)}٪ بررسی‌شده</b></div>` +
        `<div class="acc-counts">${chip('کل ' + fa(s.total))}${chip('تأیید ' + fa(s.approved), 'is-ok')}${chip('رد ' + fa(s.rejected), 'is-bad')}${chip('اصلاح ' + fa(s.needsChange), 'is-warn')}${chip('در انتظار ' + fa(s.pending))}${chip('میانگین تکمیل ' + fa(s.avgCompletion) + '٪')}</div>`;
    }
    function visible() { return filterItems(store.state, ui); }
    function drawList() {
      const rows = visible();
      if (!rows.some((i) => i.id === ui.currentId) && rows.length) ui.currentId = rows[0].id;
      list.replaceChildren(...(rows.length ? rows.map((i) => {
        const v = verdictOf(store.state, i.id);
        const b = el('button', { type: 'button', className: 'acc-row' + (i.id === ui.currentId ? ' is-current' : ''), role: 'option' });
        b.setAttribute('aria-selected', i.id === ui.currentId ? 'true' : 'false');
        b.innerHTML = `<span class="acc-row__main"><b>${esc(i.title)}</b><small>${esc(i.module)} · ${esc(i.page)}</small></span>` +
          `<span class="acc-row__meta">${chip(i.priority, 'is-' + i.priority.toLowerCase())}${chip(fa(i.completion) + '٪')}${chip(VERDICT_FA[v], 'is-v-' + v)}</span>`;
        b.addEventListener('click', () => { ui.currentId = i.id; draw(); });
        return b;
      }) : [el('p', { className: 'acc-empty', textContent: 'بندی با این فیلتر پیدا نشد.' })]));
      list.querySelector('.is-current')?.scrollIntoView({ block: 'nearest' });
    }
    function drawDetail() {
      const rows = visible();
      const item = ITEMS.find((i) => i.id === ui.currentId) || rows[0];
      if (!item) { detail.replaceChildren(el('p', { className: 'acc-empty', textContent: 'بندی برای نمایش نیست.' })); return; }
      const d = store.decision(item.id);
      const pos = rows.findIndex((i) => i.id === item.id);
      const feedback = el('textarea', { className: 'acc-feedback', rows: 4, value: d.feedback || '', dir: 'auto', placeholder: 'فیدبک مالک: دقیقاً چه چیزی باید اصلاح شود؟' });
      feedback.setAttribute('aria-label', 'فیدبک مالک');
      const saved = el('output', { className: 'acc-saved', textContent: d.updatedAt ? 'ذخیره‌شده در همین مرورگر' : '' });
      const saveFeedback = () => { const ok = store.setFeedback(item.id, feedback.value); saved.textContent = demo ? 'نمایشی؛ ذخیره نشد' : ok ? 'ذخیره شد ✓' : 'ذخیره ناموفق بود'; drawSummary(); };
      feedback.addEventListener('input', saveFeedback);
      const verdictBtn = (v, label, cls) => {
        const b = el('button', { type: 'button', className: 'acc-btn ' + cls + (d.verdict === v ? ' is-on' : ''), textContent: label });
        b.setAttribute('aria-pressed', d.verdict === v ? 'true' : 'false');
        b.addEventListener('click', () => {
          store.setVerdict(item.id, d.verdict === v ? null : v);
          toast(d.verdict === v ? 'رأی برداشته شد.' : 'رأی ثبت شد: ' + label, 'ok');
          draw();
        });
        return b;
      };
      const navBtn = (dir, label) => {
        const b = el('button', { type: 'button', className: 'acc-btn acc-btn--ghost', textContent: label });
        b.addEventListener('click', () => { const n = neighbor(rows, item.id, dir); if (n) { ui.currentId = n.id; draw(); } });
        return b;
      };
      const saveBtn = el('button', { type: 'button', className: 'acc-btn acc-btn--solid', textContent: 'ذخیره‌ی فیدبک' });
      saveBtn.addEventListener('click', () => { saveFeedback(); toast('فیدبک ذخیره شد.', 'ok'); drawList(); });
      const head = el('div', { className: 'acc-detail__head' });
      head.innerHTML = `<div><h3>${esc(item.title)}</h3><p>${esc(item.module)} · <span dir="ltr">${esc(item.page)}</span> · بند ${fa(pos + 1)} از ${fa(rows.length)}</p></div>` +
        `<div class="acc-counts">${chip(item.priority, 'is-' + item.priority.toLowerCase())}${chip('تکمیل ' + fa(item.completion) + '٪')}${chip(ENG_FA[item.engStatus] || item.engStatus)}${chip(VERDICT_FA[verdictOf(store.state, item.id)], 'is-v-' + verdictOf(store.state, item.id))}</div>` +
        `<div class="acc-rail" role="progressbar" aria-label="تکمیل مهندسی" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${item.completion}" style="--level:${item.completion}%"><i></i><b>${fa(item.completion)}٪</b></div>`;
      const facts = el('dl', { className: 'acc-facts' });
      facts.innerHTML = [['قابلیت', item.feature], ['رفتار مورد انتظار', item.expected], ['نتیجه‌ی واقعی تست', item.actual]]
        .map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`).join('');
      detail.replaceChildren(head, facts,
        el('label', { className: 'acc-label', textContent: 'فیدبک مالک' }), feedback,
        el('div', { className: 'acc-actions' },
          verdictBtn('approved', 'تأیید', 'acc-btn--ok'), verdictBtn('needs-change', 'اصلاح لازم', 'acc-btn--warn'),
          verdictBtn('rejected', 'رد', 'acc-btn--bad'), saveBtn, saved),
        el('div', { className: 'acc-nav' }, navBtn(-1, 'بند قبلی'), navBtn(1, 'بند بعدی')));
    }
    function draw() { drawSummary(); drawList(); drawDetail(); }
    search.addEventListener('input', () => { ui.query = search.value; drawList(); drawDetail(); });
    moduleSel.addEventListener('change', () => { ui.module = moduleSel.value; drawList(); drawDetail(); });
    prioritySel.addEventListener('change', () => { ui.priority = prioritySel.value; drawList(); drawDetail(); });
    statusSel.addEventListener('change', () => { ui.status = statusSel.value; drawList(); drawDetail(); });
    exportBtn.addEventListener('click', () => {
      const blob = new Blob([buildCorrectionReport(store.state)], { type: 'text/markdown;charset=utf-8' });
      const a = el('a', { href: URL.createObjectURL(blob), download: 'milad-portal-acceptance-corrections.md' });
      document.body.append(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 4000);
      toast('گزارش اصلاحات دانلود شد.', 'ok');
    });
    resetBtn.addEventListener('click', () => {
      if (!window.confirm('همه‌ی رأی‌ها و فیدبک‌های این مرورگر پاک شود؟')) return;
      store.reset(); draw(); toast('رأی‌ها پاک شد.', 'ok');
    });
    root.addEventListener('keydown', (e) => {
      if (e.target.matches('input,textarea,select')) return;
      if (e.key === 'ArrowDown' || e.key === 'ArrowLeft') { const n = neighbor(visible(), ui.currentId, 1); if (n) { ui.currentId = n.id; draw(); } }
      if (e.key === 'ArrowUp' || e.key === 'ArrowRight') { const n = neighbor(visible(), ui.currentId, -1); if (n) { ui.currentId = n.id; draw(); } }
    });
    draw();
    return { store, redraw: draw };
  }

  return { ITEMS, STORE_KEY, VERDICTS, VERDICT_FA, ENG_FA, norm, emptyState, sanitize, createStore, verdictOf, isModified, filterItems, summarize, neighbor, buildCorrectionReport, mount };
});
