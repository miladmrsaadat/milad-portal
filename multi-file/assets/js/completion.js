/* Completion layer — recovery mission 2027-01-01.
   Adds approved routes missing from the recovered build, without changing the
   approved landing/dashboard design. Reads only existing stores; no fake data,
   no network. Unavailable integrations are labelled honestly. */
window.Completion = (() => {
  const h = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fa = n => Number(n).toLocaleString('fa-IR');
  const say = (m, t) => { try { toast(m, t); } catch (e) { } };
  const BK = 'mss_brain_v1';
  const blankBrain = () => ({ version: 1, decisions: [], lessons: [], rules: [] });
  let brain;
  try { brain = JSON.parse(STORE.getItem(BK)) || blankBrain(); } catch (e) { brain = blankBrain(); }
  if (!Array.isArray(brain.decisions)) brain.decisions = [];
  if (!Array.isArray(brain.lessons)) brain.lessons = [];
  if (!Array.isArray(brain.rules)) brain.rules = [];
  const saveBrain = () => { try { STORE.setItem(BK, JSON.stringify(brain)); } catch (e) { } };
  const uid = () => 'b' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);

  const agents = () => (window.Agents && Agents.AG) || [];
  const agentItems = () => { try { return Agents.data().items || []; } catch (e) { return []; } };
  const projects = () => { try { return (typeof S !== 'undefined' && S && S.projects) || (window.S && window.S.projects) || []; } catch (e) { return []; } };
  const inboxItems = () => { try { return Extras.data().inbox || []; } catch (e) { return []; } };
  const escLink = u => { const s = String(u || '').trim(); if (!/^https?:\/\//i.test(s)) return ''; try { const x = new URL(s); return /^https?:$/.test(x.protocol) ? x.href : ''; } catch (e) { return ''; } };
  const dstr = ts => { try { return new Date(ts).toLocaleDateString('fa-IR'); } catch (e) { return ''; } };

  /* Mission name -> code id mapping (documented, not invented conversations).
     Mission list: Milad, Barbod, KAMI, SARA, MANI, GP, MANOUCH, RAFIGH, HAKI, CODY, ANI, NAD.
     Recovered portal roster (agents.js): nexo, argus, shaho, webo, novak, viera, jergeh, pixel, reflex, radar + ext grok/gemini/chatgpt/manus/claude.
     No evidence maps mission names to code ids, so conference shows BOTH: the real
     roster with real tasks, and the mission names marked as unmapped. */
  const MISSION_NAMES = ['Milad', 'Barbod', 'KAMI', 'SARA', 'MANI', 'GP', 'MANOUCH', 'RAFIGH', 'HAKI', 'CODY', 'ANI', 'NAD'];

  const CAPS = [
    ['Google Drive', 'Not Configured', 'هیچ اتصال Drive در کد پورتال نیست؛ مسیر رسمی: اتصال از تنظیمات Google یا آپلود دستی فایل خروجی.'],
    ['GitHub', 'Configured (manual)', 'مخزن عمومی milad-portal و milad_command از طریق git کلون شدند (2027-01-01). احراز هویت gh در این نشست فعال نیست؛ push نیازمند فعال‌سازی کانکتور GitHub است.'],
    ['ChatGPT', 'View Only', 'لینک خارجی در پروژه‌ها ثبت می‌شود؛ API در پورتال فراخوانی نمی‌شود.'],
    ['Gemini', 'View Only', 'لینک خارجی در پروژه‌ها ثبت می‌شود؛ API در پورتال فراخوانی نمی‌شود.'],
    ['Manus', 'View Only', 'لینک خارجی/ثبت دستی؛ اجرای ایجنت از داخل پورتال انجام نمی‌شود.'],
    ['Muse', 'Not Configured', 'در رجیستری milad_command به‌عنوان ثبت دستی آمده؛ اتصال زنده در پورتال نیست.'],
    ['Codex', 'Not Configured', 'ثبت دستی در milad_command؛ اتصال زنده در پورتال نیست.'],
    ['Antigravity', 'Not Configured', 'ثبت دستی در milad_command؛ اتصال زنده در پورتال نیست.'],
    ['Claude', 'View Only', 'لینک خارجی در پروژه‌ها ثبت می‌شود؛ API در پورتال فراخوانی نمی‌شود.'],
    ['n8n', 'Unavailable', 'هیچ endpoint یا کانکتوری در مخازن بازیابی‌شده نیست.'],
    ['MCP Servers', 'Unavailable', 'سرور MCP در این نسخه پورتال پیکربندی نشده؛ ثبت کلید به‌تنهایی عملیاتی محسوب نمی‌شود.'],
    ['Suno', 'View Only', 'لینک آهنگ (suno.com/song/…) به‌صورت دستی ثبت می‌شود؛ تولید/دانلود داخل پورتال شبیه‌سازی نمی‌شود. وضعیت حساب در milad_command فقط با فایل واردشدهٔ دستی خوانده می‌شود.'],
    ['MILAD COMMAND Bridge', 'Tested (local)', 'قرارداد /v1/snapshot و /v1/capture در bridge/serve.py موجود است؛ تست زنده نیازمند اجرای serve.py و کد جفت‌سازی است (خارج از مرورگر).'],
    ['TOOP', 'Blocked', 'مخزن Toop خصوصی است و بدون دسترسی خوانده نمی‌شود؛ فقط قرارداد ارتباطی در docs/portal-contract.md آماده شده است.'],
    ['Agent Wall', 'Unavailable', 'نسخه دوم داخل پورتال ساخته نمی‌شود (طبق مأموریت)؛ فقط قرارداد در docs/portal-contract.md.'],
  ];

  const STAGES = ['دریافت ایده', 'بررسی متخصص', 'امکان‌سنجی', 'برنامه مهندسی', 'بازبینی استودیو ایده', 'تأیید', 'تولید', 'کنترل کیفیت', 'تحویل', 'انتشار', 'بازخورد'];

  function head(title, sub) {
    return `${typeof topbar === 'function' ? topbar(title, '') : '<header class="topbar glass"><div class="t-owner"><span class="t-page">' + h(title) + '</span></div></header>'}
    <main class="page x-page"><section class="glass x-hero"><h2>${h(title)}</h2><p>${sub}</p></section>`;
  }
  const foot = '</main>';

  /* ---------- Conference Room ---------- */
  function renderConference(viewEl) {
    const AG = agents(), items = agentItems();
    const byAgent = id => items.filter(x => x.agent === id);
    const last3 = id => byAgent(id).slice().sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0)).slice(0, 3);
    const waiting = items.filter(x => x.approval && !x.approved && x.status !== 'done');
    const cards = AG.map(a => {
      const mine = byAgent(a.id), open = mine.filter(x => x.status !== 'done');
      const msgs = last3(a.id);
      return `<article class="glass cp-card" style="--c:${h(a.c || '#7c93ff')}">
        <div class="cp-h">${a.ext ? `<span class="ag-av ext"><svg><use href="#sym-${h(a.id)}"/></svg></span>` : `<span class="ag-av"><img src="${ASSET('agents/' + h(a.id) + '.webp')}" alt="${h(a.fa)}" loading="lazy"></span>`}
        <div><b>${h(a.fa)}</b> <small>${h(a.en)}</small><div class="x-sub">${h(a.role)}</div>
        <span class="ag-chip" style="--c:#7c93c4">Manual / View Only — اتصال زنده ندارد</span></div></div>
        <div class="cp-kpis"><span><b>${fa(open.length)}</b> تسک فعال</span><span><b>${fa(mine.length)}</b> کل</span><span><b>${fa(waiting.filter(x => x.agent === a.id).length)}</b> منتظر پاسخ</span></div>
        <h5>سه پیام/نظر آخر (از سوابق واقعی ثبت‌شده)</h5>
        ${msgs.length ? msgs.map(x => `<div class="cp-msg"><b>${h(x.title)}</b><small>${h(x.stage || x.next || '')} · ${dstr(x.updatedAt || x.createdAt)}</small>${escLink(x.link) ? `<a href="${h(escLink(x.link))}" target="_blank" rel="noopener noreferrer">🔗 خروجی</a>` : ''}</div>`).join('') : '<div class="x-empty">هنوز سابقه‌ای برای این ایجنت ثبت نشده است.</div>'}
        <div class="cp-links"><a class="ag-mini" href="#/agent/${h(a.id)}">تاریخچه کامل</a> <a class="ag-mini" href="#/agents">همه ایجنت‌ها</a></div>
      </article>`;
    }).join('');
    viewEl.innerHTML = head('میز کنفرانس تیم', 'کاراکترهای رسمی بازیابی‌شده از کد پورتال (agents.js) با تسک‌های واقعی ذخیره‌شده در مرورگر. مکالمه‌ای جعل نمی‌شود؛ جایی که اتصال زنده نیست، وضعیت Manual/View Only درج شده است.') + `
      <section class="glass x-card"><h3>👥 نام‌های فهرست مأموریت و وضعیت نگاشت</h3>
      <p class="x-sub">فهرست مأموریت: ${MISSION_NAMES.map(h).join(' · ')}. در کد بازیابی‌شدهٔ پورتال و milad_command این نام‌ها وجود ندارند؛ تیم واقعی کد، ۱۰ کاراکتر Grok (نکسو، آرگوس، شاهو، وبو، نُواک، ویرا، جرقه، پیکسل، رفلکس، رادار) به‌علاوهٔ هوش‌های بیرونی است. نگاشت این دو فهرست نیازمند تأیید میلاد است و حدس زده نشده است.</p>
      ${waiting.length ? `<p class="x-sub">⏳ ${fa(waiting.length)} مورد منتظر پاسخ/تأیید میلاد: ${waiting.slice(0, 8).map(x => h(x.title)).join(' · ')}</p>` : '<p class="x-sub">موردی در انتظار پاسخ ثبت نشده است.</p>'}</section>
      <section class="cp-grid">${cards || '<div class="glass x-empty">ماژول ایجنت‌ها بارگذاری نشد.</div>'}</section>` + foot;
  }

  /* ---------- Digital Factory ---------- */
  function stageOf(p) {
    const s = String(p.sub || '');
    if (p.done) return 10;
    if (p.convertedAt) return Math.min(9, 5 + Math.floor((+p.progress || 0) / 12));
    if ((+p.progress || 0) > 10) return 4;
    return 0;
  }
  function renderFactory(viewEl) {
    const ps = projects();
    const cols = STAGES.map((name, i) => {
      const inCol = ps.filter(p => stageOf(p) === i);
      return `<section class="glass cp-stage"><h4>${i + 1}. ${h(name)} <span>${fa(inCol.length)}</span></h4>
      ${inCol.slice(0, 12).map(p => `<div class="cp-msg"><b>${h(p.title)}</b><small>${h(p.cat || '')} · ${fa(+p.progress || 0)}٪ · ${dstr(p.lastProgressAt || p.createdAt)}</small>${escLink(p.link) ? `<a href="${h(escLink(p.link))}" target="_blank" rel="noopener noreferrer">🔗 منبع/خروجی</a>` : ''}</div>`).join('') || '<div class="x-empty">خالی</div>'}</section>`;
    }).join('');
    const stale = ps.filter(p => typeof isStale === 'function' && isStale(p));
    viewEl.innerHTML = head('کارخانه تولید دیجیتال', 'مسیر مصوب: دریافت ایده ← بررسی متخصص ← امکان‌سنجی ← برنامه مهندسی ← بازبینی استودیو ایده ← تأیید ← تولید ← کنترل کیفیت ← تحویل ← انتشار ← بازخورد. ستون‌ها از وضعیت واقعی پروژه‌های ذخیره‌شده پر می‌شوند؛ تولید/انتشار واقعی فقط با ابزار معتبر و مجوز انجام می‌شود و اینجا شبیه‌سازی نشده است.') + `
      ${stale.length ? `<section class="glass x-card"><h3>⚠ پروژه‌های متوقف/نیمه‌کاره قابل بازیابی (${fa(stale.length)})</h3>${stale.slice(0, 10).map(p => `<div class="cp-msg"><b>${h(p.title)}</b><small>آخرین پیشرفت: ${dstr(p.lastProgressAt || p.createdAt)} · ${fa(+p.progress || 0)}٪</small></div>`).join('')}</section>` : ''}
      <section class="cp-grid">${cols}</section>
      <section class="glass x-card"><h3>📥 ورودی از صندوق</h3><p class="x-sub">ایده تازه از «صندوق ورودی» ثبت می‌شود و با «به پروژه…» وارد رجیستری می‌شود؛ این مسیر در extras.js از قبل وصل است.</p><a class="ag-mini" href="#/inbox">رفتن به صندوق ورودی</a></section>` + foot;
  }

  /* ---------- Project Registry ---------- */
  function renderRegistry(viewEl) {
    const ps = projects().slice().sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
    const rows = ps.map(p => `<tr><td>${h(p.id || '—')}</td><td><b>${h(p.title)}</b>${p.sample ? ' <span class="ag-chip" style="--c:#f5c55a">نمونه</span>' : ''}</td><td>${h((typeof CATS !== 'undefined' && CATS[p.cat] && CATS[p.cat].name) || p.cat || '—')}</td><td>${h(p.sub || '—')}</td><td>${fa(+p.progress || 0)}٪</td><td>${p.done ? 'تمام‌شده' : 'باز'}</td><td>${escLink(p.link) ? `<a href="${h(escLink(p.link))}" target="_blank" rel="noopener noreferrer">🔗</a>` : '—'}</td><td>${dstr(p.lastProgressAt || p.createdAt)}</td></tr>`).join('');
    viewEl.innerHTML = head('رجیستری پروژه‌ها', `همه پروژه‌های ذخیره‌شده در مرورگر (${fa(ps.length)} مورد). منبع معتبر هر رکورد، همین ذخیرهٔ محلی است؛ دادهٔ نمایشی با برچسب «نمونه» مشخص شده است.`) + `
      <section class="glass x-card"><div class="tbw"><table class="ag-tb"><thead><tr><th>شناسه</th><th>عنوان</th><th>دسته</th><th>زیردسته/مرحله</th><th>پیشرفت</th><th>وضعیت</th><th>لینک</th><th>آخرین فعالیت</th></tr></thead><tbody>${rows || '<tr><td colspan="8">پروژه‌ای ثبت نشده است.</td></tr>'}</tbody></table></div>
      <p class="x-sub">خروجی CSV پروژه‌ها از منوی ⚙ بالای صفحه («خروجی CSV پروژه‌ها») در دسترس است.</p></section>` + foot;
  }

  /* ---------- Connections matrix ---------- */
  function renderConnections(viewEl) {
    const rows = CAPS.map(c => `<tr><td><b>${h(c[0])}</b></td><td><span class="ag-chip" style="--c:#7cb4ff">${h(c[1])}</span></td><td>${h(c[2])}</td></tr>`).join('');
    viewEl.innerHTML = head('ماتریس اتصال‌ها', 'وضعیت‌ها: Not Configured · Configured · Authenticated · Tested · Operational · Degraded · Blocked. وجود کلید یا ثبت MCP به‌معنای عملیاتی بودن نیست؛ برای هر اتصال عملیاتی باید یک درخواست واقعی و پاسخ معتبر ثبت شود.') + `
      <section class="glass x-card"><div class="tbw"><table class="ag-tb"><thead><tr><th>اتصال</th><th>وضعیت واقعی</th><th>شاهد / مسیر تنظیم رسمی</th></tr></thead><tbody>${rows}</tbody></table></div></section>` + foot;
  }

  /* ---------- Portable Brain ---------- */
  function brainList(kind) {
    const arr = brain[kind] || [];
    return arr.length ? arr.slice().reverse().map(x => `<div class="cp-msg"><b>${h(x.text)}</b><small>${dstr(x.at)}${x.source ? ' · ' + h(x.source) : ''}</small><button class="ag-mini no" data-bdel="${kind}" data-bid="${h(x.id)}">🗑</button></div>`).join('') : '<div class="x-empty">هنوز چیزی ثبت نشده است.</div>';
  }
  function renderBrain(viewEl) {
    const sec = (kind, title, ph) => `<section class="glass x-card"><h3>${title}</h3><form class="x-inline" data-bform="${kind}"><input name="t" required maxlength="500" placeholder="${ph}" autocomplete="off"><input name="s" maxlength="120" placeholder="منبع (اختیاری)"><button class="btn">＋ ثبت</button></form><div>${brainList(kind)}</div></section>`;
    viewEl.innerHTML = head('Portable Brain — مغز قابل حمل', 'تصمیم‌ها، قوانین و درس‌های آموخته‌شده در همین مرورگر (کلید mss_brain_v1) ذخیره می‌شوند و در خروجی پشتیبان JSON پورتال نیز قابل انتقال‌اند. هیچ داده خصوصی یا کلید ورود اینجا ثبت نمی‌شود.') + `
      ${sec('decisions', '🧭 تصمیم‌ها', 'تصمیم جدید…')}${sec('rules', '📜 قوانین', 'قانون ثابت…')}${sec('lessons', '🎓 درس‌های آموخته‌شده', 'درس جدید…')}
      <section class="glass x-card"><h3>📁 داده‌های متصل</h3><p class="x-sub">پروژه‌های فعلی: ${fa(projects().length)} · صندوق ورودی: ${fa(inboxItems().length)} · تسک‌های ایجنت‌ها: ${fa(agentItems().length)}. این اعداد از ذخیرهٔ واقعی خوانده می‌شوند.</p></section>` + foot;
    viewEl.querySelectorAll('[data-bform]').forEach(f => f.onsubmit = e => {
      e.preventDefault();
      const kind = f.dataset.bform, t = f.t.value.trim(); if (!t) return;
      brain[kind].unshift({ id: uid(), text: t.slice(0, 500), source: f.s.value.trim().slice(0, 120), at: Date.now() });
      saveBrain(); say('ثبت شد ✓', 'ok'); renderBrain(viewEl);
    });
    viewEl.querySelectorAll('[data-bdel]').forEach(b => b.onclick = () => {
      const kind = b.dataset.bdel;
      brain[kind] = brain[kind].filter(x => x.id !== b.dataset.bid);
      saveBrain(); renderBrain(viewEl);
    });
  }

  /* ---------- Diagnostics ---------- */
  function renderDiagnostics(viewEl) {
    let lsInfo = '—';
    try { const ks = STORE.keys(); lsInfo = fa(ks.length) + ' کلید: ' + ks.join(' · '); } catch (e) { lsInfo = 'خطا در خواندن ذخیرهٔ مرورگر'; }
    const rows = [
      ['پروتکل صفحه', location.protocol + ' (PWA فقط روی http/https فعال است؛ روی file:// آفلاین کار می‌کند)'],
      ['Service Worker', ('serviceWorker' in navigator) ? 'در دسترس مرورگر' : 'ناموجود'],
      ['ذخیرهٔ مرورگر (STORE)', lsInfo],
      ['پروژه‌های ذخیره‌شده', fa(projects().length) + ' مورد'],
      ['تسک‌های ایجنت‌ها', fa(agentItems().length) + ' مورد'],
      ['موارد صندوق ورودی', fa(inboxItems().length) + ' مورد'],
      ['Portable Brain', fa(brain.decisions.length + brain.rules.length + brain.lessons.length) + ' ثبت'],
      ['مسیرهای فعال', '#/ · #/dashboard · #/daily · #/finance · #/agents · #/agent/:id · #/checklist · #/inbox · #/plan · #/music100 · #/ai · #/music · #/company · #/personal · #/running · #/health · #/conference · #/factory · #/registry · #/connections · #/brain · #/diagnostics'],
      ['مسیرهای نامعتبر قبلی (اصلاح‌شده)', '#/projects و #/settings و #/reports قبلاً به صفحه اصلی برمی‌گشتند؛ حالا به داشبورد/سلامت سیستم هدایت می‌شوند.'],
    ].map(r => `<tr><td><b>${h(r[0])}</b></td><td>${h(r[1])}</td></tr>`).join('');
    viewEl.innerHTML = head('عیب‌یابی (Diagnostics)', 'اطلاعات زندهٔ همین نشست مرورگر؛ هیچ داده‌ای به بیرون ارسال نمی‌شود.') + `
      <section class="glass x-card"><div class="tbw"><table class="ag-tb"><tbody>${rows}</tbody></table></div>
      <p class="x-sub">سلامت سیستم، پشتیبان رمزگذاری‌شده و سطل بازیافت در <a href="#/health">سلامت سیستم</a> و منوی ⚙ بالای صفحه است.</p></section>` + foot;
  }

  /* ---------- Studio placeholder (honest status, no fake playback/generation) ---------- */
  function studio(kind) {
    return () => { const viewEl = document.getElementById('view'); if (!viewEl) return;
      const titles = { music: 'Music Studio / Music Atelier', film: 'Film Studio / Video Production', barbverse: 'Barbverse Studio' };
      const route = kind === 'music' ? '#/music' : kind === 'film' ? '#/music100' : '#/dashboard';
      viewEl.innerHTML = head(titles[kind] || kind, 'در نسخهٔ بازیابی‌شده، استودیوهای موسیقی/فیلم به‌صورت صفحهٔ مستقل با پخش یا تولید واقعی وجود ندارند؛ پروژه‌های موزیک در دستهٔ «مدیریت پروژه‌های موزیک» و آثار صوتی در مسیر #/music100 مدیریت می‌شوند. پخش، تولید تصویر/ویدیو یا اتصال Suno اینجا شبیه‌سازی نشده است.') + `
        <section class="glass x-card"><p class="x-sub">برای مدیریت واقعی پروژه‌های این حوزه از مسیر موجود استفاده کنید:</p>
        <p><a class="ag-mini" href="${route}">رفتن به مدیریت پروژه‌های موزیک</a> <a class="ag-mini" href="#/registry">رجیستری پروژه‌ها</a> <a class="ag-mini" href="#/connections">وضعیت اتصال Suno و ابزارهای تولید</a></p>
        <p class="x-sub">قابلیت‌های مصوب (گالری آثار، نسخه‌ها، قفل خطوط تأییدشده، پیشنهاد سبک، مقایسه A/B، کاور، Stem، میکس/مستر، استوری‌بورد، کاراکتر و فریم) نیازمند تأیید طراحی مرجع و سرویس خارجی معتبرند و در این نسخه «Blocked» علامت می‌خورند، نه «تکمیل‌شده».</p></section>` + foot;
    };
  }

  function register() {
    if (typeof ROUTES === 'undefined') return false;
    ROUTES['conference'] = () => renderConference(view);
    ROUTES['factory'] = () => renderFactory(view);
    ROUTES['registry'] = () => renderRegistry(view);
    ROUTES['connections'] = () => renderConnections(view);
    ROUTES['brain'] = () => renderBrain(view);
    ROUTES['diagnostics'] = () => renderDiagnostics(view);
    ROUTES['music-studio'] = studio('music');
    ROUTES['music-atelier'] = studio('music');
    ROUTES['film-studio'] = studio('film');
    ROUTES['video-production'] = studio('film');
    ROUTES['barbverse'] = studio('barbverse');
    ROUTES['idea-factory'] = () => renderFactory(view);
    ROUTES['idea-lab'] = () => renderFactory(view);
    ROUTES['idea-studio'] = () => renderFactory(view);
    ROUTES['asset-library'] = () => renderRegistry(view);
    ROUTES['prompt-library'] = () => renderBrain(view);
    ROUTES['automation'] = () => renderConnections(view);
    ROUTES['api'] = () => renderConnections(view);
    ROUTES['mcp'] = () => renderConnections(view);
    ROUTES['drive'] = () => renderConnections(view);
    ROUTES['toop'] = () => renderConnections(view);
    ROUTES['command'] = () => renderConnections(view);
    ROUTES['reports'] = () => { location.hash = '#/health'; };
    ROUTES['settings'] = () => { location.hash = '#/health'; };
    ROUTES['projects'] = () => { location.hash = '#/dashboard'; };
    return true;
  }
  if (!register()) document.addEventListener('DOMContentLoaded', register);
  else if (typeof render === 'function') render();
  return { register, caps: CAPS, missionNames: MISSION_NAMES, stages: STAGES };
})();
