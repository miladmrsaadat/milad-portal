/* ==========================================================================
   MILAD AI COMMAND PORTAL v6 — application engine
   Static, dependency-free, localStorage datastore, hash router.
   ========================================================================== */
(function () {
  'use strict';

  const D = window.PORTAL_DATA;
  const { SPECIALTIES, SPEC, ASSIGNEES, AI, TASK_STATUS, PROJECT_STATUS, PRIORITY, WORKSPACES, MONTHS } = D;
  const KEY = 'msp_v6_state_v1';
  const WEATHER_KEY = 'msp_v6_weather_v1';
  const DEFAULT_TIME_ZONE='Asia/Tehran';
  const BACKUP_SCHEMA='milad-portal-backup/2';
  const BACKUP_BINARY_LIMIT=12*1024*1024;
  const SECRET_KEY=/(?:pass(?:word|wd)?|pin|secret|token|credential|api.?key|private.?key|authorization|auth|jwt|bearer)/i;
  let weatherStale = false;
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
  const nf = new Intl.NumberFormat('fa-IR');
  const fa = (n) => nf.format(Number(n) || 0);
  const faPct = (p) => (p === null || p === undefined || p === '' ? 'نامشخص' : fa(Math.round(p)) + '٪');
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const now = () => Date.now();
  const DAY = 86400000;
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

  function load() {
    if (window.__PORTAL_PUBLIC_DEMO__ === true) return D.seedState();
    try {
      const raw = localStorage.getItem(KEY);
      if (raw) {
        const s = JSON.parse(raw);
        if (s && s.version === 6 && Array.isArray(s.projects) && Array.isArray(s.tasks)) return s;
      }
    } catch (e) { /* corrupted storage falls back to seed */ }
    const s = D.seedState();
    if(matchMedia("(prefers-reduced-motion: reduce)").matches) s.settings.motion=false;
    try { localStorage.setItem(KEY, JSON.stringify(s)); } catch (e) { toast('ذخیره‌سازی مرورگر فعال نیست؛ تغییرات تا بستن صفحه می‌مانند.', 'warn'); }
    return s;
  }
  let S = load();
  const save = () => {
    if (window.__PORTAL_PUBLIC_DEMO__ === true) return true;
    try { localStorage.setItem(KEY, JSON.stringify(S)); return true; } catch (e) { toast('ذخیره‌سازی ناموفق بود.', 'warn'); return false; }
  };

  const ui = {
    spec: '', q: '', status: '', priority: '', ai: '', sort: 'updated', page: 1, range: 90,
    open: null, calOpen: false, weatherOpen: false, financeUnlocked: false, week: null
  };

  /* -------------------------------- helpers -------------------------------- */
  const projectById = (id) => S.projects.find((p) => p.id === id || p.slug === id);
  const taskById = (id) => S.tasks.find((t) => t.id === id);
  const visibleProjects = () => S.projects.filter((p) => S.settings.showSample || !p.sample);
  const visibleTasks = () => S.tasks.filter((t) => S.settings.showSample || !t.sample);
  const byUpdated = (a, b) => new Date(b.updatedAt || b.latestUpdate || 0) - new Date(a.updatedAt || a.latestUpdate || 0);
  const inRange = (ts) => { if (!ui.range) return true; if (!ts) return false; return now() - new Date(ts).getTime() <= ui.range * DAY; };
  const specOf = (id) => SPEC[id] || SPEC.tech;
  const aiOf = (id) => AI[id] || null;
  const relTime = (ts) => {
    if (!ts) return 'نامشخص';
    const d = Math.floor((now() - new Date(ts).getTime()) / DAY);
    if (d <= 0) return 'امروز';
    if (d === 1) return 'دیروز';
    if (d < 30) return fa(d) + ' روز پیش';
    const m = Math.floor(d / 30);
    return m < 12 ? fa(m) + ' ماه پیش' : fa(Math.floor(m / 12)) + ' سال پیش';
  };
  const configuredTimeZone=()=>{const z=S?.settings?.timeZone||DEFAULT_TIME_ZONE;try{new Intl.DateTimeFormat('en',{timeZone:z});return z;}catch(_){return DEFAULT_TIME_ZONE;}};
  function dateForDisplay(value){if(typeof value==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(value)){const[y,m,d]=value.split('-').map(Number);return new Date(Date.UTC(y,m-1,d,12));}return new Date(value||now());}
  const jdate=ts=>new Intl.DateTimeFormat('fa-IR-u-ca-persian',{year:'numeric',month:'2-digit',day:'2-digit',timeZone:configuredTimeZone()}).format(dateForDisplay(ts));
  const jlong=ts=>new Intl.DateTimeFormat('fa-IR-u-ca-persian',{weekday:'long',year:'numeric',month:'long',day:'numeric',timeZone:configuredTimeZone()}).format(dateForDisplay(ts));
  function jparts(date) {
    const parts = new Intl.DateTimeFormat('en-US-u-ca-persian', { year: 'numeric', month: 'numeric', day: 'numeric', timeZone:configuredTimeZone() }).formatToParts(date);
    const get = (t) => Number((parts.find((p) => p.type === t) || {}).value);
    return { y: get('year'), m: get('month'), d: get('day') };
  }
  function pctColor(p) {
    if (p === null || p === undefined) return '#8d85a8';
    if (p <= 24) return '#fb7185';
    if (p <= 49) return '#fbbf24';
    if (p <= 75) return '#60a5fa';
    return '#34d399';
  }
  function rail(p, cls = '') {
    const known=Number.isFinite(p) && p>=0 && p<=100;
    return `<span class="rail meter ${cls}" role="progressbar" aria-label="پیشرفت پروژه" aria-valuemin="0" aria-valuemax="100" ${known?'aria-valuenow="'+p+'"':'aria-valuetext="نامشخص"'} style="--level:${known?p:0}%;--tint:${pctColor(known?p:null)}"><i></i><b aria-hidden="true">${known?fa(p)+"٪":"—"}</b></span>`;
  }
  function aiChip(id) {
    const a = aiOf(id);
    if (!a) return '<span class="chip chip--unknown">بدون واگذاری</span>';
    return `<span class="prow__ai" title="${esc(a.name)}"><i style="background:${a.color}">${esc(a.mark)}</i>${esc(a.short)}</span>`;
  }
  function aiMark(id, size = 18) {
    const a = aiOf(id);
    if (!a) return '<span class="chip chip--unknown">—</span>';
    return `<i style="width:${size}px;height:${size}px;background:${a.color};border-radius:5px;display:inline-grid;place-items:center;font-style:normal;font-family:var(--font-num);font-size:${size * 0.42}px;font-weight:800;color:#05040b">${esc(a.mark)}</i>`;
  }
  function statusChip(st) {
    const s = TASK_STATUS[st] || PROJECT_STATUS[st];
    if (!s) return '<span class="chip">—</span>';
    return `<span class="chip" style="color:${s.color};border-color:${s.color}55;background:${s.color}12">${esc(s.name)}</span>`;
  }
  function priorityChip(p) {
    const s = PRIORITY[p] || PRIORITY.normal;
    return `<span class="chip" style="color:${s.color};border-color:${s.color}55;background:${s.color}10">${esc(s.name)}</span>`;
  }
  function sampleChip(p) {
    return p.sample ? '<span class="chip chip--sample">نمایشی</span>' : '<span class="chip chip--real">ثبت اولیه</span>';
  }
  function projectHref(p) { return '#/project/' + encodeURIComponent(p.id); }
  function linkIcon(p) {
    if (p.links && p.links.length) return `<a class="prow__link" href="${esc(p.links[0])}" target="_blank" rel="noopener" title="لینک بیرونی پروژه" aria-label="لینک ${esc(p.title)}">${ICON.link}</a>`;
    return `<span role="img" class="prow__link is-empty" title="لینک ثبت نشده" aria-label="لینک ثبت نشده">${ICON.link}</span>`;
  }

  const ICON = {
    link: '<svg viewBox="0 0 24 24" width="13" height="13"><path fill="currentColor" d="M10.6 13.4a1 1 0 0 1 0-1.4l3.5-3.5a3 3 0 1 1 4.2 4.2l-2 2a1 1 0 1 1-1.4-1.4l2-2a1 1 0 1 0-1.4-1.4l-3.5 3.5a1 1 0 0 1-1.4 0ZM13.4 10.6a1 1 0 0 1 0 1.4l-3.5 3.5a3 3 0 1 1-4.2-4.2l2-2a1 1 0 0 1 1.4 1.4l-2 2a1 1 0 1 0 1.4 1.4l3.5-3.5a1 1 0 0 1 1.4 0Z"/></svg>',
    back: '<svg viewBox="0 0 24 24" width="14" height="14"><path fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" d="M4 12h15M13 6l6 6-6 6"/></svg>',
    home: '<svg viewBox="0 0 24 24" width="14" height="14"><path fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" d="m3.5 11 8.5-7 8.5 7M6 9.5V20h12V9.5"/></svg>',
    chev: '<svg viewBox="0 0 24 24" width="13" height="13"><path fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" d="m6 9 6 6 6-6"/></svg>',
    lock: '<svg viewBox="0 0 24 24"><path fill="none" stroke="currentColor" stroke-width="1.7" d="M6 10.5h12V20H6zM8.5 10.5V8a3.5 3.5 0 0 1 7 0v2.5"/></svg>',
    upload: '<svg viewBox="0 0 24 24" width="16" height="16"><path fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" d="M12 16V4m0 0L7.5 8.5M12 4l4.5 4.5M4 15v4a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-4"/></svg>'
  };

  /* ------------------------------- modal/toast ------------------------------ */
  let toastTimer = null;
  function toast(msg, type = '') {
    const root = $('#toastRoot');
    const el = document.createElement('div');
    el.className = 'toast ' + (type ? 'is-' + type : '');
    el.innerHTML = `<i></i><span>${esc(msg)}</span>`;
    root.appendChild(el);
    setTimeout(() => { el.style.opacity = '0'; el.style.transform = 'translateY(6px)'; setTimeout(() => el.remove(), 300); }, 3200);
  }
  let lastFocus = null;
  function openModal(html, cls = '') {
    lastFocus = document.activeElement;
    const root = $('#modalRoot');
    root.innerHTML = `<div class="modal ${cls}" role="dialog" aria-modal="true">${html}</div>`;
    root.hidden = false;
    document.body.classList.add('modal-open');
    const close = root.querySelector('[data-close]');
    if (close) close.focus();
  }
  function closeModal() {
    const root = $('#modalRoot');
    root.hidden = true; root.innerHTML = '';
    document.body.classList.remove('modal-open');
    if (lastFocus && lastFocus.focus) lastFocus.focus();
  }
  function modalHead(title) {
    return `<div class="modal__head"><h3>${esc(title)}</h3><button class="modal__close" type="button" data-close aria-label="بستن">×</button></div>`;
  }
  document.addEventListener('click', (e) => {
    if (e.target.id === 'modalRoot') closeModal();
    if (e.target.closest('[data-close]')) closeModal();
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { closeModal(); closePops(); }
  });

  function closePops() {
    const c = $('#calendarPop'), w = $('#weatherPop');
    if (c) c.hidden = true;
    if (w) w.hidden = true;
    $('#clockBtn') && $('#clockBtn').setAttribute('aria-expanded', 'false');
    $('#weatherBtn') && $('#weatherBtn').setAttribute('aria-expanded', 'false');
    ui.calOpen = false; ui.weatherOpen = false;
  }
  document.addEventListener('click', (e) => {
    if (!e.target.closest('#calendarPop') && !e.target.closest('#clockBtn') && !e.target.closest('#weatherPop') && !e.target.closest('#weatherBtn')) closePops();
  });

  /* ------------------------------ video handling ---------------------------- */
  const io='IntersectionObserver' in window?new IntersectionObserver(entries=>entries.forEach(en=>{const v=en.target;if(en.isIntersecting&&isVideoVisible(v))playVideo(v);else if(!en.isIntersecting)v.pause();}),{rootMargin:'0px'}):null;
  function isVideoVisible(v){if(document.hidden)return false;const r=v.getBoundingClientRect();return r.width>0&&r.height>0&&r.bottom>0&&r.right>0&&r.top<window.innerHeight&&r.left<window.innerWidth;}
  function resumeVisibleVideos(){if(!S.settings.motion||S.settings.night||document.hidden)return;$$('video[data-src]').forEach(v=>{if(isVideoVisible(v))playVideo(v);else v.pause();});}

  function playVideo(v) {
    if (!S.settings.motion || S.settings.night) { v.pause(); return; }
    if (!v.src) v.src = v.dataset.src;
    const p = v.play();
    if (p && p.catch) p.catch(() => {});
  }
  function bindVideos(scope = document) {
    $$('video[data-src]', scope).forEach((v) => {
      v.addEventListener('playing', () => v.classList.add('is-playing'), { once: false });
      v.addEventListener('pause', () => { if (!v.ended) v.classList.remove('is-playing'); });
      if (io) io.observe(v);
      else if(isVideoVisible(v)) playVideo(v);
    });
    resumeVisibleVideos();
  }
  function syncMediaState() {
    $$('video[data-src]').forEach((v) => {
      if (S.settings.night || !S.settings.motion) { v.pause(); v.classList.remove('is-playing'); }
      else if (io) io.observe(v);
    });
    resumeVisibleVideos();
  }

  /* ---------------------------------- stage --------------------------------- */
  const POD_LAYOUT = [
    { x: 106, y: 18, w: 158, h: 190, z: 22 },
    { x: 319, y: 18, w: 158, h: 190, z: 21 },
    { x: 532, y: 18, w: 158, h: 190, z: 20 },
    { x: 745, y: 18, w: 158, h: 190, z: 21 },
    { x: 958, y: 18, w: 158, h: 190, z: 22 },
    { x: 92, y: 318, w: 172, h: 206, z: 24 },
    { x: 972, y: 318, w: 172, h: 206, z: 24 },
    { x: 280, y: 575, w: 172, h: 206, z: 25 },
    { x: 784, y: 575, w: 172, h: 206, z: 25 }
  ];

  function podProjects(id) {
    return visibleProjects().filter((p) => p.specialtyId === id).sort(byUpdated).slice(0, 3);
  }

  function podHTML(sp, i) {
    const L = POD_LAYOUT[i];
    const projs = podProjects(sp.id);
    const media = window.__PORTAL_PUBLIC_DEMO__
      ? `<span class="demo-pod-art" aria-hidden="true"><i>${esc(sp.code)}</i><b></b></span>`
      : `<video muted loop playsinline preload="none" poster="assets/media/${sp.media}-poster.webp" data-src="assets/media/${sp.media}.mp4" aria-hidden="true" tabindex="-1"></video><img class="poster" src="assets/media/${sp.media}-poster.webp" alt="" loading="lazy"><img class="night" src="assets/media/${sp.media}-poster-night.webp" alt="" loading="lazy">`;
    const rows = projs.length ? projs.map((p) => `
      <a class="pod__project ${p.progress == null ? 'is-unknown' : ''}" href="${projectHref(p)}" title="${esc(p.title)}">
        <b>${esc(p.title)}</b>${rail(p.progress)}<em>${p.progress == null ? 'نامشخص' : fa(p.progress) + '٪'}</em>
      </a>`).join('') : '<span class="pod__project is-unknown"><b>بدون رکورد</b><span></span><em>—</em></span>';
    return `
      <article class="pod" data-spec="${sp.id}" style="--x:${L.x};--y:${L.y};--w:${L.w};--h:${L.h};--z:${L.z};--accent:${sp.accent};--glow:${sp.accent}33">
        <div class="pod__inner">
          <a class="pod__lid" href="#/specialty/${sp.id}" aria-label="باز کردن ${esc(sp.name)}"></a>
          <div class="pod__glass">
            <a class="pod__media" href="#/specialty/${sp.id}" aria-label="${window.__PORTAL_PUBLIC_DEMO__ ? esc(sp.code) + ' · ' : ''}باز کردن صفحهٔ ${esc(sp.name)}">
              ${media}
              <span class="pod__scan"></span>
            </a>
          </div>
          <span class="pod__base"></span>
        </div>
        <div class="pod__label">
          <a href="#/specialty/${sp.id}"><h3>${esc(sp.name)}</h3></a>
          <div class="en">${esc(sp.en)}</div>
          <div class="pod__projects">${rows}</div>
        </div>
      </article>`;
  }

  function stageHTML() {
    return `
      <div class="stage__floor" aria-hidden="true"></div>
      <div class="stage__grid" aria-hidden="true"></div>
      <svg class="stage__rings" viewBox="0 0 720 260" aria-hidden="true"><ellipse cx="360" cy="130" rx="330" ry="104"/><ellipse cx="360" cy="130" rx="250" ry="76"/><ellipse cx="360" cy="130" rx="160" ry="48"/></svg>
      <div class="hub" aria-hidden="true">
        <span class="hub__ring hub__ring--1"></span><span class="hub__ring hub__ring--2"></span><span class="hub__ring hub__ring--3"></span><span class="hub__spin"></span>
      </div>
      <svg class="cables" id="cables" viewBox="0 0 1064 920" aria-hidden="true"></svg>
      <div class="pods">${SPECIALTIES.filter((s) => s.stage).map((s, i) => podHTML(s, i)).join('')}</div>
      <div class="sara" id="saraBlock">
        <span class="sara__aura" aria-hidden="true"></span>
        ${window.__PORTAL_PUBLIC_DEMO__ ? '<div class="sara__img sara__demo-avatar" id="saraImg" role="img" aria-label="دستیار نمونهٔ Portal V7"></div>' : `<img class="sara__img" id="saraImg" src="assets/media/${S.settings.night ? 'sara-night' : 'sara'}.webp" alt="سارا، هستهٔ فرماندهی تیم هوش مصنوعی میلاد">`}
        <div class="sara__id"><b>سارا</b><span>CORE AGENT</span><i></i><span>سارا</span></div>
      </div>`;
  }

  function fitStage() {
    const wrap = $('#stageWrap');
    if (!wrap) return;
    const mobile = window.matchMedia('(max-width: 900px)').matches;
    if (mobile) { wrap.style.height = 'auto'; document.documentElement.style.setProperty('--stage-scale', '1'); document.documentElement.style.setProperty('--stage-y-scale', '1'); return; }
    const scale = Math.min(wrap.clientWidth / 1064,1.08,Math.max(.7,(innerHeight-254)/920));
    document.documentElement.style.setProperty('--stage-scale', scale.toFixed(4));
    const yScale = scale;
    document.documentElement.style.setProperty('--stage-y-scale', yScale.toFixed(4));
    wrap.style.height = (920 * yScale) + 'px';
  }

  function drawCables() {
    const svg = $('#cables');
    if (!svg || window.matchMedia('(max-width: 900px)').matches) return;
    const stage = $('#stage');
    const pods = $$('.pod', stage);
    const cx = 532, cy = 760;
    let html = '<defs>';
    pods.forEach((pod) => {
      const sp = SPEC[pod.dataset.spec];
      html += `<linearGradient id="cg-${sp.id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${sp.accent}"/><stop offset="0.65" stop-color="#a78bfa"/><stop offset="1" stop-color="#22d3ee"/></linearGradient>`;
    });
    html += '</defs>';
    pods.forEach((pod) => {
      const sp = SPEC[pod.dataset.spec];
      const x = pod.offsetLeft + pod.offsetWidth / 2;
      const y = pod.offsetTop + parseFloat(getComputedStyle(pod).getPropertyValue('--h'));
      const my = (y + cy) / 2 + (y < cy ? 46 : -46);
      const path = `M${x.toFixed(1)},${y.toFixed(1)} Q${x.toFixed(1)},${my.toFixed(1)} ${cx},${cy}`;
      html += `<g class="cable" data-spec="${sp.id}">
        <path class="cable__halo" d="${path}" stroke="${sp.accent}"/>
        <path class="cable__core" d="${path}" stroke="url(#cg-${sp.id})"/>
        <path class="cable__pulse" d="${path}" stroke="${sp.accent}"/>
      </g>`;
    });
    svg.innerHTML = html;
    pods.forEach((pod) => {
      const activate = () => $$('.cable', svg).forEach((c) => c.classList.toggle('cable--active', c.dataset.spec === pod.dataset.spec));
      const deactivate = () => $$('.cable', svg).forEach((c) => c.classList.remove('cable--active'));
      pod.addEventListener('mouseenter', activate);
      pod.addEventListener('focusin', activate);
      pod.addEventListener('mouseleave', deactivate);
      pod.addEventListener('focusout', deactivate);
    });
  }

  /* ------------------------------ quick capture ----------------------------- */
  const ATTACHMENT_DB = 'milad-v7-private-attachments';
  async function storeLocalAttachments(files) {
    if (!files || !files.length) return [];
    if (!window.indexedDB) throw new Error('ذخیرهٔ خصوصی فایل در این مرورگر پشتیبانی نمی‌شود.');
    const prepared=[];
    for (const file of files) {
      if (file.size>10*1024*1024) throw new Error('حداکثر اندازهٔ هر فایل ۱۰ مگابایت است.');
      if (/(javascript|x-msdownload|x-sh|x-executable)/i.test(file.type)) throw new Error('این نوع فایل پذیرفته نمی‌شود.');
      const bytes=await file.arrayBuffer();
      const digest=window.crypto?.subtle?Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))).map(x=>x.toString(16).padStart(2,'0')).join(''):null;
      const id=crypto.randomUUID();
      prepared.push({id,name:file.name,type:file.type||'application/octet-stream',size:file.size,sha256:digest,blob:file,createdAt:new Date().toISOString()});
    }
    return new Promise((resolve,reject)=>{
      const open=indexedDB.open(ATTACHMENT_DB,1);
      open.onupgradeneeded=()=>{if(!open.result.objectStoreNames.contains('files'))open.result.createObjectStore('files',{keyPath:'id'});};
      open.onerror=()=>reject(new Error('پایگاه فایل محلی باز نشد.'));
      open.onsuccess=()=>{const db=open.result;let tx;try{tx=db.transaction('files','readwrite');for(const item of prepared)tx.objectStore('files').put(item);}catch(e){db.close();reject(new Error('ذخیرهٔ فایل محلی ناموفق بود.'));return;}
        tx.oncomplete=()=>{db.close();resolve(prepared.map(({id,name,type,size,sha256})=>({id,name,type,size,sha256,storage:'browser-private'})));};
        tx.onerror=()=>{db.close();reject(new Error('ذخیرهٔ فایل محلی ناموفق بود.'));};
        tx.onabort=()=>{db.close();reject(new Error('ذخیرهٔ فایل محلی لغو شد.'));};
      };
    });
  }

  function openLocalAttachment(id) { const req=indexedDB.open(ATTACHMENT_DB,1); req.onsuccess=()=>{const db=req.result, q=db.transaction('files','readonly').objectStore('files').get(id);q.onsuccess=()=>{const item=q.result;if(!item)return toast('فایل محلی پیدا نشد.','warn');const url=URL.createObjectURL(item.blob);const a=document.createElement('a');a.href=url;a.download=item.name;a.rel='noopener';a.click();setTimeout(()=>URL.revokeObjectURL(url),60000);db.close();};};req.onerror=()=>toast('مخزن فایل محلی در دسترس نیست.','warn'); }

  const quick = { title: '', ai: '', priority: 'normal', spec: '', project: '', category: 'general' };
  const dashboardCal = { offset: 0, selected: null };
  function enDigits(v) { return String(v).replace(/[۰-۹]/g, d => '۰۱۲۳۴۵۶۷۸۹'.indexOf(d)).replace(/[٠-٩]/g, d => '٠١٢٣٤٥٦٧٨٩'.indexOf(d)); }
  function pParts(date){const parts=new Intl.DateTimeFormat('fa-IR-u-ca-persian',{year:'numeric',month:'numeric',day:'numeric',timeZone:configuredTimeZone()}).formatToParts(date),out={};parts.forEach(x=>{if(x.type!=='literal')out[x.type]=Number(enDigits(x.value));});return out;}
  function dateKeyInZone(date){const p=new Intl.DateTimeFormat('en-CA',{timeZone:configuredTimeZone(),year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(date),g=k=>p.find(x=>x.type===k)?.value;return `${g('year')}-${g('month')}-${g('day')}`;}
  function dateOnlyAtNoon(key){const m=/^(\d{4})-(\d{2})-(\d{2})$/.exec(key);if(!m)throw Error('Invalid date-only key');return new Date(Date.UTC(+m[1],+m[2]-1,+m[3],12));}
  function localDateKey(date){return dateKeyInZone(date);}
  function persianMonth(offset){const anchor=dateOnlyAtNoon(dateKeyInZone(new Date()));function monthStart() {
    anchor.setUTCDate(anchor.getUTCDate()-(pParts(anchor).day-1));
  }
  monthStart();
  for(let i=0;i<Math.abs(offset);i++){
    anchor.setUTCDate(anchor.getUTCDate()+(offset>0?32:-1));monthStart();
  }const wanted=pParts(anchor),same=d=>{const x=pParts(d);return x.year===wanted.year&&x.month===wanted.month;},first=new Date(anchor);while(true){const prev=new Date(first);prev.setUTCDate(prev.getUTCDate()-1);if(!same(prev))break;first.setTime(prev.getTime());}return{first,year:wanted.year,month:wanted.month};}
  function calendarEditorHTML() { if (!dashboardCal.selected) return '<p class="dash-cal__hint">یک روز را انتخاب کن تا فرم ثبت task، note یا event باز شود.</p>'; const projects = visibleProjects().filter(p => !p.sample); return `<form class="dash-entry" id="calendarEntry"><b>ثبت برای ${esc(new Intl.DateTimeFormat('fa-IR-u-ca-persian',{dateStyle:'long',timeZone:configuredTimeZone()}).format(dateForDisplay(dashboardCal.selected)))}</b><div class="dash-entry__row"><select class="select" name="entryType"><option value="task">Task</option><option value="note">Note</option><option value="event">Event</option></select><input class="input" name="title" required maxlength="300" placeholder="عنوان…"></div><div class="dash-entry__row"><select class="select" name="projectId"><option value="">بدون پروژه</option>${projects.map(p => `<option value="${esc(p.id)}">${esc(p.title)}</option>`).join('')}</select><input class="input" name="category" maxlength="80" value="general" placeholder="دسته‌بندی…"></div><button class="btn btn--solid" type="submit">ثبت در task registry</button></form>`; }
  function dashboardCalendarHTML() { const m = persianMonth(dashboardCal.offset); const monthName = new Intl.DateTimeFormat('fa-IR-u-ca-persian',{month:'long',year:'numeric',timeZone:configuredTimeZone()}).format(m.first); const start = new Date(m.first); start.setUTCDate(start.getUTCDate()-((start.getUTCDay()+1)%7)); const days = []; for (let i=0; i<42; i++) { const d = new Date(start); d.setUTCDate(start.getUTCDate()+i); const key = localDateKey(d), part = pParts(d), inMonth = part.year === m.year && part.month === m.month, items = (S.tasks || []).filter(t => t.calendarDate === key || t.dueDate === key); days.push(`<button type="button" class="dash-cal__day ${inMonth?'':'is-muted'} ${dashboardCal.selected===key?'is-selected':''}" data-cal-date="${key}"><b>${fa(part.day)}</b>${items.length ? `<i title="${fa(items.length)} مورد">${fa(items.length)}</i>` : ''}</button>`); } return `<div class="dash-cal__head"><button type="button" class="btn btn--small btn--ghost" data-cal-nav="-1">ماه قبل</button><strong>${esc(monthName)}</strong><button type="button" class="btn btn--small btn--ghost" data-cal-nav="1">ماه بعد</button></div><div class="dash-cal__week">${['شنبه','یکشنبه','دوشنبه','سه‌شنبه','چهارشنبه','پنجشنبه','جمعه'].map(x => `<span>${x}</span>`).join('')}</div><div class="dash-cal__grid">${days.join('')}</div><div id="calendarEditor">${calendarEditorHTML()}</div>`; }
  function dashboardToolsHTML() { return `<section class="dashboard-tools" aria-label="ابزارهای روزانه"><article class="dash-clock"><span class="dash-kicker">MILAD COMMAND DASHBOARD</span><strong id="dashClock">--:--:--</strong><small id="dashDate">در حال بارگذاری تاریخ…</small><a class="btn btn--small btn--solid" href="#/sara">Sara Live</a></article><article class="dash-calendar"><div id="dashCalendar">${dashboardCalendarHTML()}</div></article></section>`; }
  function bindDashboardTools() { const tick = () => { const now = new Date(), c = $('#dashClock'), d = $('#dashDate'); if (c) c.textContent = new Intl.DateTimeFormat('fa-IR',{timeZone:configuredTimeZone(),hour:'2-digit',minute:'2-digit',second:'2-digit'}).format(now); if (d) d.textContent = new Intl.DateTimeFormat('fa-IR-u-ca-persian',{timeZone:configuredTimeZone(),dateStyle:'full'}).format(now); }; tick(); clearInterval(window.__dashClock); window.__dashClock = setInterval(tick, 1000); const box = $('#dashCalendar'); if (!box) return; box.addEventListener('click', e => { const nav = e.target.closest('[data-cal-nav]'); if (nav) { dashboardCal.offset += Number(nav.dataset.calNav); box.innerHTML = dashboardCalendarHTML(); return; } const day = e.target.closest('[data-cal-date]'); if (day) { dashboardCal.selected = day.dataset.calDate; box.innerHTML = dashboardCalendarHTML(); } }); box.addEventListener('submit', e => { if (e.target.id !== 'calendarEntry') return; e.preventDefault(); const f = new FormData(e.target), title = String(f.get('title')).trim(); if (!title) return; const at = new Date().toISOString(), t = { id:D.uid('tsk'), title, kind:f.get('entryType')||'task', entryType:f.get('entryType'), calendarDate:dashboardCal.selected, dueDate:dashboardCal.selected, projectId:f.get('projectId')||null, category:String(f.get('category')||'general').trim(), assigneeId:null, specialtyId:null, priority:'normal', status:'draft', createdAt:at, updatedAt:at, completedAt:null, referredAt:null, sample:false, source:'calendar dashboard', syncState:'pending', syncOperationId:crypto.randomUUID(), history:[{at,ev:'created',to:'draft'}] }; S.tasks.unshift(t); S.calendar[dashboardCal.selected] = S.calendar[dashboardCal.selected] || []; S.calendar[dashboardCal.selected].push(t.id); persistTaskOutbox(t); save(); createSharedTask({title, projectId:t.projectId, category:t.category, priority:'normal', assigneeId:null, source:'calendar', dueDate:dashboardCal.selected,kind:t.kind}, t).then(remote => toast(remote ? 'مورد در task registry سرور ثبت شد؛ بدون مسئول.' : t.syncState==='needs-project-reconciliation' ? 'مورد حفظ شد؛ شناسهٔ پروژه نیازمند تطبیق صریح است.' : 'مورد در outbox محلی ماند و با اتصال بعدی دوباره تلاش می‌شود.', remote ? 'ok' : 'warn')); box.innerHTML = dashboardCalendarHTML(); refreshQuick(); refreshCharts(); refreshLower(); }); }

  function quickHTML() {
    const recent = visibleTasks().slice().sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt)).slice(0, 5);
    return `
      <section class="quick" id="quick" aria-labelledby="quickTitle">
        <div class="quick__head">
          <h2 id="quickTitle">ایده و تسک سریع <span>QUICK CAPTURE</span></h2>
          <p class="quick__hint">هر ایده را همین‌جا ثبت کن؛ با «ارجاع به سارا» وارد صف بازبینی می‌شود.</p>
        </div>
        <form class="quick__form" id="quickForm" autocomplete="off">
          <div class="field field--title">
            <label for="qTitle">ایده یا تسک</label>
            <input class="input" id="qTitle" name="title" placeholder="مثلاً: نسخهٔ اول صفحهٔ رزرو نوبت را بساز…" maxlength="180" required>
          </div>
          <div class="field">
            <label for="qProject">پروژه (اختیاری)</label>
            <select class="select" id="qProject" name="project"><option value="">بدون پروژه</option>${visibleProjects().filter((p) => !p.sample).slice(0,60).map((p) => `<option value="${esc(p.id)}">${esc(p.title)}</option>`).join('')}</select>
          </div>
          <div class="field">
            <label for="qCategory">دسته‌بندی</label><input class="input" id="qCategory" name="category" value="general" maxlength="80" placeholder="مثلاً: content">
          </div>
          <div class="field">
            <label for="qSpec">تخصص (اختیاری)</label>
            <select class="select" id="qSpec" name="spec">
              <option value="">بدون تخصص</option>
              ${SPECIALTIES.map((s) => `<option value="${s.id}">${esc(s.name)}</option>`).join('')}
            </select>
          </div>
          <div class="field">
            <label>اولویت</label>
            <div class="priority" id="qPriority" role="group" aria-label="اولویت">
              ${Object.entries(PRIORITY).map(([k, v]) => `<button type="button" data-p="${k}" aria-pressed="${quick.priority === k}" style="color:${v.color}"><i></i>${esc(v.name)}</button>`).join('')}
            </div>
          </div>
          <div class="field"><label for="qDueDate">موعد (اختیاری)</label><input class="input" id="qDueDate" name="dueDate" type="date"></div>
          <div class="field"><label for="qAttachments">پیوست‌های خصوصی (اختیاری)</label><input class="input" id="qAttachments" name="attachments" type="file" multiple><small>فایل فقط در مخزن خصوصی همین مرورگر می‌ماند؛ همگام‌سازی سرور تا پشتیبانی انتقال امن مسدود است.</small></div>
          <button class="btn btn--solid" type="submit">ذخیره</button>
        </form>
        <div class="assignees" id="qAssignees" role="group" aria-label="مسئول اختیاری">
          <button type="button" class="assignee" data-ai="" aria-pressed="${quick.ai === ''}" style="--brand:#94a3b8"><span class="assignee__mark">—</span>بدون مسئول</button>
          ${ASSIGNEES.map((a) => `<button type="button" class="assignee" data-ai="${a.id}" aria-pressed="${quick.ai === a.id}" style="--brand:${a.color}" title="${esc(a.name)}"><span class="assignee__mark">${esc(a.mark)}</span>${esc(a.short)}</button>`).join('')}
        </div>
        <div class="quick__list" id="quickList">${quickListHTML(recent)}</div>
      </section>`;
  }
  function quickListHTML(list) {
    if (!list.length) return '<div class="quick__empty">هنوز تسکی ثبت نشده است. اولین ایده را بنویس.</div>';
    return list.map((t) => {
      const a = aiOf(t.assigneeId);
      const referred = !!t.referredAt;
      const label = t.status === 'referred' ? 'در صف سارا ✓' : referred ? 'ارجاع‌شده ✓' : 'ارجاع به سارا';
      const sync = t.syncState && t.syncState !== 'synced' ? `<small class="task-sync-state">${esc(t.syncState==='needs-project-reconciliation'?'نیازمند تطبیق شناسهٔ پروژه':t.syncState==='manual_required_attachments'?'پیوست محلی؛ انتقال سرور غیرفعال':t.syncState==='sync_error'?'در صف آفلاین':t.syncState==='pending_sara_assignment'?'ارجاع محلی؛ تأیید سرور در انتظار':'در صف همگام‌سازی')} · ${esc(t.syncMessage||'')}</small>` : '';
      const files = (t.attachments||[]).map(a=>a.id?`<button type="button" class="qtask__file" data-local-attachment="${esc(a.id)}">${esc(a.name)}</button>`:`<small>${esc(a.name||'پیوست')}</small>`).join(' ');
      return `<div class="qtask" data-task="${esc(t.id)}">
        <span class="qtask__title">${esc(t.title)} <small>${relTime(t.createdAt)}${t.dueDate ? ' · موعد '+esc(t.dueDate) : ''}${t.sample ? ' · نمایشی' : ''}</small>${sync}${files}</span>
        <span class="qtask__assignee">${a ? `<i style="background:${a.color}">${esc(a.mark)}</i>${esc(a.short)}` : '—'}</span>
        ${priorityChip(t.priority)}
        ${statusChip(t.status)}
        <button class="qtask__ref" type="button" data-refer="${t.id}" data-referred="${referred ? '1' : '0'}">${label}</button>
      </div>`;
    }).join('');
  }
  function refreshQuick() {
    const page=$('.dashboard-page');
    if(page){
      const updated=document.createElement('template');
      updated.innerHTML=dashboardStats(visibleProjects().slice().sort(byUpdated));
      for(const section of ['.dash-summary:not(.newest)','.newest']){
        const node=$(section,updated.content);
        if(node)$(section,page)?.replaceWith(node);
      }
      folders?.dashboard();
    }
    const box = $('#quickList');
    if (box) box.innerHTML = quickListHTML(visibleTasks().slice().sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt)).slice(0, 5));
    bindQuickList();
  }
  function bindQuickList() {
    $$('[data-refer]').forEach((b) => b.addEventListener('click', () => referTask(b.dataset.refer)));
    $$('[data-local-attachment]').forEach(b=>b.addEventListener('click',()=>openLocalAttachment(b.dataset.localAttachment)));
  }
  function referTask(id) {
    const t=taskById(id); if(!t)return;
    if(t.referredAt||t.status!=='draft'){toast('این تسک قبلاً به سارا ارجاع شده است؛ در صف بازبینی است.','ok');return;}
    const at=new Date().toISOString();t.status='referred';t.assigneeId='sara';t.responsibleAgent='sara';t.referredAt=at;t.updatedAt=at;
    t.history=Array.isArray(t.history)?t.history:[];t.history.push({at,ev:'referred',to:'referred',responsibleAgent:'sara'});
    t.saraAssignmentOperationId=t.saraAssignmentOperationId||crypto.randomUUID();t.syncState='pending_sara_assignment';t.syncMessage='ارجاع محلی در انتظار تأیید سرور؛ اجرای بیرونی انجام نشده است.';
    save();refreshQuick();refreshCharts();refreshLower();if(location.hash.includes('tasks'))renderTasks();else if(location.hash.includes('sara'))renderSara();
    syncSaraAssignment(t).then(ok=>{if(ok){if(location.hash.includes('sara'))renderSara();else if(location.hash.includes('tasks'))renderTasks();refreshQuick();refreshCharts();refreshLower();toast('ارجاع سارا روی سرور تأیید شد؛ اجرای بیرونی انجام نشده است.','ok');}else{refreshQuick();toast('ارجاع محلی حفظ شد؛ سرور هنوز آن را تأیید نکرده است.','warn');}});
  }
  function mergeTaskHistory(a,b){return [...new Map([...(Array.isArray(a)?a:[]),...(Array.isArray(b)?b:[])].map(x=>[`${x.at||''}:${x.ev||''}:${x.to||''}`,x])).values()];}
  async function syncSaraAssignment(task){
    if(!task||!task.remote){if(task){task.syncState='pending_sara_assignment';save();}return false;}
    const op=task.saraAssignmentOperationId||(task.saraAssignmentOperationId=crypto.randomUUID());
    try{const data=await v7Api(`/api/v1/tasks/${encodeURIComponent(task.id)}`,{method:'PATCH',headers:{'Idempotency-Key':`sara-assignment-${op}`},body:JSON.stringify({expectedRevision:Number(task.serverRevision)||0,status:'referred',responsibleAgent:'sara'})});const row=data.task||data;if(row.id&&row.id!==task.id)throw Error('server_task_id_mismatch');task.status=row.status||'referred';task.assigneeId=row.responsibleAgent||'sara';task.responsibleAgent=row.responsibleAgent||'sara';task.serverRevision=Number(row.revision??data.revision??task.serverRevision)||0;remoteTasks.revision=Math.max(remoteTasks.revision,data.revision||0);task.updatedAt=row.updatedAt||task.updatedAt;task.remote=true;task.syncState='synced';task.syncMessage='';task.history=mergeTaskHistory(task.history,row.history);save();return true;}catch(e){task.syncState='pending_sara_assignment';task.syncMessage=e?.data?.error||'server_unavailable';save();return false;}
  }
  const remoteTasks={revision:0,projectIds:new Set(),projectMap:{},projects:[],ready:false,syncing:false,syncSequence:0};
  function persistTaskOutbox(task) {
    S.taskOutbox = Array.isArray(S.taskOutbox) ? S.taskOutbox : [];
    if (!S.taskOutbox.includes(task.id)) S.taskOutbox.push(task.id);
    task.syncState = task.syncState || 'pending';
    save();
  }
  function removeTaskOutbox(id) {
    S.taskOutbox = (Array.isArray(S.taskOutbox) ? S.taskOutbox : []).filter(x => x !== id);
    const task = taskById(id); if (task) task.syncState = 'synced';
    save();
  }
  function normalizeServerTask(row) {
    return {...row, assigneeId:row.responsibleAgent||null, remote:true, sample:false,
      serverRevision:row.revision, canonicalProjectId:row.projectId||null,
      syncState:'synced',calendarDate:row.source==='calendar'?row.dueDate:null,
      referredAt:row.referredAt||(row.status==='referred'?row.updatedAt:null),
      history:Array.isArray(row.history)?row.history:[]};
  }
  async function syncServerTasks(){
    if(remoteTasks.syncing)return;remoteTasks.syncing=true;const sequence=++remoteTasks.syncSequence;
    try{const[tasks,projects]=await Promise.all([v7Api('/api/v1/tasks'),v7Api('/api/v1/projects')]);if(sequence!==remoteTasks.syncSequence)return;const revision=Math.max(tasks.revision||0,projects.revision||0);if(revision<remoteTasks.revision)return;remoteTasks.revision=revision;remoteTasks.projects=projects.projects||[];remoteTasks.projectIds=new Set(remoteTasks.projects.map(p=>p.id));remoteTasks.projectMap=projects.projectAliases||{};remoteTasks.ready=true;
      const previous=new Map(S.tasks.map(t=>[t.id,t]));const remote=(tasks.tasks||[]).map(raw=>{const server=normalizeServerTask(raw),old=previous.get(server.id);previous.delete(server.id);if(!old)return server;const dirty=old.syncState&&old.syncState!=='synced',sr=Number(server.serverRevision)||0,lr=Number(old.serverRevision)||0,newer=sr>lr||(sr===lr&&Date.parse(server.updatedAt||0)>Date.parse(old.updatedAt||0));const merged=dirty?{...server,...old}:(newer?{...old,...server}:{...server,...old});merged.remote=true;merged.serverRevision=Math.max(sr,lr);merged.canonicalProjectId=server.canonicalProjectId;merged.serverReceipt=old.serverReceipt||server.serverReceipt||null;merged.history=mergeTaskHistory(server.history,old.history);if(!dirty){merged.syncState='synced';delete merged.syncMessage;delete merged.syncPayload;}return merged;});
      S.tasks=[...remote,...previous.values()];S.taskOutbox=Array.isArray(S.taskOutbox)?S.taskOutbox:[];const serverIds=new Set((tasks.tasks||[]).map(t=>t.id));S.taskOutbox=S.taskOutbox.filter(id=>{if(!serverIds.has(id))return true;const t=taskById(id);if(t&&t.syncState==='pending_sara_assignment')return true;if(t){t.remote=true;t.syncState='synced';delete t.syncPayload;}return false;});save();refreshQuick();refreshCharts();refreshLower();
      for(const id of [...S.taskOutbox]){const t=taskById(id);if(t&&!t.remote&&['pending','sync_error','pending_sara_assignment'].includes(t.syncState))await createSharedTask(t,t,0);}for(const t of S.tasks.filter(x=>x.syncState==='pending_sara_assignment'&&x.remote))await syncSaraAssignment(t);
    }catch(_){if(sequence===remoteTasks.syncSequence)remoteTasks.ready=false;}finally{if(sequence===remoteTasks.syncSequence)remoteTasks.syncing=false;}
  }
  function reconcileTaskProject(localProjectId) {
    if (!remoteTasks.ready || !localProjectId) return;
    const localProject = projectById(localProjectId);
    const choices = remoteTasks.projects.filter(p => p.id !== localProjectId);
    if (!choices.length) { toast(`شناسهٔ پروژهٔ «${localProject?.title || localProjectId}» هنوز در رجیستری سرور نیست؛ تسک محلی حفظ شد. ابتدا پروژه را در همان رجیستری ثبت کنید.`, 'warn'); return; }
    openModal(modalHead('تطبیق صریح شناسهٔ پروژه') + `<p>پروژهٔ محلی «${esc(localProject?.title || localProjectId)}» با شناسهٔ <code>${esc(localProjectId)}</code> در سرور پیدا نشد. یک رکورد canonical را صریحاً انتخاب کنید؛ تطبیق خودکار بر اساس عنوان انجام نمی‌شود.</p><form id="projectReconcileForm"><label class="field"><span>پروژهٔ canonical موجود</span><select class="select" name="projectId" required>${choices.map(p=>`<option value="${esc(p.id)}">${esc(p.title)} · ${esc(p.id)}</option>`).join('')}</select></label><div class="modal__actions"><button class="btn btn--solid" type="submit">ثبت تطبیق</button><button class="btn btn--ghost" type="button" data-close>فعلاً نه</button></div></form>`);
    $('#projectReconcileForm').addEventListener('submit', async e => { e.preventDefault(); const projectId = new FormData(e.target).get('projectId'); const body = { localProjectId, projectId, expectedRevision:remoteTasks.revision }; try { const data = await v7Api('/api/v1/project-aliases', {method:'POST',headers:{'Idempotency-Key':'project-alias-'+crypto.randomUUID()},body:JSON.stringify(body)}); remoteTasks.revision = data.revision || remoteTasks.revision; remoteTasks.projectMap[localProjectId] = projectId; closeModal(); S.taskOutbox.forEach(id=>{const t=taskById(id);if(t&&t.projectId===localProjectId)t.syncState='pending';}); save(); await syncServerTasks(); toast('تطبیق شناسهٔ پروژه روی سرور ثبت شد.','ok'); } catch(err) { if (err.data?.error === 'stale_revision') { closeModal(); await syncServerTasks(); reconcileTaskProject(localProjectId); } else toast('تطبیق ثبت نشد؛ دادهٔ محلی دست‌نخورده ماند.','warn'); } });
  }
  async function createSharedTask(input, localTask, retry = 0) {
    if (!remoteTasks.ready) { persistTaskOutbox(localTask); return false; }
    if ((input.attachments || []).length) { localTask.syncState='manual_required_attachments'; localTask.syncMessage='فایل‌ها در فضای خصوصی همین مرورگر نگه داشته شده‌اند؛ API سرور هنوز انتقال امن باینری را پشتیبانی نمی‌کند.'; S.taskOutbox=(S.taskOutbox||[]).filter(x=>x!==localTask.id); save(); return false; }
    const localProjectId = input.projectId || null;
    const canonicalProjectId = !localProjectId ? null : (remoteTasks.projectIds.has(localProjectId) ? localProjectId : remoteTasks.projectMap[localProjectId]);
    if (localProjectId && !canonicalProjectId) { localTask.syncState='needs-project-reconciliation'; localTask.syncMessage='شناسهٔ پروژه در رجیستری سرور تطبیق نشده است؛ هیچ رابطه‌ای حذف یا null نشده.'; persistTaskOutbox(localTask); reconcileTaskProject(localProjectId); return false; }
    localTask.syncOperationId = localTask.syncOperationId || crypto.randomUUID();
    localTask.syncPayload = localTask.syncPayload || { id:localTask.id, title:input.title, projectId:canonicalProjectId, sourceProjectId:localProjectId && localProjectId!==canonicalProjectId ? localProjectId : null, kind:input.kind || 'task', category:input.category || 'general', priority:input.priority || 'normal', responsibleAgent:input.assigneeId || null, source:input.source==='calendar'?'calendar':'quick_capture', dueDate:input.dueDate || null, notes:input.notes || null, status:input.status || localTask.status || 'draft', attachments:[], expectedRevision:remoteTasks.revision };
    persistTaskOutbox(localTask);
    try {
      const data = await v7Api('/api/v1/tasks', { method:'POST', headers:{'Idempotency-Key':'task-'+localTask.syncOperationId}, body:JSON.stringify(localTask.syncPayload) });
      remoteTasks.revision=data.revision||remoteTasks.revision;localTask.remote=true;localTask.canonicalProjectId=data.task.projectId||null;localTask.serverReceipt=data.receipt?.id||null;localTask.serverRevision=data.task.revision||remoteTasks.revision;localTask.syncState='synced';delete localTask.syncPayload;S.taskOutbox=(S.taskOutbox||[]).filter(x=>x!==localTask.id);save();refreshQuick();if(localTask.status==='referred'&&localTask.responsibleAgent==='sara'&&data.task.status!=='referred')await syncSaraAssignment(localTask);return true;
    } catch (err) {
      if (err.data?.error === 'stale_revision' && retry < 1) {
        try { const [ts, ps] = await Promise.all([v7Api('/api/v1/tasks'), v7Api('/api/v1/projects')]); remoteTasks.revision=Math.max(ts.revision||0,ps.revision||0); remoteTasks.projects=ps.projects||[]; remoteTasks.projectIds=new Set(remoteTasks.projects.map(p=>p.id)); remoteTasks.projectMap=ps.projectAliases||{};
          const existing=(ts.tasks||[]).find(x=>x.id===localTask.id); if(existing){localTask.remote=true;localTask.syncState='synced';localTask.canonicalProjectId=existing.projectId||null;localTask.serverRevision=existing.revision||ts.revision;localTask.serverReceipt=localTask.serverReceipt||null;S.taskOutbox=(S.taskOutbox||[]).filter(x=>x!==localTask.id);save();if(localTask.status==='referred'&&localTask.responsibleAgent==='sara'&&(existing.status!=='referred'||existing.responsibleAgent!=='sara'))await syncSaraAssignment(localTask);return true;}
          localTask.syncOperationId=crypto.randomUUID(); delete localTask.syncPayload; localTask.syncState='pending'; save(); return createSharedTask(input,localTask,retry+1);
        } catch (_) {}
      }
      localTask.syncState = err.data?.error === 'project_reconciliation_required' ? 'needs-project-reconciliation' : 'sync_error'; localTask.syncMessage=err.data?.error || 'server_unavailable';
      if(localTask.syncState==='needs-project-reconciliation'&&localProjectId) reconcileTaskProject(localProjectId);
      save(); return false;
    }
  }

  function bindQuickForm() {
    const form = $('#quickForm');
    if (!form) return;
    const title = $('#qTitle');
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const val = title.value.trim();
      if (!val) { title.focus(); return; }
      const files = [...($('#qAttachments')?.files || [])];
      let attachments=[]; try { attachments=await storeLocalAttachments(files); } catch(err) { toast(err.message,'warn'); return; }
      const at = new Date().toISOString();
      const t = {
        id: D.uid('tsk'), title: val, assigneeId: quick.ai || null, projectId: $('#qProject').value || null, category: $('#qCategory').value.trim() || 'general', specialtyId: $('#qSpec').value || null,
        priority: quick.priority, status: 'draft', createdAt: at, updatedAt: at, completedAt: null, dueDate:$('#qDueDate').value||null, attachments, kind:'task',
        referredAt: null, sample: false, source: 'ثبت دستی در پورتال', syncState:'pending', syncOperationId:crypto.randomUUID(), history: [{ at, ev: 'created', to: 'draft' }]
      };
      S.tasks.unshift(t); if(attachments.length)t.syncState='manual_required_attachments'; else persistTaskOutbox(t); save();
      createSharedTask({title:val, projectId:t.projectId, category:t.category, priority:t.priority, assigneeId:t.assigneeId, source:'quick_capture', dueDate:t.dueDate, attachments}, t).then(remote => toast(remote ? 'تسک در task registry سرور ثبت شد.' : attachments.length ? 'تسک و فایل‌ها در مرورگر حفظ شدند؛ ارسال امن فایل هنوز در دسترس نیست.' : t.syncState==='needs-project-reconciliation' ? 'تسک حفظ شد؛ شناسهٔ پروژه برای همگام‌سازی نیازمند تطبیق صریح است.' : 'تسک در outbox محلی ماند و با اتصال بعدی دوباره تلاش می‌شود.', remote ? 'ok' : 'warn'));
      title.value = ''; $('#qSpec').value = ''; quick.spec = ''; $('#qDueDate').value=''; $('#qAttachments').value='';
      refreshQuick(); refreshCharts(); refreshLower();
      title.focus();
    });
    $('#qPriority').addEventListener('click', (e) => {
      const b = e.target.closest('button[data-p]');
      if (!b) return;
      quick.priority = b.dataset.p;
      $$('#qPriority button').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
    });
    $('#qAssignees').addEventListener('click', (e) => {
      const b = e.target.closest('button[data-ai]');
      if (!b) return;
      quick.ai = b.dataset.ai;
      $$('#qAssignees .assignee').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
    });
    bindQuickList();
  }

  /* --------------------------------- charts -------------------------------- */
  function chartCard(id, title, sub, accent, body, foot = '') {
    return `<article class="chart" style="--chart-accent:${accent}">
      <div class="chart__head"><div><div class="chart__title">${esc(title)}</div><div class="chart__sub">${esc(sub)}</div></div><span class="chart__badge" data-badge="${id}">${S.settings.showSample ? 'شامل نمایشی' : 'فقط ثبت‌شده'}</span></div>
      <div class="chart__body" data-chart="${id}">${body}</div>
      <div class="chart__foot"><span>${foot}</span><button class="chart__link" type="button" data-detail="${id}">جزئیات ←</button></div>
    </article>`;
  }
  function taskLegend() {
    return `<span class="legend">${['draft', 'referred', 'accepted', 'assigned', 'progress', 'done'].map((k) => `<span><i style="background:${TASK_STATUS[k].color}"></i>${TASK_STATUS[k].name}</span>`).join('')}</span>`;
  }

  function chartTasksBody() {
    const tasks = visibleTasks().filter((t) => inRange(t.updatedAt || t.createdAt));
    if (!tasks.length) return '<div class="chart__empty"><p><b>بدون داده</b>هنوز تسکی ثبت نشده است.</p></div>';
    const max = Math.max(1, ...ASSIGNEES.map((a) => tasks.filter((t) => t.assigneeId === a.id).length));
    const W = 340, H = 150, base = 132, maxH = 104, step = 328 / ASSIGNEES.length, bw = 20;
    let bars = '';
    ASSIGNEES.forEach((a, i) => {
      const x = 6 + i * step + (step - bw) / 2;
      let y = base;
      Object.keys(TASK_STATUS).forEach((st) => {
        if (st === 'archived') return;
        const n = tasks.filter((t) => t.assigneeId === a.id && t.status === st).length;
        if (!n) return;
        const h = (n / max) * maxH;
        y -= h;
        bars += `<rect class="bar" tabindex="0" x="${x}" y="${y}" width="${bw}" height="${h}" rx="2" fill="${TASK_STATUS[st].color}" data-ai="${a.id}" data-st="${st}" data-tip="${esc(a.name)} — ${esc(TASK_STATUS[st].name)}: ${fa(n)}"><title>${esc(a.name)} — ${esc(TASK_STATUS[st].name)}: ${fa(n)}</title></rect>`;
      });
      bars += `<text class="axis-label" x="${x + bw / 2}" y="146" text-anchor="middle">${esc(a.mark)}</text>`;
    });
    return `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="تسک‌ها به تفکیک پلتفرم و وضعیت">
      <line class="gridline" x1="4" y1="${base}" x2="${W - 4}" y2="${base}"/>
      <line class="gridline" x1="4" y1="${base - maxH / 2}" x2="${W - 4}" y2="${base - maxH / 2}"/>
      ${bars}
    </svg>`;
  }

  function chartProjectsBody() {
    const list = visibleProjects().filter((p) => inRange(p.updatedAt || p.latestUpdate)).slice().sort(byUpdated).slice(0, 10);
    if (!list.length) return '<div class="chart__empty"><p><b>بدون داده</b>پروژه‌ای ثبت نشده است.</p></div>';
    return `<div class="prog-rows">${list.map((p) => `<a class="prog-row" href="${projectHref(p)}" title="${esc(p.title)}"><b>${esc(p.title)}</b>${rail(p.progress)}<em>${p.progress == null ? 'نامشخص' : fa(p.progress) + '٪'}</em></a>`).join('')}</div>`;
  }

  function chartMusicBody() {
    const works = visibleProjects().filter((p) => p.specialtyId === 'music').sort(byUpdated).slice(0, 10);
    if (!works.length) return '<div class="chart__empty"><p><b>بدون داده</b>پروژهٔ موسیقی ثبت نشده است.</p></div>';
    return `<div class="prog-rows">${works.map((p) => {
      const v = p.versions && p.versions.length ? p.versions.length : 0;
      return `<button class="prog-row" type="button" data-music="${p.id}" style="background:none;border:0;padding:0;text-align:right"><b>${esc(p.title)} ${v ? `<span class="chip" style="font-size:6.5px;padding:0 4px">${fa(v)} نسخه</span>` : '<span class="chip chip--unknown" style="font-size:6.5px;padding:0 4px">بدون نسخه</span>'}</b>${rail(p.progress)}<em>${p.progress == null ? '—' : fa(p.progress) + '٪'}</em></button>`;
    }).join('')}</div>`;
  }

  function financeData() {
    if (!S.finance || !S.finance.months) return null;
    const m = S.finance.months.filter((x) => x.revenue != null);
    return m.length ? S.finance : null;
  }
  function chartFinanceBody() {
    if (window.__PORTAL_PUBLIC_DEMO__) return '<div class="chart__empty"><p>حسابداری خصوصی در نمونه عمومی در دسترس نیست.</p></div>';
    return '<div class="chart__empty"><p><b>حسابداری خصوصی</b>گزارش جمعه تا جمعه، ورود PDF، دسته‌بندی و تطبیق مانده.</p><a class="btn btn--small btn--solid" href="#/accounting">باز کردن دفتر حسابداری</a></div>';
  }

  function weekStart(offset) {
    const d = new Date(); d.setHours(0, 0, 0, 0);
    const dow = d.getDay(); // Sat=6
    const sinceSat = (dow + 1) % 7;
    d.setDate(d.getDate() - sinceSat - offset * 7);
    return d.getTime();
  }
  function chartThroughputBody() {
    const tasks = visibleTasks();
    if (!tasks.length) return '<div class="chart__empty"><p><b>بدون داده</b>تسکی برای محاسبهٔ هفتگی نیست.</p></div>';
    const weeks = [];
    const count = ui.range === 30 ? 4 : ui.range === 90 ? 8 : 12;
    for (let i = count - 1; i >= 0; i--) {
      const start = weekStart(i), end = start + 7 * DAY;
      const created = tasks.filter((t) => { const x = new Date(t.createdAt).getTime(); return x >= start && x < end; }).length;
      const done = tasks.filter((t) => t.completedAt && (() => { const x = new Date(t.completedAt).getTime(); return x >= start && x < end; })()).length;
      weeks.push({ start, end, created, done });
    }
    const max = Math.max(1, ...weeks.map((w) => Math.max(w.created, w.done)));
    return `<div class="throughput">${weeks.map((w) => {
      const label = new Intl.DateTimeFormat('fa-IR-u-ca-persian', { month: 'numeric', day: 'numeric' }).format(new Date(w.start));
      return `<button class="tweek" type="button" data-week="${w.start}" style="background:none;border:0" title="هفتهٔ ${label} — ایجاد ${fa(w.created)} / تحویل ${fa(w.done)}"><span class="tweek__bars"><i style="height:${(w.created / max) * 108}px;--c:#8b5cf6"></i><i class="done" style="height:${(w.done / max) * 108}px"></i></span><span>${label}</span></button>`;
    }).join('')}</div>`;
  }

  function chartWorkloadBody() {
    const tasks = visibleTasks().filter((t) => !['done', 'archived'].includes(t.status) && (now() - new Date(t.createdAt).getTime()) > 14 * DAY);
    const blocked = visibleProjects().filter((p) => p.status === 'blocked');
    const groups = Object.keys(PRIORITY).map((k) => ({ k, tasks: tasks.filter((t) => t.priority === k).length, blocked: blocked.filter((p) => p.priority === k).length }));
    const max = Math.max(1, ...groups.map((g) => g.tasks + g.blocked));
    return `<div class="workload">${groups.map((g) => `<button class="wcol" type="button" data-workload="${g.k}" style="background:none;border:0" title="${esc(PRIORITY[g.k].name)}: ${fa(g.tasks)} تسک معوق، ${fa(g.blocked)} پروژهٔ متوقف"><span class="wcol__bar" style="height:${Math.max(6, ((g.tasks + g.blocked) / max) * 92)}px;--c:${PRIORITY[g.k].color}"><b>${fa(g.tasks + g.blocked)}</b></span><span>${esc(PRIORITY[g.k].name)}</span><em>${fa(g.tasks)} معوق · ${fa(g.blocked)} متوقف</em></button>`).join('')}</div>`;
  }

  function chartsHTML() {
    return `<section class="section" id="charts" aria-labelledby="chartsTitle">
      <div class="section__head"><h2 id="chartsTitle">شش نمودار فرماندهی</h2><div class="section__tools"><p>بررسی تعاملی با کلیک؛ اعداد نامعلوم صفر نیستند.</p><div class="rangebox" role="group" aria-label="بازهٔ زمانی نمودارها"><span>بازه</span><button type="button" data-range="30" aria-pressed="false">۳۰ روز</button><button type="button" data-range="90" aria-pressed="true">۹۰ روز</button><button type="button" data-range="180" aria-pressed="false">۱۸۰ روز</button><button type="button" data-range="0" aria-pressed="false">همه</button></div></div></div>
      <div class="charts-grid">
        ${chartCard('tasks', 'تسک‌ها به تفکیک پلتفرم', 'انباشته بر اساس وضعیت', '#8b5cf6', chartTasksBody(), taskLegend())}
        ${chartCard('projects', 'پیشرفت ۱۰ پروژهٔ آخر', 'بر اساس آخرین فعالیت معنادار', '#22d3ee', chartProjectsBody(), 'شامل تخصص‌های ده‌گانه')}
        ${chartCard('music', 'پروژه‌های موسیقی', 'آثار یکتا و نسخه‌های فرزند', '#e879f9', chartMusicBody(), 'نسخه‌ها زیر اثر کانونی')}
        ${chartCard('finance', 'حسابداری و گزارش بانکی', 'جمعه تا جمعه', '#e8b867', chartFinanceBody(), 'فقط مالک · واحد تأییدشده')}
        ${chartCard('throughput', 'توان تحویل هفتگی', 'ایجاد در برابر تحویل — ۸ هفته', '#60a5fa', chartThroughputBody(), 'شنبه تا جمعه')}
        ${chartCard('workload', 'بار معوق و متوقف', 'بر اساس اولویت واقعی', '#fb7185', chartWorkloadBody(), 'تسک > ۱۴ روز + پروژهٔ متوقف')}
      </div>
    </section>`;
  }
  function refreshCharts() {
    const map = { tasks: chartTasksBody, projects: chartProjectsBody, music: chartMusicBody, finance: chartFinanceBody, throughput: chartThroughputBody, workload: chartWorkloadBody };
    Object.entries(map).forEach(([id, fn]) => {
      const el = $(`[data-chart="${id}"]`);
      if (el) { el.innerHTML = fn(); bindChart(id); }
    });
    $$('.chart__badge').forEach((b) => b.textContent = S.settings.showSample ? 'شامل نمایشی' : 'فقط ثبت‌شده');
  }
  function bindChart(id) {
    const el = $(`[data-chart="${id}"]`);
    if (!el) return;
    el.querySelectorAll('[data-tip]').forEach((n) => {
      n.addEventListener('mousemove', (e) => showTip(e, n.dataset.tip));
      n.addEventListener('mouseleave', hideTip);
      n.addEventListener('focus', () => showTipAt(n, n.dataset.tip));
      n.addEventListener('blur', hideTip);
    });
    el.querySelectorAll('[data-ai]').forEach((n) => n.addEventListener('click', () => openTaskModal(n.dataset.ai, n.dataset.st)));
    el.querySelectorAll('[data-music]').forEach((n) => n.addEventListener('click', () => openMusicModal(n.dataset.music)));
    el.querySelectorAll('[data-week]').forEach((n) => n.addEventListener('click', () => openWeekModal(Number(n.dataset.week))));
    el.querySelectorAll('[data-workload]').forEach((n) => n.addEventListener('click', () => openWorkloadModal(n.dataset.workload)));
    el.querySelectorAll('[data-finance]').forEach((n) => n.addEventListener('click', () => financeAction(n.dataset.finance)));
  }
  function bindRange() {
    $$('[data-range]').forEach((b) => b.addEventListener('click', () => {
      ui.range = Number(b.dataset.range);
      $$('[data-range]').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
      refreshCharts();
      toast('بازهٔ نمودارها: ' + (ui.range ? fa(ui.range) + ' روز' : 'همهٔ رکوردها'), 'ok');
    }));
  }
  function bindCharts() {
    ['tasks', 'projects', 'music', 'finance', 'throughput', 'workload'].forEach(bindChart);
    $$('[data-detail]').forEach((b) => b.addEventListener('click', () => openChartDetail(b.dataset.detail)));
  }

  function showTip(e, text) { const t = $('#tooltip'); t.innerHTML = text; t.hidden = false; t.style.left = e.clientX + 'px'; t.style.top = e.clientY - 8 + 'px'; }
  function showTipAt(el, text) { const r = el.getBoundingClientRect(); const t = $('#tooltip'); t.innerHTML = text; t.hidden = false; t.style.left = (r.left + r.width / 2) + 'px'; t.style.top = (r.top - 6) + 'px'; }
  function hideTip() { $('#tooltip').hidden = true; }

  /* ---------------------------- project list home --------------------------- */
  function projectRow(p) {
    return `<div class="prow" data-id="${p.id}">
      <div class="prow__title"><a href="${projectHref(p)}">${esc(p.title)}</a><span class="prow__spec">${esc(specOf(p.specialtyId).name)}</span>${p.sample ? '<span class="chip chip--sample">نمایشی</span>' : ''}</div>
      ${rail(p.progress)}
      <span class="prow__pct ${p.progress == null ? 'is-unknown' : ''}" style="color:${pctColor(p.progress)}">${faPct(p.progress)}</span>
      <span>${aiChip(p.assigneeId)}</span>
      ${linkIcon(p)}
      <div class="prow__notes"><input type="text" value="${esc(p.notes || '')}" placeholder="توضیحات…" data-note="${p.id}" aria-label="توضیحات ${esc(p.title)}"></div>
    </div>`;
  }
  function projectsSectionHTML() {
    const list = visibleProjects().slice().sort(byUpdated).slice(0, 10);
    return `<section class="section" id="latest" aria-labelledby="latestTitle">
      <div class="section__head"><h2 id="latestTitle">۱۰ پروژهٔ تازه</h2><div><a href="#/registry">مدیریت کل پروژه‌ها و ایده‌ها ←</a> · <a href="#/projects">همهٔ پروژه‌ها</a></div></div>
      <div class="projects">
        <div class="projects__head"><span>پروژه</span><span>پیشرفت</span><span>درصد</span><span>پلتفرم</span><span>لینک</span><span>توضیحات</span></div>
        ${list.length ? list.map(projectRow).join('') : '<div class="empty">هنوز پروژه‌ای ثبت نشده است.</div>'}
      </div>
    </section>`;
  }
  function bindNotes() {
    $$('[data-note]').forEach((inp) => {
      const commit = () => {
        const p = projectById(inp.dataset.note);
        if (!p) return;
        const val = inp.value.trim();
        if ((p.notes || '') === val) return;
        p.notes = val; p.updatedAt = new Date().toISOString(); save();
        toast('توضیحات ذخیره شد.', 'ok');
      };
      inp.addEventListener('blur', commit);
      inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); inp.blur(); } });
    });
  }

  /* --------------------------------- lower --------------------------------- */
  function overdueTasks() {
    return visibleTasks().filter((t) => !['done', 'archived'].includes(t.status) && (now() - new Date(t.createdAt).getTime()) > 14 * DAY);
  }
  function lowerHTML() {
    const overdue = overdueTasks();
    const blocked = visibleProjects().filter((p) => p.status === 'blocked');
    const referred = visibleTasks().filter((t) => t.status === 'referred');
    const noNext = visibleTasks().filter((t) => ['accepted', 'assigned', 'progress'].includes(t.status) && !t.nextAction);
    const items = [
      ...overdue.slice(0, 2).map((t) => ({ title: t.title, meta: 'معوق · ' + relTime(t.createdAt), href: '#/tasks?focus=' + t.id, c: '#fb7185' })),
      ...blocked.slice(0, 1).map((p) => ({ title: p.title, meta: 'پروژهٔ متوقف', href: projectHref(p), c: '#fbbf24' })),
      ...referred.slice(0, 1).map((t) => ({ title: t.title, meta: 'در صف سارا', href: '#/sara', c: '#a78bfa' })),
      ...noNext.slice(0, 1).map((t) => ({ title: t.title, meta: 'بدون گام بعدی', href: '#/tasks?focus=' + t.id, c: '#22d3ee' }))
    ];
    const feed = visibleProjects().slice().sort(byUpdated).slice(0, 5);
    return `<section class="section lower" aria-label="مرکز اقدام">
      <div class="panel">
        <div class="panel__head"><h3><i></i>مرکز اقدام</h3><a href="#/tasks">همه ←</a></div>
        <div class="action-list">${items.length ? items.map((x) => `<a class="action-item" href="${x.href}"><i style="--c:${x.c}"></i><b>${esc(x.title)}</b><small>${esc(x.meta)}</small></a>`).join('') : '<div class="quick__empty">هیچ مورد بازی نیست.</div>'}</div>
      </div>
      <div class="panel">
        <div class="panel__head"><h3><i style="background:var(--gold)"></i>آخرین تصمیم‌ها و به‌روزرسانی‌ها</h3></div>
        <div class="feed">${feed.map((p) => `<a class="feed-item" href="${projectHref(p)}"><i style="--c:${specOf(p.specialtyId).accent}"></i><span>${esc(p.title)} <small>${esc(specOf(p.specialtyId).name)} · ${relTime(p.updatedAt)} · ${esc(p.source || 'بدون منبع')}</small></span></a>`).join('')}</div>
      </div>
      <div class="panel">
        <div class="panel__head"><h3><i style="background:var(--cyan)"></i>فضاهای کاری</h3></div>
        <div class="workspaces">${WORKSPACES.map((w) => `<a class="ws" href="${w.url}" target="_blank" rel="noopener" title="نیازمند دسترسی مالک"><span style="--c:${w.color}">${w.mark}</span><span><b>${esc(w.name)}</b><small>${esc(w.sub)} · مالک</small></span></a>`).join('')}</div>
      </div>
    </section>`;
  }
  function refreshLower() { const el = $('.lower'); if (el) { el.outerHTML = lowerHTML(); } }

  /* ------------------------------ module entry nav --------------------------- */
  const MODULE_NAV = [
    ['sara','میز سارا','chats'],['registry','اطلس پروژه‌ها','folders'],['tasks','تسک‌ها','check-square'],
    ['music','موسیقی و صدا','music-notes'],['film','استودیوی فیلم','film-strip'],['prompt-hub','پرامپت‌ها','sparkle'],
    ['tools','ابزارها','faders'],['command','میلاد کامند','terminal-window'],['connections','اتصالات','broadcast'],
    ['analysis','تحلیل نرم‌افزار','code'],['news','مرکز خبر','newspaper'],['toop','توپ','target'],['acceptance','پذیرش مالک','check-circle'],['missions','مأموریت‌ها','lightning']
  ].map(([id,name,icon])=>({id,name,icon,en:id.toUpperCase(),href:'#/'+id,ready:true}));
  function moduleNavHTML(){
    return `<section class="modnav" aria-label="فضاهای کاری"><div class="modnav__grid">${["sara","registry","music","command","film","prompt-hub","tools"].map(id=>MODULE_NAV.find(m=>m.id===id)).map(m=>`<a class="modtile" href="${m.href}"><i class="ph ph-${m.icon}" aria-hidden="true"></i><b>${m.name}</b><span class="en">${m.en}</span></a>`).join('')}</div></section>`;
  }

  /* -------------------------- landing + dashboard -------------------------- */
  function studioHeadset(){
    return `<svg class="studio-headphones" viewBox="0 0 140 145" aria-hidden="true">
      <defs>
        <linearGradient id="goldRim" x2=".85" y2=".55"><stop stop-color="#8a5934"/><stop offset=".17" stop-color="#fff3c1"/><stop offset=".4" stop-color="#bc7833"/><stop offset=".62" stop-color="#ffeaa0"/><stop offset=".76" stop-color="#96612e"/><stop offset="1" stop-color="#ffdb7d"/></linearGradient>
        <radialGradient id="earPad" cx=".4" cy=".34" r=".65"><stop stop-color="#364550"/><stop offset=".52" stop-color="#101c25"/><stop offset=".88" stop-color="#02050a"/><stop offset="1" stop-color="#56616b"/></radialGradient>
        <linearGradient id="headband"><stop stop-color="#0c1218"/><stop offset=".35" stop-color="#485562"/><stop offset=".73" stop-color="#06121c"/><stop offset="1" stop-color="#475260"/></linearGradient>
      </defs>
      <g transform="rotate(18 70 66)">
        <path d="M18 94 C-3 -14 133 -23 122 91" fill="none" stroke="url(#goldRim)" stroke-width="16"/>
        <path d="M18 94 C-3 -14 133 -23 122 91" fill="none" stroke="url(#headband)" stroke-width="12"/>
        <path d="M21 68 C24 7 106 0 118 56" fill="none" stroke="#080f15" stroke-width="5"/>
        <g transform="rotate(-17 29 102)">
          <rect x="11" y="66" width="14" height="42" rx="7" fill="url(#goldRim)"/>
          <ellipse cx="30" cy="100" rx="21" ry="32" fill="#0a1921" stroke="url(#goldRim)" stroke-width="3"/>
          <ellipse cx="40" cy="100" rx="17" ry="31" fill="url(#earPad)"/>
          <ellipse cx="44" cy="100" rx="8" ry="22" fill="#030609"/>
        </g>
        <g transform="rotate(15 108 96)">
          <ellipse cx="97" cy="101" rx="24" ry="35" fill="url(#earPad)"/>
          <rect x="113" y="56" width="12" height="43" rx="6" fill="url(#goldRim)"/>
          <ellipse cx="112" cy="98" rx="21" ry="34" fill="url(#headband)" stroke="url(#goldRim)" stroke-width="4"/>
          <ellipse cx="118" cy="97" rx="15" ry="28" fill="url(#earPad)" stroke="#ffc56a"/>
          <path d="M111 80 Q102 99 110 112" fill="none" stroke="#fff2ac" stroke-opacity=".65"/>
        </g>
      </g></svg>`;
  }
  function lightThreads(phase=0){
    const lines=Array.from({length:18},(_,i)=>{
      const y=i*1.25+phase;
      return `<path d="M-5 ${49-y} Q38 ${12+y} 77 37 T150 ${36-y} T245 ${26+y}"/>`;
    });
    return `<svg class="threads" aria-hidden="true" viewBox="0 0 230 60" preserveAspectRatio="none">${lines.join('')}</svg>`;
  }
  // The same distant terrain is seen through the mist and below the console.
  // Cache a single deterministic off-screen landscape across route changes.
  let mountainCache;
  function paintLandscape(){
    const canvases=$$('.horizon');
    if(!canvases.length)return;
    const w=1920,h=244;
    if(!mountainCache){
      const texture=document.createElement('canvas');
      texture.width=w;texture.height=h;
      const ctx=texture.getContext('2d');
      if(!ctx)return;
      const dawn=ctx.createRadialGradient(w/2,112,3,w/2,112,770);
      ['#fff0c8','#f7a85d','#4b9dbe','#047089','#022439','#02121d'].forEach((c,i)=>dawn.addColorStop([0,.065,.22,.46,.74,1][i],c));
      ctx.fillStyle=dawn;ctx.fillRect(0,0,w,h);
      let seed=3813;
      const rand=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296);
      const heights=new Float32Array(2049);
      function ridge(a,b,amp){
        if(b-a<2)return;
        const m=(a+b)>>1;
        heights[m]=(heights[a]+heights[b])*.5+(rand()-.5)*amp;
        ridge(a,m,amp*.685);ridge(m,b,amp*.685);
      }
      for(let j=0;j<9;j++){
        ridge(0,2048,112+j*10);
        const line=new Float32Array(w);
        for(let x=0;x<w;x++){
          const side=Math.abs(2*x/w-1);
          line[x]=108+15*j-145*side**1.65+heights[x]-heights[960]+10*Math.sin(x*.019+j*12)+5*Math.cos(x*.033+j*1.5);
        }
        const fog=(9-j)/9;
        for(let x=0;x<w;x++){
          const y=line[x],lit=Math.max(0,Math.sign(960-x)*(line[Math.min(w-1,x+6)]-line[Math.max(0,x-6)]));
          const rim=Math.min(14,lit*(.31+rand()*.45))+rand()*1.7;
          const g=ctx.createLinearGradient(x,y,x,y+34+j*3);
          g.addColorStop(0,`rgb(${6+fog*42+rim*3} ${27+fog*102+rim*4} ${38+fog*113+rim*4})`);
          g.addColorStop(.38,`rgb(${2+fog*22} ${15+fog*73+rim} ${22+fog*94+rim})`);
          g.addColorStop(1,'#02121b');
          ctx.fillStyle=g;ctx.fillRect(x,Math.floor(y),1,h);
        }
      }
      const light=ctx.createRadialGradient(960,110,1,960,110,320);
      light.addColorStop(0,'#fff6dd');light.addColorStop(.21,'#ffd7a290');light.addColorStop(1,'#4697ac00');
      ctx.fillStyle=light;ctx.fillRect(0,0,w,h);
      mountainCache=texture;
    }
    for(const canvas of canvases){
      canvas.width=w;canvas.height=h;
      canvas.getContext('2d')?.drawImage(mountainCache,0,0);
    }
  }
  function horizon(){return '<canvas class="horizon" aria-hidden="true"></canvas>'}
  function tileArt(i){
    const traces=[
      Array.from({length:64},(_,k)=>{
        const x=2*k,y=2+(1+Math.sin(k*2.7))*Math.exp(-((k-18)**2)/150)*15;
        return `M${x} ${32-y}v${y*2}`;
      }).join(''),
      '', 'M0 56L9 16Q10 10 16 12L84 34Q88 36 85 43L80 60M16 23l10 10-13 3M30 37l16 5',
      'M0 52L10 15Q11 10 16 12L35 18L41 27L75 38Q80 39 78 46L74 60M18 13L20 8Q21 4 25 6L46 13L52 22L85 33Q90 34 88 41L83 60',
      ''
    ];
    return traces[i]?`<svg class="threads etching" viewBox="0 0 230 60" aria-hidden="true" preserveAspectRatio="none"><path d="${traces[i]}"/></svg>`:lightThreads(i*3);
  }
  function activityGraph(tasks,interactive=false){
    const now=Date.now(),bins=Array(30).fill(0);
    for(const t of tasks){
      const age=Math.floor((now-Date.parse(t.createdAt))/86400000);
      if(age>=0&&age<30)bins[29-age]++;
    }
    for(let i=1;i<bins.length;i++)bins[i]+=bins[i-1];
    const total=bins[29],max=Math.max(1,total);
    const pts=bins.map((value,i)=>`${(290*i/29)},${68-value/max*60}`).join(' ');
    const graph=`<a href="#/tasks" class="activity-chart"><span>روند تجمعی تسک‌ها · ۳۰ روز</span><b>${fa(total)}</b>
      <svg aria-hidden="true" viewBox="-3 0 296 74" preserveAspectRatio="none">
        <defs><linearGradient id="sparkArea" x2="0" y2="1"><stop stop-color="#18fdb3" stop-opacity=".55"/><stop offset="1" stop-color="#07fdb6" stop-opacity="0"/></linearGradient></defs>
        <path d="M0 68 H290 M0 38 H290 M0 8 H290" stroke="#9ac9de30" stroke-dasharray="2 5"/>
        <polygon points="0,70 ${pts} 290,70" fill="url(#sparkArea)"/>
        <polyline fill="none" stroke="#53ffc2" stroke-width="2" points="${pts}"/>
        <circle cx="290" cy="${68-bins[29]/max*60}" r="3" fill="#ffdc82"/>
      </svg></a>`;
    return interactive?graph+`<label class="trend-slider"><output>امروز · ${fa(total)} تسک تا این روز</output><input type="range" dir="ltr" min="0" max="29" value="29" aria-label="روز نمودار تجمعی" data-trend="${bins.join(',')}"></label>`:graph;
  }
  document.addEventListener('input',({target})=>{
    if(!target.matches('.trend-slider input'))return;
    const i=+target.value, bins=target.dataset.trend.split(',').map(Number);
    const dot=target.closest('article').querySelector('circle');
    dot.setAttribute('cx',10*i);
    dot.setAttribute('cy',68-bins[i]/Math.max(1,bins[29])*60);
    const text=`${i===29?'امروز':fa(29-i)+' روز پیش'} · ${fa(bins[i])} تجمعی · ${fa(bins[i]-(bins[i-1]||0))} جدید`;
    target.previousElementSibling.textContent=text;
    target.setAttribute('aria-valuetext',text);
  });
  function summaryDials(){
    const projects=visibleProjects(),tasks=visibleTasks(),done=tasks.filter(x=>x.status==='done').length;
    const values=[['registry','پروژه‌ها',projects.length],['tasks','کل تسک‌ها',tasks.length],['tasks','تکمیل تسک‌ها',tasks.length?Math.round(done*100/tasks.length):null]];
    return `<div class="summary-dials">${values.map(([route,label,value],i)=>`<a href="#/${route}"><b>${value==null?'—':fa(value)+(i===2?'٪':'')}</b><span>${label}</span></a>`).join('')}</div>`;
  }
  function homeHTML() {
    return `<div class="landing-page">
      <nav class="home-quick-nav" aria-label="دسترسی سریع">${window.__PORTAL_PUBLIC_DEMO__?"":'<a href="council.html" style="color:#95ffe8;background:#14364c;border:1px solid #48897e;border-radius:12px;padding:6px 12px">◈ اتاق مشورت</a> <a href="miladpass.html" style="background:linear-gradient(#ffe8a6,#d59931);color:#211402;font-weight:900;box-shadow:0 2px 14px #ecb34e40">⚿ MiladPass</a> <button type="button" class="pt-trigger" aria-haspopup="dialog" data-open-tools>ابزارها</button>'}<a href="#/dashboard">داشبورد</a><a href="#/sara">سارا</a><a href="#/news"><i class="ph ph-newspaper"></i> خبرها</a><a href="#/music">موسیقی</a><a href="#/film"><i class="ph ph-film-strip"></i> فیلم</a></nav>
      <section class="constellation" aria-label="تیم میلاد">
        <div class="ridge-mist">${horizon()}</div><div class="luna"></div><i class="meteor" aria-hidden="true"></i>
        <div class="team-brand"><img src="${window.__PORTAL_PUBLIC_DEMO__?'assets/public-demo/portal-mark.svg':'assets/brand/logo-256.png'}" alt="">${window.__PORTAL_PUBLIC_DEMO__?'PORTAL V7':'MILAD AI TEAM'}</div>
        <div class="portraits">${[7,1,3,8,9].map(n=>`<a href="#/${n===3?'sara':'specialty/'+SPECIALTIES.find(x=>x.girl===String(n).padStart(2,'0'))?.id}" aria-label="${n===3?'سارا':esc(SPECIALTIES.find(x=>x.girl===String(n).padStart(2,'0'))?.name)}">${window.__PORTAL_PUBLIC_DEMO__?'<i class="ph ph-sparkle"></i>':`<img alt="" src="assets/${n===3?'media/sara':'girls/0'+n}.webp">`}</a>`).join('')}</div>
      <header class="landing-title" aria-labelledby="landingTitle"><div class="landing-title__brand"><img src="${window.__PORTAL_PUBLIC_DEMO__ ? 'assets/public-demo/portal-mark.svg' : 'assets/brand/logo-256.png'}" alt="" width="64" height="64"><div><span class="landing-kicker">${window.__PORTAL_PUBLIC_DEMO__ ? 'PORTAL V7 · PUBLIC DEMO' : 'MILAD AI TEAM'}</span><h2 id="landingTitle">تیم <em>هوش مصنوعی</em> میلاد</h2><p>${window.__PORTAL_PUBLIC_DEMO__ ? 'دموی خواندنی با داده‌های ساختگی' : 'مرکز فرماندهی برای ساخت، تحلیل و مدیریت پروژه‌ها'}</p></div></div><div class="landing-actions"><a class="btn btn--solid landing-primary" href="#/dashboard">ورود به داشبورد <i class="ph ph-squares-four"></i></a>${window.__PORTAL_PUBLIC_DEMO__?'':`<a class="panel-launch" href="http://localhost:3971/" target="_blank" rel="noopener noreferrer"><span class="ph ph-sparkle" aria-hidden="true"></span><span class="studio-launch-text"><b>پنل مستقل</b><small lang="en" dir="ltr">Google AI Studio</small></span><i class="ph ph-arrow-up-left" aria-hidden="true"></i></a>`}<a class="team-jump" href="#stageWrap">آشنایی با تیم <i class="ph ph-caret-down"></i></a></div></header>
      </section>

      <section class="landing-strip" aria-label="ورود مستقیم به ابزارها">
        <a href="#/sara"><span class="landing-tile__icon" aria-hidden="true">S</span><b>میز سارا</b><small>درخواست‌ها و پیگیری</small></a>
        <a href="#/music"><span class="landing-tile__icon" aria-hidden="true">♫</span><b>استودیوی موسیقی</b><small>کتابخانه و پروژه‌ها</small></a>
        <a href="#/command"><span class="landing-tile__icon" aria-hidden="true">⌘</span><b>میلاد کامند</b><small>پل به میزکار موجود</small></a>
        <a href="#/registry"><span class="landing-tile__icon" aria-hidden="true">▱</span><b>اطلس پروژه‌ها</b><small>رکورد مادر و پیگیری</small></a>
        <a href="#/prompt-hub"><span class="landing-tile__icon" aria-hidden="true">◇</span><b>Prompt Hub</b><small>کتابخانهٔ پرامپت‌ها</small></a>
      </section>
      <section class="team-overview"><a href="#/dashboard" class="dash-gold"><i class="ph ph-squares-four"></i> ورود به داشبورد</a><div><b>دسترسی یکپارچه به ابزارها</b><small>پروژه‌ها، تسک‌ها و فعالیت‌های اخیر</small></div>${summaryDials()}${activityGraph(visibleTasks())}</section>
      <div class="skyline">${horizon()}</div>
      <section class="hero" aria-label="صحنهٔ فرماندهی تیم"><div class="stage-wrap" id="stageWrap"><div class="stage" id="stage">${stageHTML()}</div></div></section>
      <section class="home-status" aria-label="وضعیت این محیط"><span><i></i>${window.__PORTAL_PUBLIC_DEMO__ ? 'دموی عمومی · فقط دادهٔ ساختگی' : 'فضای خصوصی · دادهٔ این مرورگر'}</span><span><i></i><a href="#/connections">وضعیت اتصال‌ها</a></span><span><i></i>۹ دستهٔ پروژه</span></section>
    </div>`;
  }
  function productionLinksHTML(){
    return `<nav class="out-links out-portal-links" aria-label="خروجی‌های تولید">
      <a class="btn btn--small btn--ghost" href="#/gallery"><i class="ph ph-images" aria-hidden="true"></i> گالری خروجی‌ها</a>
      <a class="btn btn--small btn--ghost" href="#/production-analytics"><i class="ph ph-chart-bar" aria-hidden="true"></i> تحلیل تولید</a>
      <a class="btn btn--small btn--ghost" href="#/google-studios"><i class="ph ph-sparkle" aria-hidden="true"></i> مرکز پنل‌های گوگل</a>
      <a class="btn btn--small btn--ghost" href="#/atelier"><i class="ph ph-headphones" aria-hidden="true"></i> Gemini Studio v2</a>
    </nav>`;
  }
  function productionHTML(){
    const modules=[
      ['video','ویدئو','تولید و تدوین','M7 10Q7 6 11 6H49Q53 6 53 10V30Q53 34 49 34H11Q7 34 7 30ZM26 13L37 20L26 27Z'],
      ['storyboard','استوری‌بورد','طراحی صحنه',[2,22,42].map(x=>`M${x} 7h16v26h-16Z`).join('')],
      ['timeline','تایم‌لاین','چیدمان و ریتم','M5 10H36M42 10H56M5 20H18M24 20H52M5 30H43M49 30H56M21 7V33'],
      ['subtitles','زیرنویس','متن و زمان‌بندی','M7 10Q7 6 11 6H49Q53 6 53 10V30Q53 34 49 34H11Q7 34 7 30ZM28 16A5 5 0 1 0 28 24M40 16A5 5 0 1 0 40 24'],
      ['fa_dubbing','دوبلهٔ فارسی','صدا و گفتار'],
      ['suno_music','موسیقی سونو','آهنگ و تنظیم'],
      ['handoff','کامند','تحویل پروژه','M6 6H54V34H6ZM15 14L21 20L15 26M26 26H38']
    ];
    const tile=([key,title,caption,art],i,lane)=>{
      const path=art||Array.from({length:18},(_,k)=>{
        const h=2+Math.sin(k/17*Math.PI)*Math.abs(Math.cos(k*.87+i))*15;
        return `M${4+3*k} ${20-h}v${h*2}`;
      }).join('');
      return `<a href="#/${i===5?'music':i===6?'command':'film'}?lane=${lane}&module=${key}">
        <svg viewBox="0 0 60 40" aria-hidden="true"><path d="${path}"/></svg>
        <b>${title}</b><span>${caption}</span></a>`;
    };
    return `<section class="production" id="production">${['gpt','gemini'].map(l=>`<h3>${l==='gemini'?'پنل‌های جمینای':'پنل‌های GPT'}</h3><div>${modules.map((m,i)=>tile(m,i,l)).join('')}</div>`).join('')}<small>ویرایش محلی · اتصال به خروجی Google AI Studio در انتظار بررسی</small></section>`;
  }
  function executiveHTML(projects){
    const cards=SPECIALTIES.filter(sp=>sp.stage);
    return `<section class="affairs" aria-labelledby="affairsTitle">
      <h2 id="affairsTitle">امور اجرایی</h2><div class="affairs-grid">
      ${cards.map(sp=>{
        const group=projects.filter(p=>p.specialtyId===sp.id).sort(byUpdated);
        const title=esc(sp.name);
        return `<article style="--accent:${sp.accent}">
          <a class="affairs-link" href="#/specialty/${sp.id}"><b>${title}</b><small>${fa(group.length)} پروژه</small></a>
          ${[0,1,2].map(n=>{
            const p=group[n];
            if(!p)return '<div aria-hidden="true" class="affairs-blank"></div>';
            return `<button type="button" class="affairs-row" data-folder="${esc(p.id)}" aria-label="${esc(p.title)}"><span dir="auto">${esc(p.title)}</span>${rail(p.manualProgress??p.progress)}</button>`;
          }).join('')}
        </article>`;
      }).join('')}</div></section>`;
  }
  function dashboardStats(projects){
    const tasks=visibleTasks(),done=tasks.filter(t=>t.status==='done').length;
    const rows=(list,type)=>list.slice(0,3).map(p=>`<a href="${type==='task'?'#/tasks?focus='+encodeURIComponent(p.id):projectHref(p)}"><span>${esc(p.title)}</span>${type==='task'?esc(TASK_STATUS[p.status]?.name||p.status):rail(p.manualProgress??p.progress)}</a>`).join('')||'<small>هنوز موردی ثبت نشده</small>';
    return `<section class="dash-summary">
    <article class="completion-card"><a href="#/tasks">وضعیت تسک‌ها</a><div class="meter-ring" style="--pct:${tasks.length?done*100/tasks.length:0}%">${fa(done)} از ${fa(tasks.length)}</div><small>تکمیل شده</small></article>
    <article class="trend-card">${activityGraph(tasks,true)}</article>
    </section><section class="dash-summary newest">
    <article><a href="#/registry">پروژه‌های اخیر</a>${rows(projects)}</article>
    <article><a href="#/tasks">آخرین تسک‌ها</a>${rows(tasks.slice().sort((a,b)=>Date.parse(b.createdAt)-Date.parse(a.createdAt)),'task')}</article>
    <article id="recentAudio"><a href="#/music">آخرین آثار موسیقی</a>${rows(projects.filter(p=>p.kind==='music'))}</article>
    </section>`;
  }
  function dashboardHTML() {
    const projects=visibleProjects().slice().sort(byUpdated);
    return `<div class="dashboard-page"><div class="dashboard-caption"><a href="#/">${ICON.home} خانه</a>${noticeHTML()}</div>
    <section class="dashboard-entry">
      <div class="dashboard-entry__copy"><strong lang="en" dir="ltr">MILAD AI TEAM</strong><h2>داشبورد مدیریت پروژه‌ها</h2>
      <div class="dashboard-entry__links">${window.__PORTAL_PUBLIC_DEMO__?'':'<a class="btn btn--small btn--ghost" href="council.html">اتاق مشورت</a>'}<a class="btn btn--small btn--solid" href="#/registry">اطلس پروژه‌ها</a><a class="btn btn--small btn--ghost" href="#/stickers">دیوار یادداشت</a></div></div>
      <div class="dashboard-entry__activity">${summaryDials()}</div>
    </section>${moduleNavHTML()}
    <div class="desk-grid">${dashboardToolsHTML()}${quickHTML()}
    ${dashboardStats(projects)}</div>
    ${window.__PORTAL_PUBLIC_DEMO__?'':productionLinksHTML()}
    <details class="production-wrap"><summary>پنل‌های تولید · GPT و جمینای</summary>${productionHTML()}</details>
    ${chartsHTML()}${executiveHTML(projects)}${projectsSectionHTML()}${lowerHTML()}</div>`;
  }
  function noticeHTML() {
    const n = S.projects.filter((p) => p.sample).length + S.tasks.filter((t) => t.sample).length;
    if (!n) return '<div class="notice"><b>همهٔ رکوردها ثبت‌شده‌اند</b> · دادهٔ نمایشی فعالی وجود ندارد.</div>';
    if (!S.settings.showSample) return `<div class="notice"><b>دادهٔ نمایشی پنهان است.</b> ${fa(n)} رکورد نمایشی از نمودارها و فهرست‌ها کنار گذاشته شد. <button type="button" data-sample="show">نمایش دوباره</button></div>`;
    return `<div class="notice"><b>پیش‌نمایش:</b> ${fa(n)} رکورد با برچسب «نمایشی» فقط برای نشان دادن رفتار نمودارهاست؛ رکوردهای واقعی بدون درصد تأییدشده، «نامشخص» می‌مانند. <button type="button" data-sample="hide">پنهان کردن نمایشی‌ها</button> <button type="button" data-sample="import">راهنمای واردات</button></div>`;
  }
  function renderHome() {
    const app = $('#app');
    app.innerHTML = homeHTML();
    document.body.className = 'route-home' + (S.settings.night ? ' night' : '') + (!S.settings.motion ? ' reduced' : '');
    fitStage(); drawCables(); bindVideos();
  }
  function renderDashboard() {
    const app = $('#app');
    app.innerHTML = dashboardHTML();
    document.body.className = 'route-dashboard' + (S.settings.night ? ' night' : '') + (!S.settings.motion ? ' reduced' : '');
    $('.desk-grid').after($('.dash-summary.newest'));
    folders?.dashboard();
    const form=$('#quickForm');
    const more=document.createElement('details');
    more.className='capture-more';more.innerHTML='<summary>تخصص، موعد و پیوست</summary>';
    for(const id of ['qSpec','qDueDate','qAttachments'])more.append($('#'+id).closest('.field'));
    const saveBtn=$('[type=submit]',form);
    saveBtn.before(more);
    const choices=document.createElement('details');
    choices.className='choose-owner';
    choices.innerHTML='<summary></summary>';
    const group=$('#qAssignees');
    choices.append(group);saveBtn.before(choices);
    const label=()=>$('summary',choices).textContent='مسئول · '+(aiOf(quick.ai)?.name||'بدون مسئول');
    label();
    group.addEventListener('click',e=>{if(e.target.closest('[data-ai]'))queueMicrotask(()=>{label();choices.open=false;$('summary',choices).focus()})});
    bindDashboardTools(); bindQuickForm(); bindNotes(); bindCharts(); bindRange(); syncServerTasks();
    $$('[data-sample]').forEach((b) => b.addEventListener('click', () => {
      const a = b.dataset.sample;
      if (a === 'hide') { S.settings.showSample = false; save(); renderDashboard(); toast('دادهٔ نمایشی پنهان شد.', 'ok'); }
      if (a === 'show') { S.settings.showSample = true; save(); renderDashboard(); toast('دادهٔ نمایشی نمایش داده شد.', 'ok'); }
      if (a === 'import') openImportHelp();
    }));
  }
  /* -------------------------------- specialty ------------------------------- */
  function filteredProjects(specId) {
    let list = visibleProjects().filter((p) => !specId || p.specialtyId === specId);
    if (ui.q) {
      const q = ui.q.toLowerCase();
      list = list.filter((p) => (p.title + ' ' + (p.aliases || []).join(' ') + ' ' + (p.notes || '')).toLowerCase().includes(q));
    }
    if (ui.status) list = list.filter((p) => p.status === ui.status);
    if (ui.priority) list = list.filter((p) => p.priority === ui.priority);
    if (ui.ai) list = list.filter((p) => p.assigneeId === ui.ai);
    const sorters = {
      updated: byUpdated,
      progress: (a, b) => (b.progress ?? -1) - (a.progress ?? -1),
      title: (a, b) => a.title.localeCompare(b.title, 'fa')
    };
    return list.sort(sorters[ui.sort] || byUpdated);
  }

  function specialtyStats(list) {
    const known = list.filter((p) => p.progress != null);
    const avg = known.length ? Math.round(known.reduce((s, p) => s + p.progress, 0) / known.length) : null;
    return { count: list.length, known: known.length, unknown: list.length - known.length, avg };
  }

  function specialtyHTML(sp) {
    const all = visibleProjects().filter((p) => p.specialtyId === sp.id);
    const st = specialtyStats(all);
    return `<div class="page">
      <div class="pagebar">
        <div class="crumbs"><a href="#/">صفحه اصلی</a><span>/</span><span>${esc(sp.name)}</span></div>
        <div class="pagebar__actions"><a class="btn btn--small btn--ghost" href="#/">${ICON.home} صفحه اصلی</a><a class="btn btn--small btn--ghost" href="#/projects">همهٔ پروژه‌ها</a></div>
      </div>
      <section class="spec-hero" style="--accent:${sp.accent}">
        <div class="spec-hero__img">${window.__PORTAL_PUBLIC_DEMO__ ? `<div class="spec-hero__demo-avatar" role="img" aria-label="نشان ساختگی ${esc(sp.name)}"><b>${esc(sp.code)}</b><span>نمایشی</span></div>` : `<img src="assets/girls/${sp.girl}.webp" alt="${esc(sp.name)}">`}</div>
        <div>
          <h1>${esc(sp.name)}</h1>
          <div class="en">${esc(sp.en)} · ${esc(sp.code)}</div>
          <p>${esc(sp.blurb)}</p>
          <div class="spec-stats">
            <div class="stat"><b>${fa(st.count)}</b><small>پروژهٔ ثبت‌شده</small></div>
            <div class="stat"><b>${fa(st.known)}</b><small>با درصد معلوم</small></div>
            <div class="stat"><b>${fa(st.unknown)}</b><small>نامشخص</small></div>
            <div class="stat"><b>${st.avg == null ? '—' : fa(st.avg) + '٪'}</b><small>میانگین معلوم</small></div>
          </div>
        </div>
        <div class="spec-hero__side">
          <span class="chip">${sp.stage ? 'روی صحنهٔ اصلی' : 'از فهرست تخصص‌ها'}</span>
          <a class="btn btn--small btn--violet" href="#/sara">میز سارا</a>
          <a class="btn btn--small btn--ghost" href="#/specialty/ops">مدیریت پروژه</a>
        </div>
      </section>
      ${toolbarHTML()}
      <button id="layoutSwitch" class="btn btn--ghost btn--small" type="button">نمای پوشه‌ها</button><div class="ptable" id="ptable"></div>
      <div class="pager" id="pager"></div>
    </div>`;
  }

  function toolbarHTML() {
    return `<div class="toolbar" id="toolbar">
      <div class="field field--search"><label for="fq">جست‌وجو</label><input class="input" id="fq" placeholder="عنوان، نام جایگزین یا توضیح…" value="${esc(ui.q)}"></div>
      <div class="field"><label for="fst">وضعیت</label><select class="select" id="fst"><option value="">همه</option>${Object.entries(PROJECT_STATUS).map(([k, v]) => `<option value="${k}" ${ui.status === k ? 'selected' : ''}>${esc(v.name)}</option>`).join('')}</select></div>
      <div class="field"><label for="fpr">اولویت</label><select class="select" id="fpr"><option value="">همه</option>${Object.entries(PRIORITY).map(([k, v]) => `<option value="${k}" ${ui.priority === k ? 'selected' : ''}>${esc(v.name)}</option>`).join('')}</select></div>
      <div class="field"><label for="fai">پلتفرم</label><select class="select" id="fai"><option value="">همه</option>${ASSIGNEES.map((a) => `<option value="${a.id}" ${ui.ai === a.id ? 'selected' : ''}>${esc(a.name)}</option>`).join('')}</select></div>
      <div class="field"><label for="fso">مرتب‌سازی</label><select class="select" id="fso"><option value="updated" ${ui.sort === 'updated' ? 'selected' : ''}>آخرین به‌روزرسانی</option><option value="progress" ${ui.sort === 'progress' ? 'selected' : ''}>بیشترین پیشرفت</option><option value="title" ${ui.sort === 'title' ? 'selected' : ''}>عنوان</option></select></div>
      <div class="toolbar__count" id="fcount"></div>
    </div>`;
  }

  function pageForStableId(list,id,per=12){const i=list.findIndex(p=>p.id===id||p.slug===id);return i<0?0:Math.floor(i/per)+1;}
  function paintTable() {
    const specId = ui.spec || '';
    let list=filteredProjects(specId);const per=12;if(ui.open){let page=pageForStableId(list,ui.open,per);if(!page){ui.q='';ui.status='';ui.priority='';ui.ai='';list=filteredProjects(specId);page=pageForStableId(list,ui.open,per);}if(page)ui.page=page;}const pages=Math.max(1,Math.ceil(list.length/per));ui.page=clamp(ui.page,1,pages);
    const slice = list.slice((ui.page - 1) * per, ui.page * per);
    const box = $('#ptable');
    if (!box) return;
    const layout=$('#layoutSwitch');
    if(layout){
      layout.onclick=()=>{ui.folderGrid=!ui.folderGrid;paintTable()};
      if(ui.open)ui.folderGrid=false;
      else if(ui.folderGrid==null)ui.folderGrid=true;
      layout.setAttribute('aria-pressed',String(!!ui.folderGrid));
      layout.textContent=ui.folderGrid?'نمای فهرست':'نمای پوشه‌ها';
    }
    box.classList.toggle('folder-grid',!!ui.folderGrid&&slice.length>0);
    box.innerHTML = slice.length ? slice.map((p) => `<article class="pcard" data-id="${p.id}">
      <div class="pcard__row" role="button" tabindex="0" aria-expanded="false">
        <div class="pcard__title"><b>${esc(p.title)}</b>${p.sample ? '<span class="chip chip--sample">نمایشی</span>' : ''}</div>
        ${rail(p.progress)}
        <span class="pcard__pct ${p.progress == null ? 'is-unknown' : ''}" style="color:${pctColor(p.progress)}">${faPct(p.progress)}</span>
        <span>${aiChip(p.assigneeId)}</span>
        ${linkIcon(p)}
        <span class="pcard__chev">${ICON.chev}</span>
      </div>
      <div class="pcard__panel"></div>
    </article>`).join('') : '<div class="empty"><b>بدون نتیجه</b>با این فیلترها پروژه‌ای پیدا نشد. فیلترها را پاک کن یا دادهٔ جدید وارد کن.</div>';
    $('#fcount') && ($('#fcount').textContent = `${fa(list.length)} رکورد · صفحهٔ ${fa(ui.page)} از ${fa(pages)}`);
    const pager = $('#pager');
    if (pager) {
      pager.innerHTML = pages > 1 ? Array.from({ length: pages }, (_, i) => `<button type="button" data-page="${i + 1}" ${ui.page === i + 1 ? 'aria-current="page"' : ''}>${fa(i + 1)}</button>`).join('') : '';
      $$('[data-page]', pager).forEach((b) => b.addEventListener('click', () => { ui.page = Number(b.dataset.page); paintTable(); }));
    }
    $$('.pcard__row', box).forEach((row) => {
      const card = row.closest('.pcard');
      const toggle = () => toggleCard(card);
      row.addEventListener('click', toggle);
      row.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggle(); } });
    });
    if(ui.folderGrid&&slice.length){
      box.replaceChildren(...slice.map(p=>{
        const el=document.createElement('article');
        el.className='panel registry-card';folders.mount(el,p);return el;
      }));
    }
    const openId=ui.open||ui.openCardId;if(openId){const card=box.querySelector(`.pcard[data-id="${CSS.escape(openId)}"]`);if(card)openCard(card);ui.open=null;}
  }

  function toggleCard(card) {
    if (card.classList.contains('is-open')) { card.classList.remove('is-open'); card.querySelector('.pcard__row').setAttribute('aria-expanded', 'false'); if(ui.openCardId===card.dataset.id)ui.openCardId=null; return; }
    openCard(card);
  }
  function openCard(card) {
    ui.openCardId=card.dataset.id;card.classList.add('is-open');
    card.querySelector('.pcard__row').setAttribute('aria-expanded', 'true');
    const panel = card.querySelector('.pcard__panel');
    if (!panel.dataset.built) { panel.innerHTML = cardPanelHTML(projectById(card.dataset.id)); panel.dataset.built = '1'; bindCardPanel(card); loadShot(card.dataset.id); }
  }
  function cardPanelHTML(p) {
    if (!p) return '<div class="empty">پروژه پیدا نشد.</div>';
    return `<button class="btn btn--solid" data-folder="${esc(p.id)}">تاریخچه و تسک‌های پوشه</button><div class="pcard__grid">
      <div class="shot" data-shot="${p.id}">
        ${p.screenshot ? `<img alt="تصویر وضعیت ${esc(p.title)}" data-shotimg="${p.id}">` : `<div class="shot__empty"><b>تصویر وضعیت</b>برای بارگذاری کلیک کن یا فایل را رها کن.<br><small>PNG/JPEG/WebP · حداکثر ۲ مگابایت</small></div>`}
        <input type="file" accept="image/png,image/jpeg,image/webp" data-shotup="${p.id}" aria-label="بارگذاری تصویر ${esc(p.title)}">
        ${p.screenshot ? `<button class="btn btn--small btn--ghost shot__del" type="button" data-shotdel="${p.id}">حذف</button>` : ''}
      </div>
      <div class="statusbox">
        <label for="st-${p.id}">آخرین وضعیت</label>
        <textarea class="textarea" id="st-${p.id}" data-status="${p.id}" placeholder="وضعیت فعلی، ریسک یا تصمیم تازه…">${esc(p.notes || '')}</textarea>
        <label for="nx-${p.id}">گام بعدی</label>
        <input class="input" id="nx-${p.id}" data-next="${p.id}" value="${esc(p.nextAction || '')}" placeholder="گام بعدی مشخص نشده">
        <div class="meta"><span><b>آخرین به‌روزرسانی:</b> ${relTime(p.updatedAt)}</span><span><b>شناسه:</b> ${esc(p.id)}</span><span><b>منبع:</b> ${esc(p.source || 'بدون منبع')}</span><span>${p.verified ? 'تأییدشده' : 'تأییدنشده'}</span></div>
        <div class="meta">${sampleChip(p)} <span class="chip">${esc(PROJECT_STATUS[p.status] ? PROJECT_STATUS[p.status].name : p.status)}</span> ${priorityChip(p.priority)} ${p.progress == null ? '<span class="chip chip--unknown">پیشرفت نامشخص</span>' : `<span class="chip">${fa(p.progress)}٪</span>`}</div>
      </div>
    </div>`;
  }
  function bindCardPanel(card) {
    const panel = card.querySelector('.pcard__panel');
    const p = projectById(card.dataset.id);
    if (!p) return;
    const ta = panel.querySelector('[data-status]');
    ta && ta.addEventListener('blur', () => {
      const v = ta.value.trim(); if ((p.notes || '') === v) return;
      p.notes = v; p.updatedAt = new Date().toISOString(); save(); toast('وضعیت پروژه ذخیره شد.', 'ok');
    });
    const nx = panel.querySelector('[data-next]');
    nx && nx.addEventListener('blur', () => {
      const v = nx.value.trim(); if ((p.nextAction || '') === v) return;
      p.nextAction = v; p.updatedAt = new Date().toISOString(); save(); toast('گام بعدی ذخیره شد.', 'ok');
    });
    const up = panel.querySelector('[data-shotup]');
    up && up.addEventListener('change', () => uploadShot(p, up.files[0], card));
    const del = panel.querySelector('[data-shotdel]');
    del && del.addEventListener('click', () => removeShot(p, card));
  }

  /* ------------------------------ IndexedDB shots --------------------------- */
  function idb() {
    return new Promise((resolve, reject) => {
      const req = indexedDB.open('msp_v6_media', 1);
      req.onupgradeneeded = () => req.result.createObjectStore('shots');
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }
  async function idbPut(key, blob) { const db = await idb(); return new Promise((res, rej) => { const tx = db.transaction('shots', 'readwrite'); tx.objectStore('shots').put(blob, key); tx.oncomplete = res; tx.onerror = () => rej(tx.error); }); }
  async function idbGet(key) { const db = await idb(); return new Promise((res, rej) => { const tx = db.transaction('shots', 'readonly'); const r = tx.objectStore('shots').get(key); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); }); }
  async function idbDel(key) { const db = await idb(); return new Promise((res, rej) => { const tx = db.transaction('shots', 'readwrite'); tx.objectStore('shots').delete(key); tx.oncomplete = res; tx.onerror = () => rej(tx.error); }); }
  async function uploadShot(p, file, card) {
    if (!file) return;
    if (!/^image\/(png|jpeg|webp)$/.test(file.type)) { toast('فقط PNG، JPEG یا WebP مجاز است.', 'warn'); return; }
    if (file.size > 2 * 1024 * 1024) { toast('حجم تصویر باید کمتر از ۲ مگابایت باشد.', 'warn'); return; }
    try {
      await idbPut(p.id, file);
      p.screenshot = { name: file.name, type: file.type, size: file.size, updatedAt: new Date().toISOString() };
      save();
      const panel = card.querySelector('.pcard__panel'); panel.dataset.built = ''; openCard(card);
      toast('تصویر وضعیت ذخیره شد.', 'ok');
    } catch (e) { toast('ذخیرهٔ تصویر ناموفق بود.', 'warn'); }
  }
  async function loadShot(id) {
    const p = projectById(id);
    const img = document.querySelector(`[data-shotimg="${CSS.escape(id)}"]`);
    if (!p || !p.screenshot || !img) return;
    try { const blob = await idbGet(id); if (blob) img.src = URL.createObjectURL(blob); } catch (e) { /* keep empty */ }
  }
  async function removeShot(p, card) {
    try { await idbDel(p.id); p.screenshot = null; save(); const panel = card.querySelector('.pcard__panel'); panel.dataset.built = ''; openCard(card); toast('تصویر حذف شد.', 'ok'); } catch (e) { toast('حذف ناموفق بود.', 'warn'); }
  }

  function renderSpecialty(sp) {
    $('#app').innerHTML = specialtyHTML(sp);
    document.body.className = 'route-specialty' + (S.settings.night ? ' night' : '') + (!S.settings.motion ? ' reduced' : '');
    bindToolbar();
    paintTable();
  }
  function bindToolbar() {
    const q = $('#fq');
    if (!q) return;
    let timer;
    q.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(() => { ui.q = q.value.trim(); ui.page = 1; paintTable(); }, 220); });
    $('#fst').addEventListener('change', (e) => { ui.status = e.target.value; ui.page = 1; paintTable(); });
    $('#fpr').addEventListener('change', (e) => { ui.priority = e.target.value; ui.page = 1; paintTable(); });
    $('#fai').addEventListener('change', (e) => { ui.ai = e.target.value; ui.page = 1; paintTable(); });
    $('#fso').addEventListener('change', (e) => { ui.sort = e.target.value; ui.page = 1; paintTable(); });
  }

  /* --------------------------------- sara ---------------------------------- */
  function saraHTML() {
    const all = visibleProjects();
    const referred = visibleTasks().filter((t) => t.status === 'referred').sort((a, b) => new Date(a.referredAt || a.updatedAt) - new Date(b.referredAt || b.updatedAt));
    const active = visibleTasks().filter((t) => ['accepted', 'assigned', 'progress'].includes(t.status));
    return `<div class="page">
      <div class="pagebar">
        <div class="crumbs"><a href="#/">صفحه اصلی</a><span>/</span><span>میز سارا</span></div><a class="btn btn--small btn--ghost" href="#/registry">پروژه‌ها در یک نگاه</a>
        <div class="pagebar__actions"><a class="btn btn--small btn--ghost" href="#/">${ICON.home} صفحه اصلی</a><a class="btn btn--small btn--ghost" href="#/tasks">همهٔ تسک‌ها</a></div>
      </div>
      <div class="sara-page">
        <aside class="sara-card">
          <div class="sara-card__img">${window.__PORTAL_PUBLIC_DEMO__ ? '<div class="sara__demo-avatar sara__demo-avatar--card" role="img" aria-label="نماد ساختگی دستیار نمایشی"></div>' : `<img src="assets/media/${S.settings.night ? 'sara-night' : 'sara'}.webp" alt="سارا">`}</div>
          <div><h2>سارا</h2><p>هستهٔ فرماندهی · مدیر هماهنگی تیم</p></div>
          <div class="spec-stats">
            <div class="stat"><b>${fa(referred.length)}</b><small>در صف بازبینی</small></div>
            <div class="stat"><b>${fa(active.length)}</b><small>در جریان</small></div>
            <div class="stat"><b>${fa(all.length)}</b><small>پروژه</small></div>
          </div>
        </aside>
        <div>
          <section class="panel" style="margin-bottom:10px">
            <div class="panel__head"><h3><i style="background:var(--violet)"></i>صف بازبینی سارا</h3><span class="chip">${fa(referred.length)} مورد</span></div>
            <div class="queue" id="saraQueue">${queueHTML(referred)}</div>
            <p style="font-size:8.5px;color:var(--muted-2);margin-top:8px">ارجاع به سارا فقط صف بازبینی داخلی را پر می‌کند؛ اجرای بیرونی نیازمند اتصال مجاز و واگذاری صریح است.</p>
          </section>
          <section class="panel">
            <div class="panel__head"><h3><i></i>همهٔ پروژه‌ها</h3><span class="chip">${fa(all.length)} رکورد</span></div>
            ${toolbarHTML()}
            <button id="layoutSwitch" class="btn btn--ghost btn--small" type="button">نمای پوشه‌ها</button><div class="ptable" id="ptable"></div>
            <div class="pager" id="pager"></div>
          </section>
        </div>
      </div>
    </div>`;
  }
  function queueHTML(list) {
    if (!list.length) return '<div class="quick__empty">صف خالی است. تسک‌های تازه از ثبت سریع را ارجاع بده.</div>';
    return list.map((t) => `<div class="qrow"><div><b>${esc(t.title)}</b><small>${aiChip(t.assigneeId)} · ${priorityChip(t.priority)} · ${relTime(t.referredAt || t.updatedAt)}</small></div>
      <div class="qrow__actions">
        <button class="btn btn--small" type="button" data-tstatus="accepted" data-id="${t.id}">پذیرش</button>
        <button class="btn btn--small" type="button" data-tstatus="assigned" data-id="${t.id}">واگذاری</button>
        <button class="btn btn--small btn--violet" type="button" data-tstatus="progress" data-id="${t.id}">شروع</button>
        <button class="btn btn--small btn--ghost" type="button" data-tstatus="done" data-id="${t.id}">پایان</button>
      </div></div>`).join('');
  }
  function bindQueue() {
    $$('[data-tstatus]').forEach((b) => b.addEventListener('click', () => setTaskStatus(b.dataset.id, b.dataset.tstatus)));
  }
  async function setTaskStatus(id, status) {
    const t = taskById(id);
    if (!t || !TASK_STATUS[status]) return;
    if(t.remote){
      try{await folders.status(t,status);render();toast('وضعیت مشترک تسک به‌روز شد.')}
      catch(e){toast(e.message,'warn')}
      return;
    }
    const at = new Date().toISOString();
    t.status = status; t.updatedAt = at;
    if (!t.referredAt) t.referredAt = at;
    if (status === 'done') t.completedAt = at;
    t.history = t.history || []; t.history.push({ at, ev: 'status', to: status });
    save();
    if (location.hash.indexOf('sara') > -1) renderSara(); else renderTasks();
    toast(`وضعیت به «${TASK_STATUS[status].name}» تغییر کرد.`, 'ok');
  }
  function renderSara() {
    $('#app').innerHTML = saraHTML();
    document.body.className = 'route-sara' + (S.settings.night ? ' night' : '') + (!S.settings.motion ? ' reduced' : '');
    bindQueue(); bindToolbar(); paintTable();
  }

  /* --------------------------------- tasks --------------------------------- */
  function tasksHTML() {
    const filterAgent=new URLSearchParams(location.hash.split('?')[1]||'').get('agent');
    const tasks = visibleTasks().filter(t=>!filterAgent||t.assigneeId===filterAgent||t.watchers?.includes(filterAgent)).sort((a,b)=> new Date(b.updatedAt)-new Date(a.updatedAt));
    const st = ui.status || 'all';
    const list = st === 'all' ? tasks : tasks.filter((t) => t.status === st);
    return `<div class="page">
      <div class="pagebar"><div class="crumbs"><a href="#/">صفحه اصلی</a><span>/</span><span>تسک‌ها</span></div><div class="pagebar__actions"><a class="btn btn--small btn--ghost" href="#/">${ICON.home} صفحه اصلی</a><a class="btn btn--small btn--violet" href="#/sara">صف سارا</a></div></div>
      <div class="spec-hero" style="--accent:#8b5cf6;grid-template-columns:1fr">
        <div><h1>تسک‌ها و ارجاع‌ها</h1><div class="en">TASKS · REFERRALS · DELIVERY</div><p>چرخهٔ کامل: پیش‌نویس ← در صف سارا ← پذیرفته/واگذارشده ← در حال اجرا ← انجام‌شده یا بایگانی. ارجاع، اجرای بیرونی نیست.</p>
        <div class="spec-stats">${Object.entries(TASK_STATUS).map(([k, v]) => `<div class="stat"><b>${fa(tasks.filter((t) => t.status === k).length)}</b><small>${esc(v.name)}</small></div>`).join('')}</div></div>
      </div>
      <div class="toolbar"><label>صف مسئول<select id="agentInbox" class="select"><option value="">همه</option>${[...ASSIGNEES,{id:'sara',name:'سارا'},{id:'codex',name:'Codex'},{id:'work',name:'Work'}].map(a=>`<option value="${a.id}" ${a.id===filterAgent?'selected':''}>${a.name}</option>`).join('')}</select></label><div class="field field--search"><label for="tf">جست‌وجو</label><input class="input" id="tf" placeholder="عنوان تسک…"></div>
        <div class="field"><label for="ts">وضعیت</label><select class="select" id="ts"><option value="all">همه</option>${Object.entries(TASK_STATUS).map(([k, v]) => `<option value="${k}" ${st === k ? 'selected' : ''}>${esc(v.name)}</option>`).join('')}</select></div>
        <div class="toolbar__count">${fa(list.length)} تسک</div></div>
      <div class="tasklist" id="tasklist">${taskRowsHTML(list)}</div>
    </div>`;
  }
  function taskRowsHTML(list) {
    if (!list.length) return '<div class="empty"><b>بدون تسک</b>با این فیلتر تسکی نیست.</div>';
    return list.map((t) => `<div class="taskrow" id="task-${t.id}"><div><b>${esc(t.title)}</b><small>${aiChip(t.assigneeId)} · ${priorityChip(t.priority)} · ${t.specialtyId ? esc(specOf(t.specialtyId).name) : 'بدون تخصص'} · ${relTime(t.updatedAt)}${t.sample ? ' · نمایشی' : ''}</small>${folders?.library?.reports(t)||""}</div>
      ${statusChip(t.status)}
      <span class="chip">${t.completedAt ? 'تحویل ' + relTime(t.completedAt) : t.referredAt ? 'ارجاع ' + relTime(t.referredAt) : 'ثبت ' + relTime(t.createdAt)}</span>
      <div class="taskrow__actions">${t.catalogId?`<a class="btn btn--small" href="#/prompt-hub?item=${encodeURIComponent(t.catalogId)}">پروندهٔ کتابخانه</a>`:''}${taskActions(t)}</div></div>`).join('');
  }
  function taskActions(t) {
    const b = (s, label, cls = '') => `<button class="btn btn--small ${cls}" type="button" data-tstatus="${s}" data-id="${t.id}">${label}</button>`;
    if (t.status === 'draft') return `<button class="btn btn--small btn--violet" type="button" data-refer="${t.id}">ارجاع به سارا</button>`;
    if (t.status === 'referred') return b('accepted', 'پذیرش', 'btn--violet') + b('assigned', 'واگذاری');
    if (t.status === 'accepted') return b('assigned', 'واگذاری', 'btn--violet') + b('progress', 'شروع');
    if (t.status === 'assigned') return b('progress', 'شروع', 'btn--violet');
    if (t.status === 'progress') return b('done', 'پایان', 'btn--violet');
    if (t.status === 'done') return b('archived', 'بایگانی');
    return '';
  }
  function renderTasks() {
    $('#app').innerHTML = tasksHTML();
    document.body.className = 'route-tasks' + (S.settings.night ? ' night' : '') + (!S.settings.motion ? ' reduced' : '');
    bindQueue(); bindQuickList();
    $('#agentInbox').onchange=e=>{location.hash='#/tasks?agent='+encodeURIComponent(e.target.value)};
    const s = $('#ts'); s && s.addEventListener('change', (e) => { ui.status = e.target.value === 'all' ? '' : e.target.value; renderTasks(); });
    const f = $('#tf'); f && f.addEventListener('input', () => {
      const q = f.value.trim().toLowerCase();
      $$('#tasklist .taskrow').forEach((r) => { r.style.display = r.textContent.toLowerCase().includes(q) ? '' : 'none'; });
    });
    const focus = new URLSearchParams((location.hash.split('?')[1] || '')).get('focus');
    if (focus) {
      const row = document.getElementById('task-' + focus);
      if (row) {
        requestAnimationFrame(() => row.scrollIntoView({ block: 'center' }));
        row.style.borderColor = 'rgba(34,211,238,.6)';
      } else if (!taskById(focus) && !window.__PORTAL_PUBLIC_DEMO__) {
        const target = location.hash;
        syncServerTasks().then(() => { if (location.hash === target && taskById(focus)) renderTasks(); });
      }
    }
  }

  /* ------------------------------- chart modals ----------------------------- */
  function openChartDetail(id) {
    if (id === 'tasks') { openModal(modalHead('تسک‌ها به تفکیک پلتفرم') + `<div class="tasklist">${visibleTasks().slice(0, 30).map((t) => `<div class="taskrow"><div><b>${esc(t.title)}</b><small>${aiChip(t.assigneeId)} · ${relTime(t.createdAt)}</small></div>${statusChip(t.status)}${priorityChip(t.priority)}</div>`).join('')}</div>`); }
    else if (id === 'projects') { openModal(modalHead('۱۰ پروژهٔ آخر') + `<div class="tasklist">${visibleProjects().slice().sort(byUpdated).slice(0, 10).map((p) => `<a class="taskrow" href="${projectHref(p)}"><div><b>${esc(p.title)}</b><small>${esc(specOf(p.specialtyId).name)} · ${relTime(p.updatedAt)}</small></div>${rail(p.progress)}<span class="pcard__pct">${faPct(p.progress)}</span></a>`).join('')}</div>`); }
    else if (id === 'music') { openModal(modalHead('پروژه‌های موسیقی و نسخه‌ها') + `<div class="tasklist">${visibleProjects().filter((p) => p.specialtyId === 'music').sort(byUpdated).slice(0, 12).map((p) => `<button class="taskrow" type="button" data-music="${p.id}" style="text-align:right"><div><b>${esc(p.title)}</b><small>${p.versions && p.versions.length ? fa(p.versions.length) + ' نسخه' : 'نسخه ثبت نشده'}</small></div>${rail(p.progress)}<span>${faPct(p.progress)}</span></button>`).join('')}</div>`); bindModalMusic(); }
    else if (id === 'finance') { openFinanceDetail(); }
    else if (id === 'throughput') { openModal(modalHead('تحویل هفتگی') + `<div class="tasklist">${Array.from({ length: 8 }, (_, k) => { const i = 7 - k; const start = weekStart(i); const end = start + 7 * DAY; const c = visibleTasks().filter((t) => { const x = new Date(t.createdAt).getTime(); return x >= start && x < end; }).length; const d = visibleTasks().filter((t) => t.completedAt && new Date(t.completedAt).getTime() >= start && new Date(t.completedAt).getTime() < end).length; return `<div class="taskrow"><div><b>هفتهٔ ${jdate(start)}</b><small>${fa(c)} ایجاد · ${fa(d)} تحویل</small></div><span class="chip">${fa(c)} / ${fa(d)}</span></div>`; }).join('')}</div>`); }
    else if (id === 'workload') { openWorkloadModal('all'); }
  }
  function bindModalMusic() { $$('[data-music]').forEach((b) => b.addEventListener('click', () => openMusicModal(b.dataset.music))); }
  function openMusicModal(id) {
    const p = projectById(id); if (!p) return;
    const versions = p.versions || [];
    openModal(modalHead(p.title) + `<p>${esc(specOf(p.specialtyId).name)} · ${aiChip(p.assigneeId)} · ${p.progress == null ? 'پیشرفت نامشخص' : fa(p.progress) + '٪'}</p>
      <div class="tasklist" style="margin-top:10px">${versions.length ? versions.map((v) => `<div class="taskrow"><div><b>${esc(v.title)}</b><small>${esc(v.note || 'نسخهٔ فرزند')}</small></div>${rail(v.progress)}<span class="pcard__pct">${faPct(v.progress)}</span></div>`).join('') : '<div class="empty">نسخه‌ای برای این اثر ثبت نشده است. اثر کانونی با شناسهٔ ' + esc(p.id) + ' نگه داشته می‌شود.</div>'}</div>
      <div class="modal__actions"><a class="btn btn--small btn--violet" href="${projectHref(p)}">صفحهٔ پروژه</a><button class="btn btn--small" data-close>بستن</button></div>`);
  }
  function openTaskModal(aiId, status) {
    const a = aiOf(aiId);
    const list = visibleTasks().filter((t) => t.assigneeId === aiId && (!status || t.status === status));
    openModal(modalHead(`${a ? a.name : 'پلتفرم'}${status ? ' — ' + TASK_STATUS[status].name : ''}`) + `<div class="tasklist">${list.length ? list.map((t) => `<div class="taskrow"><div><b>${esc(t.title)}</b><small>${relTime(t.createdAt)}</small></div>${statusChip(t.status)}${priorityChip(t.priority)}</div>`).join('') : '<div class="empty">تسکی در این گروه نیست.</div>'}</div>`);
  }
  function openWeekModal(start) {
    const end = start + 7 * DAY;
    const c = visibleTasks().filter((t) => { const x = new Date(t.createdAt).getTime(); return x >= start && x < end; });
    const d = visibleTasks().filter((t) => t.completedAt && new Date(t.completedAt).getTime() >= start && new Date(t.completedAt).getTime() < end);
    openModal(modalHead('هفتهٔ ' + jdate(start)) + `<p>${fa(c.length)} تسک ایجاد و ${fa(d.length)} تسک تحویل شده.</p><div class="tasklist" style="margin-top:10px">${c.map((t) => `<div class="taskrow"><div><b>${esc(t.title)}</b><small>${aiChip(t.assigneeId)} · ${relTime(t.createdAt)}</small></div>${statusChip(t.status)}</div>`).join('') || '<div class="empty">تسکی در این هفته ایجاد نشده.</div>'}</div>`);
  }
  function openWorkloadModal(priority) {
    const tasks = overdueTasks().filter((t) => priority === 'all' || t.priority === priority);
    const blocked = visibleProjects().filter((p) => p.status === 'blocked' && (priority === 'all' || p.priority === priority));
    openModal(modalHead('بار معوق و متوقف') + `<p>${fa(tasks.length)} تسک بیش از ۱۴ روز بدون تحویل و ${fa(blocked.length)} پروژهٔ متوقف.</p>
      <div class="tasklist" style="margin-top:10px">${tasks.map((t) => `<a class="taskrow" href="#/tasks?focus=${t.id}"><div><b>${esc(t.title)}</b><small>${relTime(t.createdAt)}</small></div>${priorityChip(t.priority)}${statusChip(t.status)}</a>`).join('')}${blocked.map((p) => `<a class="taskrow" href="${projectHref(p)}"><div><b>${esc(p.title)}</b><small>پروژهٔ متوقف</small></div>${priorityChip(p.priority)}</a>`).join('') || ''}</div>`);
  }

  /* -------------------------------- finance -------------------------------- */
  function financeAction(action) {
    if (action === 'unlock') openFinanceLock();
    if (action === 'sample') { if (!S.finance || !S.finance.months) { S.finance = D.seedState().finance; save(); } ui.financeUnlocked = true; refreshCharts(); toast('دادهٔ نمایشی مالی فعال شد؛ این داده تأییدشده نیست.', 'warn'); }
  }
  async function sha(text) {
    if (!window.crypto || !crypto.subtle) {
      let h = 0;
      for (let i = 0; i < text.length; i++) h = ((h << 5) - h + text.charCodeAt(i)) | 0;
      return 'local:' + Math.abs(h).toString(36);
    }
    const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
    return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, '0')).join('');
  }
  function openFinanceLock() {
    const has = !!S.settings.financePin;
    openModal(modalHead(has ? 'ورود مالک' : 'تعیین رمز مالک') + `<p>این قفل فقط روی همین مرورگر کار می‌کند و جایگزین احراز هویت سرور نیست. دادهٔ مالی هرگز در مخزن عمومی قرار نمی‌گیرد.</p>
      <div class="field" style="margin-top:10px"><label for="pin">${has ? 'رمز مالک' : 'رمز جدید (حداقل ۴ رقم)'}</label><input class="input" id="pin" type="password" inputmode="numeric" autocomplete="off"></div>
      ${has ? '' : '<div class="field" style="margin-top:8px"><label for="pin2">تکرار رمز</label><input class="input" id="pin2" type="password" inputmode="numeric" autocomplete="off"></div>'}
      <div class="modal__actions"><button class="btn btn--solid" id="pinGo" type="button">${has ? 'ورود' : 'ذخیرهٔ رمز'}</button><button class="btn btn--ghost" data-close>انصراف</button></div>`);
    $('#pinGo').addEventListener('click', async () => {
      const v = $('#pin').value.trim();
      if (v.length < 4) { toast('رمز حداقل ۴ رقم باشد.', 'warn'); return; }
      if (!has) {
        if (v !== $('#pin2').value.trim()) { toast('تکرار رمز یکسان نیست.', 'warn'); return; }
        S.settings.financePin = await sha('msp6:' + v); save(); ui.financeUnlocked = true; closeModal(); refreshCharts(); toast('رمز محلی ذخیره شد؛ دادهٔ مالی باز شد.', 'ok'); return;
      }
      const h = await sha('msp6:' + v);
      if (h !== S.settings.financePin) { toast('رمز نادرست است.', 'warn'); return; }
      ui.financeUnlocked = true; closeModal(); refreshCharts(); toast('ورود مالک تأیید شد (محلی).', 'ok');
    });
  }
  function openFinanceDetail() {
    if (!window.__PORTAL_PUBLIC_DEMO__) location.hash='#/accounting';
  }

  /* --------------------------------- import -------------------------------- */
  function openImportHelp() {
    openModal(modalHead('واردات و پاک‌سازی داده') + `<p>دادهٔ واقعی فقط از منبع تأییدشده وارد شود. هر رکورد باید شناسهٔ پایدار، منبع و وضعیت تأیید داشته باشد. درصد نامعلوم را خالی بگذار؛ صفر فقط وقتی واقعاً صفر است.</p>
      <div class="tasklist" style="margin-top:10px">
        <div class="taskrow"><div><b>پشتیبان کل پورتال</b><small>JSON — شامل پروژه‌ها، تسک‌ها، تنظیمات</small></div><button class="btn btn--small" type="button" data-io="export">خروجی</button></div>
        <div class="taskrow"><div><b>واردات JSON</b><small>اول پیش‌نمایش، بعد تأیید</small></div><label class="btn btn--small btn--violet" style="cursor:pointer">انتخاب فایل<input type="file" accept="application/json" hidden id="importFile"></label></div>
        <div class="taskrow"><div><b>قالب CSV پروژه‌ها</b><small>ستون‌ها: ${D.IMPORT_COLUMNS.join('، ')}</small></div><button class="btn btn--small" type="button" data-io="csv">دریافت قالب</button></div>
        <div class="taskrow"><div><b>حذف رکوردهای نمایشی</b><small>${fa(S.projects.filter((p) => p.sample).length + S.tasks.filter((t) => t.sample).length)} رکورد نمایشی</small></div><button class="btn btn--small btn--ghost" type="button" data-io="purge">پاک‌سازی</button></div>
      </div>
      <p style="margin-top:8px;color:var(--muted-2)">برای فهرست کامل موسیقی، خروجی مجاز Suno (خواندنی) لازم است؛ ۵۸۶ عدد گزارش‌شده فقط نقطهٔ تطبیق است، نه تعداد قطعی.</p>`);
    $$('[data-io]').forEach((b) => b.addEventListener('click', () => {
      if (b.dataset.io === 'export') { createBackupPacket().then(packet=>{download('milad-portal-v6-backup-v2.json',JSON.stringify(packet,null,2),'application/json');toast('پشتیبان نسخهٔ ۲ با حذف رازها و checksum فایل‌های محلی ساخته شد.','ok');}).catch(e=>toast('ساخت پشتیبان متوقف شد: '+e.message,'warn')); }
      if (b.dataset.io === 'csv') { const rows = [D.IMPORT_COLUMNS.join(',')]; visibleProjects().forEach((p) => rows.push(D.IMPORT_COLUMNS.map((c) => `"${String(Array.isArray(p[c]) ? p[c].join('|') : p[c] == null ? '' : p[c]).replace(/"/g, '""')}"`).join(','))); download('projects-template.csv', '\ufeff' + rows.join('\n'), 'text/csv'); }
      if (b.dataset.io === 'purge') { S.projects = S.projects.filter((p) => !p.sample); S.tasks = S.tasks.filter((t) => !t.sample); save(); closeModal(); render(); toast('رکوردهای نمایشی حذف شدند.', 'ok'); }
    }));
    const file = $('#importFile');
    file && file.addEventListener('change', () => previewImport(file.files[0]));
  }
  function stripBackupSecrets(v){if(Array.isArray(v))return v.map(stripBackupSecrets);if(!v||typeof v!=='object')return v;const o={};for(const[k,x]of Object.entries(v))if(!SECRET_KEY.test(k))o[k]=stripBackupSecrets(x);return o;}
  function b64bytes(s){const raw=atob(s),a=new Uint8Array(raw.length);for(let i=0;i<raw.length;i++)a[i]=raw.charCodeAt(i);return a;}
  function b64encode(bytes){let s='';for(let i=0;i<bytes.length;i+=0x8000)s+=String.fromCharCode(...bytes.subarray(i,i+0x8000));return btoa(s);}
  async function digestHex(buf){return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',buf))).map(x=>x.toString(16).padStart(2,'0')).join('');}
  function validDateOnly(v){if(typeof v!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(v))return false;const[y,m,d]=v.split('-').map(Number),x=new Date(Date.UTC(y,m-1,d));return x.getUTCFullYear()===y&&x.getUTCMonth()===m-1&&x.getUTCDate()===d;}
  async function localBinaryRefs(state){const refs=[];for(const t of state.tasks||[])for(const a of t.attachments||[])if(a?.id)refs.push({id:a.id,kind:'attachment',meta:a});for(const p of state.projects||[])if(p.screenshot)refs.push({id:p.id,kind:'screenshot',meta:p.screenshot});let total=0;const out=[];for(const r of refs){let blob,meta;if(r.kind==='screenshot')blob=await idbGet(r.id);else{const db=await new Promise((ok,no)=>{const q=indexedDB.open(ATTACHMENT_DB,1);q.onsuccess=()=>ok(q.result);q.onerror=()=>no(q.error);});try{meta=await new Promise((ok,no)=>{const q=db.transaction('files','readonly').objectStore('files').get(r.id);q.onsuccess=()=>ok(q.result);q.onerror=()=>no(q.error);});blob=meta?.blob;}finally{db.close();}}if(!blob)throw Error('Missing referenced binary '+r.id);const bytes=new Uint8Array(await blob.arrayBuffer()),sha=await digestHex(bytes.buffer);if(r.meta.sha256&&r.meta.sha256!==sha)throw Error('Corrupt referenced binary '+r.id);total+=bytes.length;if(total>BACKUP_BINARY_LIMIT)throw Error('Referenced binaries exceed 12 MB limit');out.push({id:r.id,kind:r.kind,name:r.meta.name||meta?.name||r.id,type:blob.type||r.meta.type||'application/octet-stream',size:bytes.length,sha256:sha,base64:b64encode(bytes)});}return out;}
  async function createBackupPacket(){const state=stripBackupSecrets(S),binaries=await localBinaryRefs(state);return{schemaVersion:BACKUP_SCHEMA,generatedAt:new Date().toISOString(),timeZone:configuredTimeZone(),state,binaries};}
  function validateBackup(p){if(!p||typeof p!=='object'||Array.isArray(p))throw Error('Backup object required');const legacy=!p.schemaVersion,state=legacy?p:p.state,binaries=legacy?[]:p.binaries;if(!state||state.version!==6||!Array.isArray(state.projects)||!Array.isArray(state.tasks)||!state.settings||typeof state.settings!=='object'||Array.isArray(state.settings))throw Error('Unsupported or incomplete backup');if(!legacy&&p.schemaVersion!==BACKUP_SCHEMA)throw Error('Unsupported backup schema');const ids=new Set();for(const group of [state.projects,state.tasks])for(const x of group){if(!x||typeof x.id!=='string'||!x.id||typeof x.title!=='string'||!x.title.trim()||ids.has((group===state.projects?'p:':'t:')+x.id))throw Error('Invalid/duplicate record ID or title');ids.add((group===state.projects?'p:':'t:')+x.id);}if(!Array.isArray(binaries))throw Error('Binary list invalid');let total=0;const bm=new Map();for(const b of binaries){if(!b||typeof b.id!=='string'||!['attachment','screenshot'].includes(b.kind)||!Number.isSafeInteger(b.size)||b.size<0||!/^[a-f0-9]{64}$/i.test(b.sha256)||typeof b.base64!=='string'||bm.has(b.kind+':'+b.id))throw Error('Invalid binary entry');const bytes=b64bytes(b.base64);if(bytes.length!==b.size||bytes.length>10*1024*1024)throw Error('Binary size mismatch');total+=bytes.length;if(total>BACKUP_BINARY_LIMIT)throw Error('Binary size limit exceeded');bm.set(b.kind+':'+b.id,{...b,bytes});}
    if(!legacy){for(const t of state.tasks)for(const a of t.attachments||[])if(a?.id&&!bm.has('attachment:'+a.id))throw Error('Referenced attachment missing');for(const p of state.projects)if(p.screenshot&&!bm.has('screenshot:'+p.id))throw Error('Referenced screenshot missing');}
    return{state:stripBackupSecrets(state),binaries:[...bm.values()],legacy};}
  function mergeBackupState(old,incoming){const out={...old,...incoming};for(const key of ['projects','tasks']){const map=new Map((old[key]||[]).map(x=>[x.id,x]));for(const x of incoming[key]||[]){const prev=map.get(x.id);if(!prev){map.set(x.id,x);continue;}const pr=Number(prev.revision||prev.serverRevision||0),xr=Number(x.revision||x.serverRevision||0),pt=Date.parse(prev.updatedAt||prev.latestUpdate||0)||0,xt=Date.parse(x.updatedAt||x.latestUpdate||0)||0,winner=xr!==pr?(xr>pr?x:prev):xt>pt?x:prev.verified&&!x.verified?prev:x;const m={...prev,...winner};if(key==='tasks')m.history=mergeTaskHistory(prev.history,x.history);map.set(x.id,m);}out[key]=[...map.values()];}out.settings={...(old.settings||{}),...(incoming.settings||{})};delete out.settings.financePin;if(old.finance&&incoming.finance){const a=Number(old.finance.revision)||0,b=Number(incoming.finance.revision)||0,ta=Date.parse(old.finance.updatedAt||0)||0,tb=Date.parse(incoming.finance.updatedAt||0)||0;out.finance=a!==b?(a>b?old.finance:incoming.finance):(ta>tb?old.finance:incoming.finance);}return out;}
  async function verifyBackupBinaries(items){for(const b of items){if(await digestHex(b.bytes.buffer)!==b.sha256.toLowerCase())throw Error('Binary checksum mismatch '+b.id);}return true;}
  async function restoreBackupBinaries(items){await verifyBackupBinaries(items);for(const b of items){const blob=new Blob([b.bytes],{type:b.type});if(b.kind==='screenshot')await idbPut(b.id,blob);else{const db=await new Promise((ok,no)=>{const q=indexedDB.open(ATTACHMENT_DB,1);q.onupgradeneeded=()=>{if(!q.result.objectStoreNames.contains('files'))q.result.createObjectStore('files',{keyPath:'id'});};q.onsuccess=()=>ok(q.result);q.onerror=()=>no(q.error);});try{await new Promise((ok,no)=>{const tx=db.transaction('files','readwrite');tx.objectStore('files').put({id:b.id,name:b.name,type:b.type,size:b.size,sha256:b.sha256,blob,createdAt:new Date().toISOString()});tx.oncomplete=ok;tx.onerror=()=>no(tx.error);});}finally{db.close();}}}}
  function previewImport(file){if(!file)return;const reader=new FileReader();reader.onload=()=>{void(async()=>{let v;try{v=validateBackup(JSON.parse(reader.result));}catch(e){toast('پشتیبان رد شد؛ هیچ تغییری اعمال نشد: '+e.message,'warn');return;}const projs=v.state.projects,tasks=v.state.tasks;openModal(modalHead('پیش‌نمایش واردات')+`<p>${fa(projs.length)} پروژه و ${fa(tasks.length)} تسک. قالب legacy: ${v.legacy?'بله؛ باینری‌ها همراه نیستند و فقط ارجاعات حفظ می‌شود.':'خیر؛ checksum همهٔ باینری‌ها بررسی می‌شود.'}</p><div class="modal__actions"><button class="btn btn--solid" id="doImport" type="button">تأیید واردات</button><button class="btn btn--ghost" data-close>انصراف</button></div>`);$('#doImport').addEventListener('click',async()=>{const snapshot=JSON.stringify(S);try{await restoreBackupBinaries(v.binaries);S=mergeBackupState(S,v.state);if(!save())throw Error('state_save_failed');closeModal();render();toast('پشتیبان وارد شد؛ داده‌های جدیدتر حفظ شدند.','ok');}catch(e){S=JSON.parse(snapshot);try{localStorage.setItem(KEY,snapshot);}catch(_){}toast('واردات لغو شد و حالت قبلی بازگردانده شد: '+e.message,'warn');}});})();};reader.readAsText(file);}
  function download(name, content, type) {
    const blob = new Blob([content], { type: type + ';charset=utf-8' });
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  }

  /* ------------------------------ clock / calendar -------------------------- */
  function updateClock() {
    const el = $('#clockTime'), d = $('#clockDate');
    if (!el) return;
    const t = new Intl.DateTimeFormat('fa-IR', { timeZone: configuredTimeZone(), hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false }).format(new Date());
    el.textContent = t;
    if (d) d.textContent = new Intl.DateTimeFormat('fa-IR-u-ca-persian', { timeZone: configuredTimeZone(), month: 'long', day: 'numeric' }).format(new Date());
    const parts = new Intl.DateTimeFormat('en-GB', { timeZone: configuredTimeZone(), hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false }).formatToParts(new Date());
    const get = (k) => Number((parts.find((x) => x.type === k) || {}).value) || 0;
    const hh = get('hour') % 12, mm = get('minute'), ss = get('second');
    const hhEl = $('#clockHour'), mmEl = $('#clockMin'), ssEl = $('#clockSec');
    if (hhEl) hhEl.style.transform = `rotate(${hh * 30 + mm * 0.5}deg)`;
    if (mmEl) mmEl.style.transform = `rotate(${mm * 6 + ss * 0.1}deg)`;
    if (ssEl) ssEl.style.transform = `rotate(${ss * 6}deg)`;
  }
  function buildCalendar() {
    const nowD=dateOnlyAtNoon(dateKeyInZone(new Date()));
    const jp=jparts(nowD);let d=new Date(nowD);
    while(jparts(d).d!==1)d.setUTCDate(d.getUTCDate()-1);
    const monthName = new Intl.DateTimeFormat('fa-IR-u-ca-persian',{month:'long',year:'numeric',timeZone:configuredTimeZone()}).format(d);
    const cells = [];
    const startDow = (d.getUTCDay() + 1) % 7; // Sat=0
    for (let i = 0; i < startDow; i++) cells.push('<span></span>');
    let guard = 0;
    while (jparts(d).m === jp.m && guard < 32) {
      const day = jparts(d).d;
      const isToday = day === jp.d;
      cells.push(`<span class="cal__day ${isToday ? 'is-today' : ''}">${fa(day)}</span>`);
      d.setUTCDate(d.getUTCDate()+1);guard++;
    }
    return `<div class="cal"><div class="cal__head"><b>${esc(monthName)} ${fa(jp.y)}</b><span class="cal__today"><i></i>امروز ${fa(jp.d)}</span></div>
      <div class="cal__grid cal__grid--head">${['ش', 'ی', 'د', 'س', 'چ', 'پ', 'ج'].map((x) => `<span>${x}</span>`).join('')}</div>
      <div class="cal__grid">${cells.join('')}</div></div>`;
  }
  function toggleCalendar() {
    const pop = $('#calendarPop');
    if (!pop) return;
    if (ui.calOpen) { closePops(); return; }
    closePops(); ui.calOpen = true;
    pop.innerHTML = buildCalendar(); pop.hidden = false;
    $('#clockBtn').setAttribute('aria-expanded', 'true');
  }

  /* -------------------------------- weather -------------------------------- */
  const WCODE = {
    0: ['آسمان صاف', 'sun'], 1: ['کمی ابری', 'sun'], 2: ['نیمه‌ابری', 'cloud'], 3: ['ابری', 'cloud'],
    45: ['مه', 'cloud'], 48: ['مه یخ‌زده', 'cloud'], 51: ['نم‌نم باران', 'rain'], 53: ['باران سبک', 'rain'], 55: ['باران', 'rain'],
    61: ['باران سبک', 'rain'], 63: ['باران', 'rain'], 65: ['باران شدید', 'rain'], 71: ['برف سبک', 'snow'], 73: ['برف', 'snow'], 75: ['برف شدید', 'snow'],
    80: ['رگبار', 'rain'], 81: ['رگبار شدید', 'rain'], 82: ['رگبار سیل‌آسا', 'rain'], 95: ['رعدوبرق', 'storm'], 96: ['رعدوبرق', 'storm'], 99: ['رعدوبرق شدید', 'storm']
  };
  function wIcon(kind, cls = '') {
    const base = `<svg viewBox="0 0 24 24" class="${cls}" aria-hidden="true">`;
    if (kind === 'sun') return base + '<circle cx="12" cy="12" r="4.2" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.2 5.2l1.4 1.4M17.4 17.4l1.4 1.4M18.8 5.2l-1.4 1.4M6.6 17.4l-1.4 1.4" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>';
    if (kind === 'rain') return base + '<path d="M7 15a4 4 0 0 1 .6-8 5 5 0 0 1 9.4 1.2A3.4 3.4 0 0 1 17 15" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/><path d="M8 18l-1 2M12 18l-1 2M16 18l-1 2" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>';
    if (kind === 'snow') return base + '<path d="M7 15a4 4 0 0 1 .6-8 5 5 0 0 1 9.4 1.2A3.4 3.4 0 0 1 17 15" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/><path d="M8 18v2M8 18l-1.5 1M8 18l1.5 1M12 18v2M12 18l-1.5 1M12 18l1.5 1M16 18v2M16 18l-1.5 1M16 18l1.5 1" stroke="currentColor" stroke-width="1.2" stroke-linecap="round"/></svg>';
    if (kind === 'storm') return base + '<path d="M7 15a4 4 0 0 1 .6-8 5 5 0 0 1 9.4 1.2A3.4 3.4 0 0 1 17 15" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/><path d="M13 15l-2 4h3l-1.5 3" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/></svg>';
    return base + '<path d="M7 16a4 4 0 0 1 .6-8 5 5 0 0 1 9.4 1.2A3.4 3.4 0 0 1 17 16H7Z" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/></svg>';
  }
  async function initWeather() {
    if (window.__PORTAL_PUBLIC_DEMO__ === true) { paintWeather(null, false); return; }
    const cached = (() => { try { return JSON.parse(localStorage.getItem(WEATHER_KEY)); } catch (e) { return null; } })();
    if (cached) paintWeather(cached, false);
    try {
      const res = await fetch('https://api.open-meteo.com/v1/forecast?latitude=35.6892&longitude=51.3890&current=temperature_2m,weather_code&timezone=Asia%2FTehran', { cache: 'no-store' });
      if (!res.ok) throw new Error('weather');
      const data = await res.json();
      const w = { temp: Math.round(data.current.temperature_2m), code: data.current.weather_code, at: new Date().toISOString(), source: 'Open-Meteo' };
      localStorage.setItem(WEATHER_KEY, JSON.stringify(w));
      weatherStale = false;
      paintWeather(w, false);
    } catch (e) {
      weatherStale = true;
      paintWeather(cached, true);
    }
  }

  function paintWeather(w, stale) {
    const t = $('#weatherTemp'), m = $('#weatherMeta'), i = $('#weatherIcon');
    if (!t) return;
    if (!w) { t.textContent = '—'; m.textContent = 'هوا نامعلوم'; i.innerHTML = wIcon('cloud'); return; }
    const pair = WCODE[w.code] || ['نامعلوم', 'cloud'];
    t.textContent = fa(w.temp) + '°';
    m.textContent = 'تهران · ' + pair[0];
    i.innerHTML = wIcon(pair[1]);
    const time = new Intl.DateTimeFormat('fa-IR', { timeZone: configuredTimeZone(), hour: '2-digit', minute: '2-digit' }).format(new Date(w.at));
    $('#weatherBtn').dataset.detail = `${pair[0]} · ${fa(w.temp)}° · ${w.source || 'Open-Meteo'} · ${stale ? 'آخرین نتیجهٔ ذخیره‌شده' : 'به‌روزرسانی'} ${time}`;
  }
  function toggleWeather() {
    const pop = $('#weatherPop');
    if (!pop) return;
    if (ui.weatherOpen) { closePops(); return; }
    closePops(); ui.weatherOpen = true;
    if (window.__PORTAL_PUBLIC_DEMO__ === true) {
      pop.innerHTML = '<p style="font-size:11px">هوا در دموی عمومی نمایش داده نمی‌شود.</p>';
      pop.hidden = false;
      $('#weatherBtn').setAttribute('aria-expanded', 'true');
      return;
    }
    let w = null; try { w = JSON.parse(localStorage.getItem(WEATHER_KEY)); } catch (e) { /* ignore */ }
    if (!w) { pop.innerHTML = '<p style="font-size:11px">دادهٔ هوا در دسترس نیست. منبع: Open-Meteo. اتصال را بررسی کن.</p>'; }
    else {
      const pair = WCODE[w.code] || ['نامعلوم', 'cloud'];
      const time = new Intl.DateTimeFormat('fa-IR', { timeZone: configuredTimeZone(), hour: '2-digit', minute: '2-digit' }).format(new Date(w.at));
      pop.innerHTML = `<div style="display:flex;align-items:center;gap:12px"><span style="width:46px;color:var(--cyan)">${wIcon(pair[1])}</span><div><b style="font-size:22px;font-family:var(--font-num)">${fa(w.temp)}°</b><p style="font-size:10px;color:var(--muted)">${esc(pair[0])} · تهران</p></div></div>
        <p style="font-size:8.5px;color:var(--muted-2);margin-top:10px">منبع: ${esc(w.source || 'Open-Meteo')} · به‌روزرسانی ${time} · تاریخ ${jdate(w.at)}</p>
        ${weatherStale ? '<p style="font-size:8.5px;color:var(--gold-2);margin-top:6px">وضعیت: نسخهٔ ذخیره‌شده؛ اتصال به منبع برقرار نشد.</p>' : ''}
        <div class="modal__actions"><button class="btn btn--small" type="button" id="wRefresh">به‌روزرسانی</button></div>`;
      $('#wRefresh').addEventListener('click', () => { initWeather(); closePops(); toast('وضعیت هوا به‌روزرسانی شد.', 'ok'); });
    }
    pop.hidden = false;
    $('#weatherBtn').setAttribute('aria-expanded', 'true');
  }

  /* ---------------------------- night / motion ----------------------------- */
  function applySettings() {
    document.body.classList.toggle('night', !!S.settings.night);
    document.body.classList.toggle('reduced', !S.settings.motion);
    const n = $('#nightToggle'), ns = $('#nightState');
    if (n) { n.setAttribute('aria-checked', String(!!S.settings.night)); }
    if (ns) ns.textContent = S.settings.night ? 'روشن' : 'خاموش';
    const mt = $('#motionToggle'), ms = $('#motionState');
    if (mt) mt.setAttribute('aria-pressed', String(!!S.settings.motion));
    if (ms) ms.textContent = S.settings.motion ? 'روشن' : 'کم';
    $$('.sara__img, .sara-card__img img').forEach((img) => { img.src = 'assets/media/' + (S.settings.night ? 'sara-night' : 'sara') + '.webp'; });
    syncMediaState();
  }
  function toggleNight() {
    S.settings.night = !S.settings.night; save(); applySettings();
    toast(S.settings.night ? 'حالت شب روشن شد؛ حلقه‌ها متوقف و نسخهٔ کم‌نور پرترهٔ تأییدشده نمایش داده می‌شود.' : 'حالت روز بازگشت.', 'ok');
  }
  function toggleMotion() {
    S.settings.motion = !S.settings.motion; save(); applySettings();
    toast(S.settings.motion ? 'انیمیشن‌ها روشن شدند.' : 'انیمیشن‌ها کم شد؛ تصاویر ثابت جای ویدئوها را می‌گیرند.', 'ok');
  }

function registrySafeUrl(v) {
  try { const u = new URL(v); return ['https:','http:'].includes(u.protocol) && !u.username && !u.password ? u.href : null; } catch (_) { return null; }
}

function registryNormalize(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw Error('رکورد نامعتبر');
  const str = (v, max=2000) => typeof v === 'string' ? v.trim().slice(0,max) : '';
  const array = (v, limit=500) => Array.isArray(v) ? v.slice(0,limit) : [];
  const date = v => typeof v === 'string' && /^\d{4}-\d\d-\d\d(?:T.*)?$/.test(v) && Number.isFinite(Date.parse(v)) ? new Date(v).toISOString() : null;
  const id = str(raw.id,100), title = str(raw.title,200);
  if (!/^[a-z0-9][a-z0-9_-]{1,99}$/.test(id) || !title) throw Error('شناسه پایدار و عنوان لازم است');
  if (!Object.prototype.hasOwnProperty.call(SPEC,raw.specialtyId) || !Object.prototype.hasOwnProperty.call(PROJECT_STATUS,raw.status)) throw Error('تخصص یا وضعیت نامعتبر: '+id);
  if (raw.progress != null && (typeof raw.progress !== 'number' || !Number.isFinite(raw.progress) || raw.progress < 0 || raw.progress > 100)) throw Error('درصد نامعتبر: '+id);
  const updatedAt = date(raw.updatedAt);
  if (!updatedAt) throw Error('تاریخ آخرین شاهد لازم است: '+id);
  const links = [...new Set(array(raw.links).map(registrySafeUrl).filter(Boolean))];
  const versions = array(raw.versions,1000).map(v => {
    if(!v || typeof v !== 'object') return null;
    const url=registrySafeUrl(v.url), vid=str(v.id,150);
    if(!vid || !str(v.title,200)) return null;
    return {id:vid,title:str(v.title,200),url,coverUrl:registrySafeUrl(v.coverUrl),createdAt:date(v.createdAt),note:str(v.note,500),progress:null,model:str(v.model,50)};
  }).filter(Boolean);
  return {id,slug:id,title,kind:str(raw.kind,40)||'project',specialtyId:raw.specialtyId,
    assigneeId:Object.prototype.hasOwnProperty.call(AI,raw.assigneeId)?raw.assigneeId:null,
    sourceAgent:str(raw.sourceAgent,80)||'Unknown', status:raw.status,priority:Object.prototype.hasOwnProperty.call(PRIORITY,raw.priority)?raw.priority:'normal',
    progress:raw.progress==null||!str(raw.progressEvidence,800)?null:Math.round(raw.progress),progressEvidence:str(raw.progressEvidence,800),
    notes:str(raw.notes,5000),nextAction:str(raw.nextAction,1500),source:str(raw.source,1000),sample:false,verified:raw.verified===true,
    createdAt:date(raw.createdAt),updatedAt,latestUpdate:updatedAt,registryRecord:true,
    aliases:[...new Set(array(raw.aliases).map(v=>str(v,200)).filter(Boolean))],links,versions,
    superseded:[...new Set(array(raw.superseded).map(v=>str(v,300)).filter(Boolean))],
    latestAudio:registrySafeUrl(raw.latestAudio),coverUrl:registrySafeUrl(raw.coverUrl),artifactLinks:[...new Set(array(raw.artifactLinks).map(registrySafeUrl).filter(Boolean))],
    parentId:/^[a-z0-9][a-z0-9_-]{1,99}$/.test(raw.parentId||'')?raw.parentId:null,
    versionCount:Number.isSafeInteger(raw.versionCount)&&raw.versionCount>=0?raw.versionCount:null};
}

function registryMerge(old, incoming) {
  if (!old) return incoming;
  const latest = new Date(incoming.updatedAt).getTime() >= (new Date(old.updatedAt || old.latestUpdate || 0).getTime() || 0) || !old.registryRecord;
  const newer = latest ? incoming : old, older = latest ? old : incoming;
  const unique=(a,b)=>[...new Set([...(a||[]),...(b||[])])];
  const versions=new Map();
  for(const v of [...(older.versions||[]),...(newer.versions||[])]) if(v && (v.id||v.url)) versions.set(v.id||v.url,v);
  const dates=[old.registryRecord ? old.createdAt:null,incoming.createdAt].filter(v=>v && Number.isFinite(Date.parse(v))).sort((a,b)=>Date.parse(a)-Date.parse(b));
  return {...old,...newer,id:old.id,slug:old.slug||incoming.slug,createdAt:dates[0]||null,
    aliases:unique(old.aliases,incoming.aliases),links:unique(old.links,incoming.links),
    artifactLinks:unique(old.artifactLinks,incoming.artifactLinks),superseded:unique(old.superseded,incoming.superseded),
    versions:[...versions.values()],screenshot:old.screenshot||null,tasks:old.tasks||[],
    registryRecord:true,sample:false};
}

function registryImport(file) {
  if(!file) return;
  if(file.size>15*1024*1024){toast('فایل بیشتر از ۱۵ مگابایت است.','warn');return;}
  file.text().then(raw=>{
    const packet=JSON.parse(raw);
    if(packet.schemaVersion!=='milad-registry/1'||!Array.isArray(packet.projects)||packet.projects.length>5000) throw Error('قالب milad-registry/1 لازم است');
    const records=packet.projects.map(registryNormalize);
    if(new Set(records.map(x=>x.id)).size!==records.length) throw Error('شناسه تکراری داخل بسته');
    const existing=new Map(S.projects.map(p=>[p.id,p]));
    const hits=records.filter(p=>existing.has(p.id)).length;
    const norm=t=>String(t||'').normalize('NFKC').replace(/[يى]/g,'ی').replace(/ك/g,'ک').replace(/[\u064B-\u065F\u0670\u200c]/g,'').trim().toLowerCase();
    const byName=new Map(S.projects.filter(p=>!p.sample).map(p=>[norm(p.title),p.id]));
    const candidates=records.filter(p=>byName.has(norm(p.title))&&byName.get(norm(p.title))!==p.id);
    const packetNames=new Map();for(const p of records){const name=norm(p.title);if(packetNames.has(name)&&packetNames.get(name)!==p.id)throw Error('عنوان تکراری داخل بسته: '+p.title);packetNames.set(name,p.id);}
    if(candidates.length) throw Error('عنوان یکسان با شناسه دیگر؛ ابتدا شناسه مادر را تطبیق دهید: '+candidates.slice(0,4).map(p=>p.title).join('، '));
    openModal(modalHead('واردات خصوصی گزارش')+`<p>${fa(records.length)} رکورد معتبر؛ ${fa(hits)} به‌روزرسانی و ${fa(records.length-hits)} رکورد جدید. فایل فقط در همین مرورگر خوانده می‌شود.</p><div class="modal__actions"><button class="btn btn--solid" id="registryConfirm">تأیید و ادغام</button><button class="btn btn--ghost" data-close>انصراف</button></div>`);
    $('#registryConfirm').addEventListener('click',()=>{
      const previous=S.projects;const merged=new Map(previous.map(p=>[p.id,p]));
      records.forEach(p=>merged.set(p.id,registryMerge(merged.get(p.id),p)));
      S.projects=[...merged.values()];
      try {localStorage.setItem(KEY,JSON.stringify(S));}
      catch(e){S.projects=previous;toast('ذخیره ناموفق؛ هیچ رکوردی تغییر نکرد.','warn');return;}
      closeModal();renderRegistry();toast('گزارش خصوصی ادغام شد.','ok');
    },{once:true});
  }).catch(e=>toast('واردات متوقف شد: '+String(e.message).slice(0,180),'warn'));
}

function registryCard(p) {
  const links=[...new Set([...(Array.isArray(p.links)?p.links:[]),...(Array.isArray(p.artifactLinks)?p.artifactLinks:[])])].map(registrySafeUrl).filter(Boolean);
  const latest=registrySafeUrl(p.latestAudio), cover=registrySafeUrl(p.coverUrl);
  const known=typeof p.progress==='number'&&Number.isFinite(p.progress)&&p.progress>=0&&p.progress<=100;
  const created=p.registryRecord&&p.createdAt?p.createdAt:null;
  const validDate=v=>v&&Number.isFinite(new Date(v).getTime());
  const ago=validDate(created)?relTime(created):'نامشخص';
  const displayDate=v=>validDate(v)?jdate(v):'نامشخص';
  const status=PROJECT_STATUS[p.status]||PROJECT_STATUS.active;
  return `<article class="panel registry-card" style="padding:14px;min-width:0;display:grid;gap:10px;overflow-wrap:anywhere">
    <div style="display:flex;gap:10px;align-items:flex-start"><div style="flex:1;min-width:0"><small>${esc(p.sourceAgent||aiOf(p.assigneeId)?.name||'بدون منبع ایجنت')} · ${esc(specOf(p.specialtyId).name)}</small><h3 style="font-size:15px;margin-top:5px"><a href="${projectHref(p)}">${esc(p.title)}</a></h3></div>${statusChip(p.status)}</div>
    ${p.screenshot?`<img data-shotimg="${esc(p.id)}" alt="آخرین تصویر محلی" style="width:100%;height:90px;object-fit:contain;background:#10121b;border-radius:8px">`:cover?`<div><button type="button" class="btn btn--ghost btn--small" data-registry-cover="${esc(cover)}">نمایش کاور</button></div>`:''}
    <div><div style="display:flex;justify-content:space-between"><small>پیشرفت</small><b>${known?fa(p.progress)+'٪':'نامشخص'}</b></div>${rail(known?p.progress:null)}</div>
    <div style="font-size:11px;color:var(--muted-2)">ثبت اولیه: ${displayDate(created)} · ${ago}<br>آخرین شاهد: ${displayDate(p.updatedAt||p.latestUpdate)}</div>
    <div style="font-size:12px;line-height:1.9;white-space:pre-wrap">${esc(p.notes||'گزارش وضعیت ثبت نشده')}</div>
    ${p.nextAction?`<div style="font-size:11px"><b>قدم بعد:</b> ${esc(p.nextAction)}</div>`:''}
    ${p.progressEvidence?`<small>${esc(p.progressEvidence)}</small>`:''}
    ${p.versionCount!=null||p.versions?.length?`<small>نسخه‌ها: ${fa(p.versionCount??p.versions.length)}</small>`:''}
    ${p.superseded?.length||p.aliases?.length?`<details><summary>عنوان‌ها و موارد مرتبط</summary><small>${esc([...(p.aliases||[]),...(p.superseded||[])].join(' · '))}</small></details>`:''}
    ${p.source?`<small>شاهد: ${esc(p.source)}</small>`:''}
    <div style="display:flex;gap:6px;flex-wrap:wrap">${latest?`<a class="btn btn--small btn--solid" href="${esc(latest)}" target="_blank" rel="noopener noreferrer">آخرین موزیک</a>`:''}${links.slice(0,6).map((u,i)=>`<a class="btn btn--small btn--ghost" href="${esc(u)}" target="_blank" rel="noopener noreferrer">منبع ${fa(i+1)}</a>`).join('')}<a class="btn btn--small btn--ghost" href="${projectHref(p)}">جزئیات</a></div>
  </article>`;
}

function renderRegistry(selectedAgent = '') {
  const app=$('#app');document.body.className='route-registry'+(S.settings.night?' night':'')+(!S.settings.motion?' reduced':'');
  const all=S.projects.filter(p=>!p.sample && p.status!=='archived');
  const counts=Object.entries(PROJECT_STATUS).filter(([k])=>k!=='archived').map(([k,v])=>({k,v,n:all.filter(p=>p.status===k).length}));
  const known=all.filter(p=>typeof p.progress==='number'&&Number.isFinite(p.progress)&&p.progress>=0&&p.progress<=100);
  const agentTags=p=>String(p.sourceAgent||aiOf(p.assigneeId)?.name||'Unknown').split(/[,،]/).map(v=>v.trim()).filter(Boolean);
  const isMusic=p=>p.specialtyId==='music'&&p.kind==='music';
  const agents=[...new Set(all.flatMap(agentTags))].sort();
  app.innerHTML=`<div class="page"><div class="pagebar"><div class="crumbs"><a href="#/">خانه</a><span>/</span><span>مدیریت کل پروژه‌ها و ایده‌ها</span></div><div class="pagebar__actions"><a class="btn btn--ghost btn--small" href="#/projects">میز سارا</a><a class="btn btn--ghost btn--small" href="#/specialty/music">پورتال موزیک</a></div></div>
  <section class="spec-hero" style="--accent:#38bdf8;grid-template-columns:1fr"><div><h1>پروژه‌ها در یک نگاه</h1><div class="en">PROJECT REGISTRY · AGENT PORTFOLIO</div><p>یک شناسه برای هر پروژه یا اثر مادر؛ نسخه‌ها و منابع در همان کارت. داده‌های نمونه در این صفحه حذف شده‌اند. درصد نامعلوم به صفر تبدیل نمی‌شود.</p><div class="spec-stats"><div class="stat"><b>${fa(all.length)}</b><small>پروژه و اثر ثبت‌شده</small></div><div class="stat"><b>${fa(known.length)}</b><small>پیشرفت عددی</small></div><div class="stat"><b>${fa(all.length-known.length)}</b><small>درصد نامشخص</small></div><div class="stat"><b>${fa(all.filter(isMusic).length)}</b><small>موزیک</small></div></div></div></section>
  <section class="panel" style="padding:12px;margin:12px 0"><h3>توزیع وضعیت پروژه‌ها</h3>${counts.map(c=>`<div style="display:grid;grid-template-columns:100px 1fr 30px;gap:8px;align-items:center;margin-top:8px;font-size:12px"><span>${esc(c.v.name)}</span><div style="height:8px;background:#283044;border-radius:8px;overflow:hidden"><div style="height:100%;width:${all.length?100*c.n/all.length:0}%;background:${c.v.color}"></div></div><b>${fa(c.n)}</b></div>`).join('')}</section>
  <div class="toolbar" style="flex-wrap:wrap"><div class="field field--search"><label for="rgq">جست‌وجو</label><input id="rgq" class="input" placeholder="عنوان، نام قدیمی، وضعیت"></div><div class="field"><label for="rga">ایجنت / منبع</label><select class="input" id="rga"><option value="">همه</option><option value="chatgpt-family">ChatGPT + Work + Codex</option>${agents.map(a=>`<option value="${esc(a)}">${esc(a)}</option>`).join('')}</select></div><div class="field"><label for="rgs">نوع</label><select id="rgs" class="input"><option value="">همه</option><option value="music">موزیک</option><option value="other">غیرموزیک</option></select></div><div class="field"><label for="rgt">ترتیب</label><select id="rgt" class="input"><option value="updated">آخرین فعالیت</option><option value="created">تاریخ ثبت</option><option value="progress">درصد پیشرفت</option></select></div></div>
  <section class="panel" style="padding:12px;margin:12px 0;display:flex;gap:10px;flex-wrap:wrap;align-items:center"><label class="btn btn--small btn--solid">واردات گزارش خصوصی JSON<input type="file" id="rgimport" accept=".json,application/json" style="max-width:180px"></label><button class="btn btn--small btn--ghost" id="rgexport">پشتیبان پروژه‌ها</button><small>اطلاعات فقط در حافظه محلی همین مرورگر؛ همگام‌سازی سرور هنوز وجود ندارد.</small></section>
  <p id="rgcount" aria-live="polite"></p><div id="rgcards" style="display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,260px),1fr));gap:12px"></div></div>`;
  const paint=()=>{
    const q=$('#rgq').value.trim().toLowerCase(),a=$('#rga').value,t=$('#rgs').value,sort=$('#rgt').value;
    const list=all.filter(p=>(!q||[p.title,p.notes,...(p.aliases||[])].join(' ').toLowerCase().includes(q))&&(!a||(a==='chatgpt-family'?agentTags(p).some(v=>/^(chatgpt|gpt|work|codex)$/i.test(v)):agentTags(p).includes(a)))&&(!t||(t==='music')===isMusic(p)));
    const ts=p=>p.registryRecord&&p.createdAt?Date.parse(p.createdAt):0;
    list.sort(sort==='created'?(a,b)=>ts(b)-ts(a):sort==='progress'?(a,b)=>(b.progress??-1)-(a.progress??-1):byUpdated);
    $('#rgcount').textContent=fa(list.length)+' مورد';
    $('#rgcards').innerHTML=list.length?list.map(registryCard).join(''):'<p class="empty">موردی پیدا نشد.</p>';
    $$('#rgcards .registry-card').forEach((card,index)=>{const project=list[index];if(project?.specialtyId!=='music'||project?.kind!=='music')return;const actions=card.lastElementChild;if(!actions)return;const button=document.createElement('button');button.type='button';button.className='btn btn--small btn--solid';button.textContent='New Cover';button.addEventListener('click',()=>window.PortalCoverArtLab?.open(project.id));actions.prepend(button);});
    $$('#rgcards .registry-card').forEach((el,i)=>folders.mount(el,list[i]));
    list.filter(p=>p.screenshot).forEach(p=>loadShot(p.id));
    $$('[data-registry-cover]').forEach(btn=>btn.addEventListener('click',()=>{const url=registrySafeUrl(btn.dataset.registryCover);if(!url)return;const img=document.createElement('img');img.alt='کاور ثبت‌شده';img.referrerPolicy='no-referrer';img.style.cssText='width:100%;height:90px;object-fit:contain;background:#10121b;border-radius:8px';img.src=url;btn.replaceWith(img);},{once:true}));
  };
  if(selectedAgent&&[...$('#rga').options].some(o=>o.value===selectedAgent))$('#rga').value=selectedAgent;
  $('#rgq').addEventListener('input',paint);['#rga','#rgs','#rgt'].forEach(id=>$(id).addEventListener('change',paint));
  $('#rgimport').addEventListener('change',e=>registryImport(e.target.files[0]));
  $('#rgexport').addEventListener('click',()=>download('milad-registry-private-backup.json',JSON.stringify({schemaVersion:'milad-registry/1',projects:S.projects.filter(p=>!p.sample&&p.registryRecord)},null,2),'application/json'));
  paint();
}

  /* ----------------------------- V7 module surfaces ------------------------- */
  const V7_KEY = 'milad_v7_workspace_v1';
  let musicToolsOpen = false;
  let musicLibraryAll = false;
  let musicLibraryLimit = 10;
  let musicLibraryLayout = 'grid';
  let musicLibrarySearch = '';
  function v7State() { if (window.__PORTAL_PUBLIC_DEMO__ === true) return { missions: [], sara: 'IDLE', stop: false }; try { return JSON.parse(localStorage.getItem(V7_KEY)) || { missions: [], sara: 'IDLE', stop: false }; } catch (_) { return { missions: [], sara: 'IDLE', stop: false }; } }
  function saveV7(s) { if (window.__PORTAL_PUBLIC_DEMO__ === true) return; try { localStorage.setItem(V7_KEY, JSON.stringify(s)); } catch (_) {} }
  let V7_API_TOKEN = null;
  async function v7Fetch(path, options = {}) {
    const headers = { 'content-type': 'application/json', ...(options.headers || {}) };
    if (V7_API_TOKEN) headers.authorization = 'Bearer ' + V7_API_TOKEN;
    let res = await fetch(path, { ...options, headers });
    if (res.status === 401 && path !== '/api/v1/auth/session') {
      const login = await fetch('/api/v1/auth/session', { method: 'POST', headers: { 'content-type': 'application/json', 'X-Milad-Synthetic': '1' }, body: JSON.stringify({ purpose: 'automated-test' }) });
      if (!login.ok) throw Error('auth_unavailable');
      V7_API_TOKEN = (await login.json()).token;
      headers.authorization = 'Bearer ' + V7_API_TOKEN;
      res = await fetch(path, { ...options, headers });
    }
    if (!res.ok) { const data = await res.clone().json().catch(() => ({})); const e = Error(data.message || data.error || 'api_error'); e.status = res.status; e.data = data; throw e; }
    return res;
  }
  async function v7Api(path, options = {}) { const res = await v7Fetch(path, options); return res.json().catch(() => ({})); }
  function v7ProjectOptions() { return visibleProjects().filter(p => !p.sample).slice(0, 80).map(p => `<option value="${esc(p.id)}">${esc(p.title)}</option>`).join(''); }
  function v7Nav(active) { $$('[data-v7-nav]').forEach(a => a.classList.toggle('is-active', a.dataset.v7Nav === active)); }
  function v7Shell(title, kicker, desc, content, active, state='LOCAL / VERIFIED') {
    v7Nav(active); document.body.className = 'route-v7 ' + (S.settings.night ? 'night':'') + (!S.settings.motion?'reduced':'');
    $('#app').innerHTML = `<div class="v7-surface"><div class="v7-pagebar"><a class="btn btn--small btn--ghost" href="javascript:history.back()">${ICON.back} بازگشت</a><a class="btn btn--small btn--solid" href="#/dashboard">${ICON.home} داشبورد</a></div><section class="v7-hero"><div><div class="v7-kicker">${esc(kicker)}</div><h2>${esc(title)}</h2><p>${esc(desc)}</p></div>${state?`<span class="v7-state"><i class="v7-dot"></i>${esc(state)}</span>`:''}</section>${content}</div>`;
    if (active === 'music') {
      const projects = S.projects.filter(p => p.specialtyId === 'music' && p.kind === 'music' && (window.__PORTAL_PUBLIC_DEMO__ === true || !p.sample)).sort(byUpdated).slice(0,20);
      const host = $('.v7-surface');
      const tools = document.createElement('details'); tools.className = 'music-tools'; tools.open = musicToolsOpen;
      tools.innerHTML = '<summary><span>جزئیات استودیو</span><small>Astra · Cover Art Lab · Persian Music Intelligence</small></summary><div class="music-tools__body"></div>';
      tools.addEventListener('toggle', () => { musicToolsOpen = tools.open; }); host.append(tools);
      const toolBody = $('.music-tools__body', tools);
      const container = document.createElement('div'); container.innerHTML = audioIntelMarkup(projects);
      const panel = container.firstElementChild; if (panel) toolBody.append(panel);
      const audioHeader = $('.audio-intel__head', toolBody);
      if (audioHeader && projects.length) {
        const coverEntry = document.createElement('button');
        coverEntry.type = 'button'; coverEntry.className = 'btn btn--small btn--solid';
        coverEntry.dataset.coverOpen = musicAudioIntel.projectId || projects[0].id;
        coverEntry.textContent = 'New Cover / کاور تازه'; audioHeader.append(coverEntry);
      }
      if (window.PortalCoverArtLab) {
        const coverContainer = document.createElement('div'); coverContainer.innerHTML = window.PortalCoverArtLab.render(projects);
        const coverPanel = coverContainer.firstElementChild; if (coverPanel) toolBody.append(coverPanel);
        window.PortalCoverArtLab.bind(projects, { v7Api, v7Fetch, ensureCanonicalMusicProject, download, renderMusic: () => renderV7Studio('music') });
      }
      $$('.music-card').forEach(card => {
        const project = projectById(card.dataset.musicCard); if (!project) return;
        const actions = document.createElement('div'); actions.className = 'music-card__actions audio-intel__card-actions';
        const coverButton = document.createElement('button'); coverButton.type = 'button';
        coverButton.className = 'btn btn--small btn--solid'; coverButton.dataset.coverOpen = project.id;
        coverButton.textContent = 'New Cover / کاور تازه'; actions.append(coverButton);
        const versions = (project.versions || []).filter(v => v && v.id);
        (versions.length ? versions : [{ id: '', title: 'انتخاب فایل صوتی' }]).forEach(version => {
          const button = document.createElement('button'); button.type = 'button'; button.className = 'btn btn--small btn--ghost';
          button.textContent = version.id ? `تحلیل نسخه با Astra · ${version.title || version.id}` : 'انتخاب فایل برای تحلیل Astra';
          button.dataset.astraProject = project.id; button.dataset.astraVersion = version.id; actions.append(button);
        });
        card.querySelector('.music-card__body')?.append(actions);
      });
      $$('[data-astra-project]').forEach(button => button.addEventListener('click', () => {
        musicAudioIntel.projectId = button.dataset.astraProject; musicAudioIntel.audioVersionId = button.dataset.astraVersion;
        musicAudioIntel.asset = null; musicAudioIntel.analysis = null; musicAudioIntel.historyLoadedFor = '';
        renderV7Studio('music'); $('#astraAudioPanel')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }));
      $$('[data-cover-open]', host).forEach(button => button.addEventListener('click', () => window.PortalCoverArtLab?.open(button.dataset.coverOpen)));
      wireAudioIntel(projects);
      window.PortalPimi?.mount(projects, toolBody, { api: v7Api, ensureCanonicalMusicProject, download });
    }
  }
  function v7Card(title, body, cls='') { return `<article class="v7-card ${cls}"><h3>${esc(title)}</h3>${body}</article>`; }
  function missionRows() { const s=v7State(); return s.missions.length ? s.missions.slice().reverse().map(m=>`<div class="v7-row"><span><b>${esc(m.title)}</b><br><small>${esc(m.mode)} · ${esc(m.at)}</small></span><span class="v7-chip">${esc(m.status)}</span></div>`).join('') : '<div class="v7-empty">هنوز مأموریتی در صف محلی ثبت نشده است.</div>'; }
  function renderV7Missions() {
    v7Shell('صف مأموریت‌ها','MISSION BUILDER · CONTROL GATEWAY','مأموریت از پروژه و context انتخاب می‌شود، prompt مهندسی انگلیسی ساخته و ابتدا روی backend آماده می‌گردد. اجرای بیرونی فقط با receipt واقعی و authorization ممکن است.',`<div class="v7-grid"><section class="v7-card v7-card--wide"><h3>Mission Builder</h3><form class="v7-mission-form" id="v7MissionForm"><div class="v7-form"><input class="input" name="title" maxlength="160" required placeholder="هدف یا درخواست مشخص…"><select class="select" name="projectId"><option value="">بدون پروژه</option>${v7ProjectOptions()}</select></div><div class="v7-form"><select class="select" name="destinationAgent"><option value="manual">Manual fallback</option>${ASSIGNEES.map(a=>`<option value="${esc(a.id)}">${esc(a.name)}</option>`).join('')}</select><select class="select" name="skill"><option value="">Skill انتخاب نشده</option><option value="software-engineering">مهندسی نرم‌افزار</option><option value="sara-review">بازبینی سارا</option><option value="suno-production">ساخت سونو</option><option value="film-pipeline">گردش‌کار فیلم</option></select><select class="select" name="workflow"><option value="prepare_only">فقط آماده‌سازی</option><option value="manual_required">manual_required</option><option value="full_songcraft">full_songcraft</option><option value="production_only">production_only</option></select></div><div class="v7-form"><input class="input" name="referenceUrls" placeholder="Reference URLs با فاصله یا ویرگول…"><input class="input" type="file" name="attachments" multiple aria-label="فایل‌های انتخابی"></div><div class="v7-deliverables"><label><input type="checkbox" name="deliverables" value="analysis" checked> تحلیل</label><label><input type="checkbox" name="deliverables" value="roadmap"> roadmap</label><label><input type="checkbox" name="deliverables" value="preview"> preview</label><label><input type="checkbox" name="deliverables" value="implementation"> implementation</label><label><input type="checkbox" name="deliverables" value="result_report" checked> گزارش نتیجه</label></div><button class="btn btn--solid" type="submit">ساخت بسته و ثبت روی سرور</button></form><div id="v7ServerResult" class="v7-empty" style="margin-top:12px">در حال بررسی backend…</div><div class="v7-list" id="v7MissionList">${missionRows()}</div></section>${v7Card('وضعیت Gateway','<p id="v7GatewayStatus">سرور persistent و receipt واقعی در حال بررسی است.</p><div class="v7-actions"><button class="btn btn--small btn--ghost" id="v7CreateProject">ایجاد پروژهٔ synthetic</button><button class="btn btn--small btn--ghost" id="v7Stop">Emergency stop server</button><button class="btn btn--small btn--ghost" id="v7Export">Export local state</button></div>')}</div>`, 'missions', 'SERVER / RECEIPT REQUIRED');
    const status=$('#v7GatewayStatus'), result=$('#v7ServerResult');
    v7Api('/api/v1/health').then(h=>{status.textContent=`backend متصل است · revision ${fa(h.revision)} · emergency stop: ${h.emergencyStop?'فعال':'خاموش'}`; return v7Api('/api/v1/missions');}).then(data=>{const st=v7State();st.serverRevision=data.revision;st.serverMissions=data.missions;saveV7(st);}).catch(()=>{status.textContent='backend در دسترس نیست؛ این فرم بدون receipt سرور ثبت نمی‌کند.';});
    $('#v7MissionForm').addEventListener('submit',async e=>{e.preventDefault();const f=new FormData(e.target),files=[...(f.get('attachments')?.files||[])].map(x=>({name:x.name,size:x.size,type:x.type}));const title=String(f.get('title')).trim();const deliverables=f.getAll('deliverables');const urls=String(f.get('referenceUrls')||'').split(/[\s,]+/).map(x=>x.trim()).filter(Boolean).slice(0,20);const prompt=`Role: ${f.get('destinationAgent')}. Objective: ${title}. Workflow: ${f.get('workflow')}. Deliverables: ${deliverables.join(', ')||'result_report'}. Constraints: prepare only unless explicitly authorized.`;const payload={title,projectId:f.get('projectId')||null,destinationAgent:f.get('destinationAgent'),skill:f.get('skill'),workflow:f.get('workflow'),deliverables,attachments:files,referenceUrls:urls,engineeringPrompt:prompt,expectedRevision:v7State().serverRevision||0};result.textContent='در حال ساخت receipt سرور…';try{const data=await v7Api('/api/v1/missions',{method:'POST',headers:{'Idempotency-Key':'mission-'+crypto.randomUUID()},body:JSON.stringify(payload)});const st=v7State();st.serverRevision=data.revision;st.missions.push({id:data.mission.id,title:data.mission.title,mode:data.mission.workflow,status:data.mission.status,at:jdate(Date.now()),receiptId:data.receipt.id});saveV7(st);result.textContent=`ثبت شد: ${data.mission.id} · receipt ${data.receipt.id} · اجرای بیرونی انجام نشده است.`;$('#v7MissionList').innerHTML=missionRows();toast('مأموریت روی backend persistent ثبت شد.','ok');}catch(err){result.textContent=`ثبت متوقف شد: ${err.data?.error||err.message}`;toast('مأموریت روی سرور ثبت نشد.','warn');}});
    $('#v7CreateProject').addEventListener('click',async()=>{try{const data=await v7Api('/api/v1/projects',{method:'POST',headers:{'Idempotency-Key':'project-'+crypto.randomUUID()},body:JSON.stringify({title:'Synthetic V7 Vertical Slice',kind:'integration-test',specialtyId:'tech',status:'idea',expectedRevision:v7State().serverRevision||0})});const st=v7State();st.serverRevision=data.revision;saveV7(st);toast(`پروژه ثبت شد و receipt ${data.receipt.id} ساخته شد.`,'ok');renderV7Missions();}catch(err){toast('پروژه synthetic ثبت نشد: '+err.message,'warn');}});
    $('#v7Stop').addEventListener('click',async()=>{try{const data=await v7Api('/api/v1/gateway/emergency-stop',{method:'POST',headers:{'Idempotency-Key':'stop-'+crypto.randomUUID()},body:JSON.stringify({expectedRevision:(await v7Api('/api/v1/health')).revision})});result.textContent=`Emergency stop server فعال شد · receipt ${data.receipt.id}`;toast('توقف server-side فعال شد.','ok');}catch(err){toast('Emergency stop اجرا نشد: '+err.message,'warn');}});
    $('#v7Export').addEventListener('click',()=>download('milad-v7-local-state.json',JSON.stringify(v7State(),null,2),'application/json'));
  }
  function renderV7Sara() { const s=v7State(); v7Shell('میز سارا','SARA · PHASE 1','هستهٔ متنی و صف بازبینی آماده است. میکروفون و provider زنده عمداً غیرفعال و جدا از mock state نگه داشته شده‌اند.',`<div class="v7-grid"><section class="v7-card v7-card--wide"><h3>جلسهٔ متنی</h3><div class="v7-row"><span><b>وضعیت جلسه</b><br><small id="v7SaraState">${esc(s.sara)}</small></span><span class="v7-chip">MOCK EVENTS</span></div><div class="v7-actions"><button class="btn btn--small btn--solid" id="v7SaraStart">شروع mock session</button><button class="btn btn--small btn--ghost" id="v7SaraEnd">پایان جلسه</button></div><div class="v7-form"><input class="input" id="v7SaraText" placeholder="پیام متنی برای صف سارا…"><button class="btn btn--solid" id="v7SaraSend">ثبت</button></div></section>${v7Card('مرزهای Phase 1','<ul><li>متن: قابل ثبت در local queue</li><li>میکروفون: نیازمند permission و adapter واقعی</li><li>اتصال provider: BLOCKED تا backend/auth</li><li>اجرای متخصصان دیگر: فعال نشده</li></ul>','v7-blocked')}</div>`, 'sara', 'MOCK / NO LIVE PROVIDER'); const state=$('#v7SaraState'); $('#v7SaraStart').onclick=()=>{const x=v7State();x.sara='CONNECTING → THINKING';saveV7(x);state.textContent=x.sara;}; $('#v7SaraEnd').onclick=()=>{const x=v7State();x.sara='IDLE';saveV7(x);state.textContent=x.sara;}; $('#v7SaraSend').onclick=()=>{const i=$('#v7SaraText');if(i.value.trim()){toast('پیام در صف mock سارا ثبت شد؛ پاسخ زنده تولید نشده است.','ok');i.value='';}}; }
  function renderV7Catalog(kind='prompt-hub') {
    if(kind==='prompt-hub'&&!window.__PORTAL_PUBLIC_DEMO__){
      v7Shell('کتابخانهٔ پرامپت‌ها','PROMPT HUB','در هر پوشه عکس، ویدیو، لینک یا یادداشت ثبت کنید. متن پرامپت اختیاری است.',
        '<div class="v7-actions"><button class="btn btn--small btn--ghost" id="v7CatalogExport">دریافت فهرست نسخه‌ها</button></div>',
        kind,'ثبت خصوصی · بدون اجرای خودکار');
      mountReportLibrary($('.v7-surface'));
      $('#v7CatalogExport').onclick=()=>download('v7-catalog-receipt.json',JSON.stringify(folders.catalogReceipt(),null,2),'application/json');
      return;
    }
    const prompt=kind==='prompt-hub'; const items=prompt?['ایده و تحلیل','مهندسی نرم‌افزار','موسیقی فارسی','تصویر و ویدئو','مدیریت و اتوماسیون']:['FFmpeg · local','OpenMontage · unverified','Remotion / GSAP · candidate','Milad-Suno workflow · review','Sara native bridge · separate repo']; v7Shell(prompt?'کتابخانه Prompt Hub':'مرکز ابزارها و مهارت‌ها',prompt?'PROMPT HUB · READ-ONLY CATALOG':'TOOL CENTER · AUDIT',prompt?'پنج دستهٔ واقعی برای مرور و آماده‌سازی prompt؛ اجرای خودکار و نصب skill انجام نمی‌شود.':'کاتالوگ وضعیت ابزارهاست، نه ادعای نصب یا سلامت. هر مورد باید با host و receipt جداگانه بررسی شود.',`<div class="v7-grid"><section class="v7-card v7-card--wide"><h3>${prompt?'دسته‌های کاتالوگ':'فهرست audit اولیه'}</h3><div class="v7-list">${items.map((x,i)=>`<div class="v7-row"><span><b>${esc(x)}</b><br><small>${prompt?'read-only · revision pending':'status: unverified / manual_required'}</small></span><span class="v7-chip">${prompt?'CAT-'+(i+1):'AUDIT'}</span></div>`).join('')}</div></section>${v7Card('قانون اجرا','<p>محتوای واردشده untrusted است. هیچ script، skill یا plugin بدون review، scope و approval اجرا یا نصب نمی‌شود.</p><div class="v7-actions"><button class="btn btn--small btn--ghost" id="v7CatalogExport">Export catalog receipt</button></div>')}</div>`, prompt?'prompt-hub':'tools', prompt?'READ-ONLY / LOCAL':'AUDIT / UNVERIFIED'); $('#v7CatalogExport').onclick=()=>download('v7-catalog-receipt.json',JSON.stringify({kind,items,generatedAt:new Date().toISOString()},null,2),'application/json'); }
  function verifiedMusicAudio(version) {
    const e=version?.audioEvidence;
    return !!(version && version.id && registrySafeUrl(version.url) && e && e.status==='verified' && /^[a-f0-9]{64}$/i.test(e.sha256||'') && e.verifiedAt && Number.isFinite(Date.parse(e.verifiedAt)) && e.provenance && typeof e.provenance==='string' && e.mimeType && /^audio\//i.test(e.mimeType));
  }
  function selectedMusicVersion(project) { const id=project.selectedFinalVersionId||project.approvedVersionId||null; return (project.versions||[]).find(v=>v && v.id===id)||null; }
  function musicEvidenceGate(project, version) {
    return !!(version && project.approvedVersionId===version.id && verifiedMusicAudio(version) && project.coverEvidence?.status==='verified' && /^[a-f0-9]{64}$/i.test(project.coverEvidence.sha256||'') && project.lyricsApproval?.status==='approved' && project.lyricsApproval?.sha256 && project.settingsEvidence?.status==='verified' && project.settingsEvidence?.sha256 && project.settings);
  }
  function musicVersionOptions(project) { return `<option value="">انتخاب صریح نسخه…</option>${(project.versions||[]).filter(v=>v&&v.id).map(v=>`<option value="${esc(v.id)}" ${(project.selectedFinalVersionId||project.approvedVersionId)===v.id?'selected':''}>${esc(v.title||v.id)} · ${esc(v.id)}</option>`).join('')}`; }
  const musicAudioIntel = { projectId:'', audioVersionId:'', pendingAudioVersionId:'', mode:'direct_astra', capabilities:null, assets:[], analyses:[], plans:[], sourceFile:null, candidateFile:null, sourceUrl:'', candidateUrl:'', sourceLoaded:false, busy:false, notice:'در انتظار قابلیت‌های سرور؛ صدای خصوصی تا تأیید صریح بارگذاری نمی‌شود.', analysis:null, preserve:['هویت ملودیک','ریتم و گروو','رنگ صدای خواننده','متن فارسی، وزن و قافیه'], correctionMethod:'no_generation', stylePrompt:'', approvedLyrics:'', operation:null, plan:null, historyLoadedFor:'', storageConsent:null, providerConsents:{external:null,paid:null} };
  function audioStorageConsentBinding() {
    const file=musicAudioIntel.sourceFile, projectId=$('#audioProject')?.value||musicAudioIntel.projectId, audioVersionId=$('#audioVersion')?.value||musicAudioIntel.pendingAudioVersionId||musicAudioIntel.audioVersionId;
    if(!file||!projectId||!audioVersionId)return null;
    return {projectId,audioVersionId,filename:file.name,sizeBytes:file.size,lastModified:file.lastModified};
  }
  function audioProviderConsentBinding() {
    const asset=musicAudioIntel.asset, projectId=$('#audioProject')?.value||musicAudioIntel.projectId, maxCostUsd=Number($('#audioBudgetUsd')?.value);
    if(!asset||!projectId||!Number.isFinite(maxCostUsd)||maxCostUsd<0)return null;
    const segmentCount=Math.max(1,(asset.segments||[]).length);
    return {projectId,audioVersionId:asset.audioVersionId,assetId:asset.id,sourceSha256:asset.sourceSha256,budget:{inputTokens:Math.ceil((asset.durationSec||0)/60*1200)+segmentCount*512,outputTokens:segmentCount*4096,maxCostUsd}};
  }
  function audioConsentMatches(receipt,binding) {
    const at=Date.parse(receipt?.confirmedAt||'');
    return !!(receipt&&binding&&JSON.stringify(receipt.binding)===JSON.stringify(binding)&&Number.isFinite(at)&&Math.abs(Date.now()-at)<=5*60*1000);
  }
  function clearAudioConsents({storage=true,provider=true}={}) {
    if(storage){musicAudioIntel.storageConsent=null;const box=$('#audioStorageConsent');if(box)box.checked=false;}
    if(provider){musicAudioIntel.providerConsents={external:null,paid:null};['#audioExternalConsent','#audioPaidConsent'].forEach(id=>{const box=$(id);if(box)box.checked=false;});}
  }
  function recordAudioConsent(kind,checked) {
    if(kind==='storage'){
      if(!checked){musicAudioIntel.storageConsent=null;return;}
      const binding=audioStorageConsentBinding();if(!binding){$('#audioStorageConsent').checked=false;setAudioNotice('ابتدا همین فایل و audio version را انتخاب کنید؛ سپس رضایت ذخیره‌سازی را ثبت کنید.',true);return;}
      musicAudioIntel.storageConsent={binding,fileRef:musicAudioIntel.sourceFile,confirmedAt:new Date().toISOString()};return;
    }
    if(!checked){musicAudioIntel.providerConsents[kind]=null;return;}
    const binding=audioProviderConsentBinding();if(!binding){$(`#audio${kind==='external'?'External':'Paid'}Consent`).checked=false;setAudioNotice('برای ثبت رضایت ارسال/هزینه، ابتدا asset خصوصی و budget همین درخواست را انتخاب کنید.',true);return;}
    musicAudioIntel.providerConsents[kind]={binding,confirmedAt:new Date().toISOString()};
  }
  function audioStorageConsentValid() {
    const receipt=musicAudioIntel.storageConsent;return !!(receipt&&receipt.fileRef===musicAudioIntel.sourceFile&&audioConsentMatches(receipt,audioStorageConsentBinding()));
  }
  function audioTime(sec) { const s=Math.max(0,Math.floor(Number(sec)||0)); return `${String(Math.floor(s/3600)).padStart(2,'0')}:${String(Math.floor((s%3600)/60)).padStart(2,'0')}:${String(s%60).padStart(2,'0')}`; }
  function audioFindingRows(findings=[]) { return findings.length ? findings.map((f,i)=>`<button class="audio-intel__finding" type="button" data-audio-seek="${Number(f.startSec)||0}"><span class="v7-chip">${esc(f.severity)} · ${fa(Math.round((Number(f.confidence)||0)*100))}٪</span><b>${esc(audioTime(f.startSec))}–${esc(audioTime(f.endSec))} · ${esc(f.kind)}</b><span>${esc(f.text)}</span><small>شاهد: ${esc(f.evidence)}</small>${f.proposedCorrection?`<small>پیشنهاد: ${esc(f.proposedCorrection)}</small>`:''}</button>`).join('') : '<div class="v7-empty">تحلیل ذخیره‌شده‌ای وجود ندارد؛ در حالت mock نیز هیچ یافتهٔ شنیداری ساخته نمی‌شود.</div>'; }
  function audioIntelMarkup(projects) {
    const project = projects.find(p=>p.id===musicAudioIntel.projectId) || projects[0] || null;
    if (project && !musicAudioIntel.projectId) musicAudioIntel.projectId=project.id;
    const selectedProject = projects.find(p=>p.id===musicAudioIntel.projectId) || project;
    const versionChoices = (selectedProject?.versions||[]).filter(v=>v&&v.id).map(v=>`<option value="${esc(v.id)}" ${v.id===musicAudioIntel.audioVersionId?'selected':''}>${esc(v.title||v.id)} · ${esc(v.id)}${v.audioEvidence?.status==='verified'?' · شاهد موجود':' · تأییدنشده'}</option>`).join('');
    const caps = musicAudioIntel.capabilities; const directEnabled=!!caps?.astra?.executionEnabled; const sunoEnabled=!!caps?.sunoMcp?.schemaLoaded;
    const currentAnalysis = musicAudioIntel.analysis;
    const history = musicAudioIntel.analyses.slice(-6).reverse().map(a=>`<div class="audio-intel__history-row"><b>${esc(a.status||'unknown')}</b><span>${esc(a.audioVersionId||'—')} · ${esc((a.sourceSha256||'').slice(0,12))}</span><small>${esc(a.createdAt||'')}</small></div>`).join('') || '<div class="v7-empty">تاریخچهٔ تحلیل در Gateway خالی است.</div>';
    const plans = musicAudioIntel.plans.slice(-4).reverse().map(p=>`<div class="audio-intel__history-row"><b>${esc(p.plan?.workflow||'ASTRA SMART COVER')} · ${esc(p.plan?.mode||'')}</b><span>${esc(p.audioVersionId||'—')} · generation ${fa(p.generationRequestsUsed||0)}/${fa(p.maxGenerationRequests||1)}</span><small>manual_required · ${esc(p.createdAt||'')}</small></div>`).join('') || '<div class="v7-empty">برنامهٔ Smart Cover ثبت نشده است.</div>';
    const assetOptions = musicAudioIntel.assets.filter(a=>a.projectId===musicAudioIntel.projectId).map(a=>`<option value="${esc(a.id)}" ${a.id===musicAudioIntel.asset?.id?'selected':''}>${esc(a.audioVersionId)} · ${esc((a.sourceSha256||'').slice(0,12))} · ${fa(Math.round(a.durationSec||0))}s</option>`).join('');
    const findings = currentAnalysis?.findings || [];
    const options = [`<option value="direct_astra" ${musicAudioIntel.mode==='direct_astra'?'selected':''} ${!directEnabled?'disabled':''}>Direct Astra · ${directEnabled?'configured, untested':'blocked / no live authorization'}</option>`,`<option value="manual_work_codex" ${musicAudioIntel.mode==='manual_work_codex'?'selected':''}>Manual Work/Codex handoff · export only</option>`,`<option value="hybrid_astra_suno_dsp" ${musicAudioIntel.mode==='hybrid_astra_suno_dsp'?'selected':''} ${!sunoEnabled?'disabled':''}>Hybrid Astra + Suno MCP + DSP · ${sunoEnabled?'schema loaded':'blocked / no runtime schema'}</option>`,`<option value="mock" ${musicAudioIntel.mode==='mock'?'selected':''}>Mock · synthetic fixture only</option>`].join('');
    return `<section class="v7-card v7-card--wide audio-intel" id="astraAudioPanel"><div class="audio-intel__head"><div><div class="v7-kicker">ASTRA AUDIO INTELLIGENCE · MUSIC STUDIO</div><h3>تحلیل صوت و آماده‌سازی اصلاحی</h3><p>فایل اصلی در registry خصوصی و immutable می‌ماند. تحلیل transcript-only، API زنده و Suno dispatch به‌جای listening واقعی استفاده نمی‌شوند.</p></div><span class="v7-chip">${caps?.astra?.status==='configured_not_live_tested'?'CONFIGURED / NOT LIVE-TESTED':'MOCK · MANUAL · BLOCKED'}</span></div>
      <div class="audio-intel__form"><label>پروژهٔ canonical<select class="select" id="audioProject">${projects.map(p=>`<option value="${esc(p.id)}" ${p.id===musicAudioIntel.projectId?'selected':''}>${esc(p.title)} · ${esc(p.id)}</option>`).join('')||'<option value="">پروژه‌ای موجود نیست</option>'}</select></label><label>audio version ID<select class="select" id="audioVersion"><option value="">بارگذاری به‌صورت نسخهٔ جدید و تأییدنشده…</option>${versionChoices}</select></label></div>
      <div class="audio-intel__players"><div class="audio-intel__player"><b>A · اصل / مرجع</b><input class="input" type="file" id="audioSourceFile" accept="audio/wav,audio/mpeg,audio/flac,audio/ogg,audio/opus,audio/mp4,audio/webm,.wav,.mp3,.flac,.ogg,.opus,.m4a,.mp4,.webm"><audio id="audioSourcePlayer" controls preload="metadata" aria-label="پخش فایل اصلی"></audio></div><div class="audio-intel__player"><b>B · کاندید اصلاحی</b><input class="input" type="file" id="audioCandidateFile" accept="audio/wav,audio/mpeg,audio/flac,audio/ogg,audio/opus,audio/mp4,audio/webm,.wav,.mp3,.flac,.ogg,.opus,.m4a,.mp4,.webm"><audio id="audioCandidatePlayer" controls preload="metadata" aria-label="پخش کاندید؛ نسخهٔ جدید خودکار تأیید نمی‌شود"></audio></div></div>
      <div class="audio-intel__wave-wrap"><div class="audio-intel__wave-label"><b>Waveform / time markers</b><span id="audioCurrentTime">00:00:00</span></div><canvas id="audioWaveform" height="84" aria-label="نمای شکل موج فایل اصلی"></canvas><div class="audio-intel__markers" id="audioMarkers"><span>نشانگرها پس از تحلیل معتبر نمایش داده می‌شوند.</span></div></div>
      <div class="audio-intel__actions"><button class="btn btn--small btn--ghost" id="audioSyncA">پخش همگام A</button><button class="btn btn--small btn--ghost" id="audioSyncB">پخش همگام B</button><button class="btn btn--small btn--ghost" id="audioLoadAsset" ${!assetOptions?'disabled':''}>بارگذاری asset خصوصی انتخاب‌شده</button><button class="btn btn--small btn--solid" id="audioUpload" ${!selectedProject?'disabled':''}>ثبت اصل در registry خصوصی</button></div>
      <div class="audio-intel__form"><label>asset ثبت‌شده<select class="select" id="audioExistingAsset"><option value="">انتخاب asset خصوصی…</option>${assetOptions}</select></label><label>حالت اجرا<select class="select" id="audioMode">${options}</select></label></div>
      <label class="audio-intel__consent"><input type="checkbox" id="audioStorageConsent"> اجازهٔ ذخیرهٔ همین فایل انتخابی، نسخه و اندازهٔ آن را در registry خصوصی Portal دارم.</label>
      <div class="audio-intel__consent-pair"><label class="audio-intel__consent"><input type="checkbox" id="audioExternalConsent"> اجازهٔ انتقال همین asset/checksum به OpenAI برای تحلیل Astra را می‌دهم.</label><label class="audio-intel__consent"><input type="checkbox" id="audioPaidConsent"> هزینهٔ تخمینی همین budget/request را می‌پذیرم.</label></div><small>هر رضایت به شناسهٔ پروژه/نسخه، checksum و در درخواست Astra به سقف budget همان call گره می‌خورد؛ پس از ۵ دقیقه یا هر تغییر، باید دوباره تأیید شود.</small>
      <div class="audio-intel__form"><label>سقف تقریبی هزینهٔ کل (USD)<input class="input" type="number" min="0" step="0.01" id="audioBudgetUsd" value="0.50"></label><label>درخواست تحلیل<button class="btn btn--solid" id="audioRun" ${!musicAudioIntel.asset?'disabled':''}>Analyze selected version</button></label><small class="audio-intel__estimate" id="audioEstimate">${audioEstimateSummary(musicAudioIntel.asset,caps)}</small></div>
      <div class="audio-intel__notice" id="audioIntelNotice" role="status" aria-live="polite">${esc(musicAudioIntel.notice)}</div>
      <div class="audio-intel__results"><section><h4>Issues · timestamp / severity / confidence</h4><div class="audio-intel__findings" id="audioFindings">${audioFindingRows(findings)}</div></section><section><h4>بازبینی فارسی و هویت موسیقایی</h4><ul class="audio-intel__checks"><li>تلفظ، تکیهٔ هجا، دیکشن و انطباق با متن فارسی: نیازمند شنیدن/بازبینی؛ حدس خودکار ثبت نمی‌شود.</li><li>هویت، ملودی، ریتم، ساز، دستگاه و تغییرات مجاز باید با صدای واقعی و شاهد جدا شوند.</li></ul><div class="audio-intel__preserve">${['هویت ملودیک','ریتم و گروو','رنگ صدای خواننده','متن فارسی، وزن و قافیه','ساختار و بخش‌ها','عدم فریاد / وکال اضافه'].map(x=>`<label><input type="checkbox" data-audio-preserve="${esc(x)}" ${musicAudioIntel.preserve.includes(x)?'checked':''}>${esc(x)}</label>`).join('')}</div></section></div>
      <div class="audio-intel__results"><label>روش کمینهٔ اصلاح<select class="select" id="audioCorrectionMethod"><option value="no_generation" ${musicAudioIntel.correctionMethod==='no_generation'?'selected':''}>بدون تولید تازه</option><option value="local_processing" ${musicAudioIntel.correctionMethod==='local_processing'?'selected':''}>پردازش محلی / mastering</option><option value="replace_section" ${musicAudioIntel.correctionMethod==='replace_section'?'selected':''}>تعویض بخش موضعی · schema هنوز تأیید نشده</option><option value="full_cover" ${musicAudioIntel.correctionMethod==='full_cover'?'selected':''}>Full Cover · فقط آماده‌سازی</option></select></label><label>Style prompt انگلیسی (حداکثر ۹۹۹ نویسه)<textarea class="input" id="audioStylePrompt" maxlength="999" rows="3" placeholder="Original production direction; edit only confirmed defects.">${esc(musicAudioIntel.stylePrompt)}</textarea><small><span id="audioStyleCount">${fa(musicAudioIntel.stylePrompt.length)}</span> / 999</small></label><label>متن تأییدشدهٔ ترانه (برای حفظ عین متن/اعراب)<textarea class="input" id="audioApprovedLyrics" rows="4" placeholder="فقط متن تأییدشده را وارد یا بازبینی کنید.">${esc(musicAudioIntel.approvedLyrics)}</textarea></label></div>
      <div class="audio-intel__actions"><button class="btn btn--small btn--solid" id="audioPrepareCover" ${!currentAnalysis?'disabled':''}>آماده‌سازی ASTRA SMART COVER</button><button class="btn btn--small btn--ghost" id="audioExportMd" ${!currentAnalysis?'disabled':''}>Export Markdown</button><button class="btn btn--small btn--ghost" id="audioExportJson" ${!currentAnalysis?'disabled':''}>Export JSON</button><button class="btn btn--small btn--ghost" id="audioExportManual">Export handoff دستی</button></div>
      <div class="audio-intel__lineage"><section><h4>Analysis history · schema/version/checksum</h4><div id="audioHistory">${history}</div></section><section><h4>ASTRA SMART COVER · A–G</h4><div id="audioPlanStages">${musicAudioIntel.plan?`<pre>${esc(JSON.stringify(musicAudioIntel.plan.plan?.stages||[],null,2))}</pre>`:'<span>هنوز برنامه‌ای ثبت نشده است.</span>'}</div><div class="audio-intel__history">${plans}</div><p class="audio-intel__lock">Suno MCP runtime schema: ${sunoEnabled?'loaded, dispatch still approval-gated':'not connected'} · اجرای تولید/credit در این Portal غیرفعال است. پیش‌فرض ترجیحی v6.1 حفظ می‌شود؛ Standard/Max/slider capabilities تأیید نشده‌اند.</p></section></div>
      <div class="audio-intel__details"><span>Measured ≠ audible ≠ inferred ≠ uncertain.</span><span>۷۵٪ V7، progress دستی و پیشنهاد QA جدا می‌مانند.</span><span>ورژن جدید هیچ‌وقت خودکار نهایی/approved نمی‌شود.</span></div></section>`;
  }
  function setAudioNotice(text, bad=false) { musicAudioIntel.notice=text; const n=$('#audioIntelNotice'); if(n){n.textContent=text;n.classList.toggle('is-error',!!bad);} }
  function audioEstimateSummary(asset, caps=musicAudioIntel.capabilities) {
    if(!asset)return 'هزینه و مدت پس از ثبت فایل محاسبه می‌شوند؛ estimate مجوز پرداخت نیست.';
    const card=caps?.astra?.rateCard, segments=Math.max(1,(asset.segments||[]).length);
    if(!card?.rates)return 'هزینهٔ کل نامشخص است؛ rate card واجد تاریخ در دسترس نیست و اجرای provider مسدود می‌ماند.';
    const inputTokens=Math.ceil((asset.durationSec||0)/60*1200)+segments*512, outputTokens=segments*4096;
    const rates=inputTokens>card.rates.longContext.appliesWhenInputTokensExceed?card.rates.longContext:card.rates.shortContext;
    const inputUsd=Math.round(inputTokens*rates.inputUsdPerMillionTokens)/1_000_000, outputUsd=Math.round(outputTokens*rates.outputUsdPerMillionTokens)/1_000_000;
    const context=inputTokens>card.rates.longContext.appliesWhenInputTokensExceed?'long':'standard';
    return `برآورد نرخ ${esc(card.revision)} (${esc(card.effectiveFrom)}): ورودی ${fa(inputTokens)} token ≈ $${inputUsd.toFixed(6)}؛ سقف خروجی ${fa(outputTokens)} token ≈ $${outputUsd.toFixed(6)}؛ کل مدل ≈ $${(inputUsd+outputUsd).toFixed(6)} USD · ${context} context. نرخ‌تعدیل حساب، مالیات یا هزینهٔ اعلام‌نشده نامشخص است؛ مبلغ واقعی صورتحساب تضمین نیست و این برآورد به‌تنهایی رضایت هزینه نیست.`;
  }
  function collectAudioForm() { const p=$('#audioProject'),v=$('#audioVersion'),m=$('#audioMode'),method=$('#audioCorrectionMethod'),style=$('#audioStylePrompt'),lyrics=$('#audioApprovedLyrics'); if(p)musicAudioIntel.projectId=p.value;if(v&&v.value)musicAudioIntel.audioVersionId=v.value;if(m)musicAudioIntel.mode=m.value;if(method)musicAudioIntel.correctionMethod=method.value;if(style)musicAudioIntel.stylePrompt=style.value;if(lyrics)musicAudioIntel.approvedLyrics=lyrics.value;musicAudioIntel.preserve=$$('[data-audio-preserve]').filter(x=>x.checked).map(x=>x.dataset.audioPreserve); }
  async function ensureCanonicalMusicProject(project) { const list=await v7Api('/api/v1/projects'); musicAudioIntel.serverRevision=list.revision; const existing=(list.projects||[]).find(x=>x.id===project.id); if(existing){if(existing.kind!=='music')throw Error('project_kind_mismatch');return existing;} const created=await v7Api('/api/v1/projects',{method:'POST',headers:{'Idempotency-Key':'music-project-'+crypto.randomUUID()},body:JSON.stringify({id:project.id,title:project.title,kind:'music',specialtyId:'music',status:project.status||'idea',expectedRevision:list.revision})}); musicAudioIntel.serverRevision=created.revision; return created.project; }
  async function drawAudioWave(file) { const canvas=$('#audioWaveform'); if(!canvas)return; const ctx=canvas.getContext('2d'); if(!ctx)return; canvas.width=Math.max(320,Math.floor(canvas.clientWidth*(devicePixelRatio||1))); canvas.height=Math.floor(84*(devicePixelRatio||1)); ctx.clearRect(0,0,canvas.width,canvas.height); ctx.fillStyle='rgba(54,143,224,.18)'; ctx.fillRect(0,0,canvas.width,canvas.height); if(!file){ctx.fillStyle='#9eb4c8';ctx.font='12px sans-serif';ctx.fillText('فایل اصل را برای waveform انتخاب کنید',12,46);return;} if(file.size>30*1024*1024){ctx.fillStyle='#d9b76a';ctx.font='12px sans-serif';ctx.fillText('فایل برای پخش موجود است؛ waveform محلی برای جلوگیری از مصرف حافظه محدود شد.',12,46);return;} let ac; try { const Ctx=window.AudioContext||window.webkitAudioContext;if(!Ctx)throw Error('AudioContext unavailable');ac=new Ctx();const decoded=await ac.decodeAudioData(await file.arrayBuffer());const data=decoded.getChannelData(0),bins=Math.min(1600,Math.floor(canvas.width/2)),step=Math.max(1,Math.floor(data.length/bins)),mid=canvas.height/2;const grad=ctx.createLinearGradient(0,0,canvas.width,0);grad.addColorStop(0,'#368fe0');grad.addColorStop(.55,'#23b9c1');grad.addColorStop(1,'#13b88d');ctx.fillStyle=grad;for(let i=0;i<bins;i++){let lo=1,hi=-1;for(let j=0;j<step&&i*step+j<data.length;j++){const x=data[i*step+j];if(x<lo)lo=x;if(x>hi)hi=x;}const h=Math.max(1,(hi-lo)*canvas.height*.46);ctx.fillRect(i*canvas.width/bins,mid-h/2,Math.max(1,canvas.width/bins-1),h);}$('#audioCurrentTime').textContent=audioTime(decoded.duration);}catch(_){ctx.fillStyle='#d9b76a';ctx.font='12px sans-serif';ctx.fillText('Waveform decode در این قالب/مرورگر در دسترس نیست؛ فایل اصلی دست‌نخورده باقی است.',12,46);}finally{if(ac)await ac.close().catch(()=>{});} }
  async function loadAudioAsset(asset) { if(!asset)return; try { if(musicAudioIntel.asset?.id!==asset.id)clearAudioConsents({storage:false,provider:true});const response=await v7Fetch(`/api/v1/music/audio/assets/${encodeURIComponent(asset.id)}/content`);const blob=await response.blob();if(musicAudioIntel.sourceUrl&&musicAudioIntel.sourceUrl.startsWith('blob:'))URL.revokeObjectURL(musicAudioIntel.sourceUrl);musicAudioIntel.sourceUrl=URL.createObjectURL(blob);musicAudioIntel.sourceFile=new File([blob],asset.filename||'private-audio.bin',{type:asset.mimeType||blob.type});musicAudioIntel.asset=asset;musicAudioIntel.audioVersionId=asset.audioVersionId;musicAudioIntel.pendingAudioVersionId='';const audio=$('#audioSourcePlayer');if(audio){audio.src=musicAudioIntel.sourceUrl;audio.load();}await drawAudioWave(musicAudioIntel.sourceFile);setAudioNotice(`اصل خصوصی از Gateway بارگیری شد · SHA-256 ${asset.sourceSha256} · نسخه ${asset.audioVersionId}. فایل immutable است؛ رضایت provider باید جداگانه برای همین checksum ثبت شود.`);}catch(e){setAudioNotice(`بارگیری asset خصوصی انجام نشد: ${e.data?.error||e.message}`,true);} }
  function audioManualPackage(project, asset) { return { schemaVersion:'milad-astra-manual-handoff/1', status:'manual_required', projectId:project?.id||null, projectTitle:project?.title||null, audioVersionId:musicAudioIntel.audioVersionId||null, audioAssetId:asset?.id||null, sourceSha256:asset?.sourceSha256||null, durationSec:asset?.durationSec||null, mediaIncluded:false, privateReferenceNotice:'بسته فقط ارجاع خصوصی و checksum دارد؛ فایل صوتی ضمیمه نشده است. هر انتقال به Work/Codex نیازمند ابزار رسمی و مجوز جداگانه است.', workflow:project?.workflow||'production_only', question:'Analyze the attached audio using native audio understanding. Separate measured observations, audible findings, inferred causes, and uncertainties. Do not invent exact BPM, key, Iranian dastgah, instruments, or measurements. Return timestamped evidence and proposed corrections.', preserve:musicAudioIntel.preserve, approvedLyrics:musicAudioIntel.approvedLyrics, originalStylePrompt:musicAudioIntel.stylePrompt, generationBudget:{maxRequests:1,used:0}, createdAt:new Date().toISOString() }; }
  function downloadAudioReport(kind) { const project=projectById(musicAudioIntel.projectId),analysis=musicAudioIntel.analysis,asset=musicAudioIntel.asset;if(!analysis)return;const report={schemaVersion:analysis.schemaVersion||'milad-astra-audio/1',status:analysis.status,provider:analysis.provider,modelId:analysis.modelId,projectId:analysis.projectId,audioVersionId:analysis.audioVersionId,assetId:analysis.assetId,sourceSha256:analysis.sourceSha256,createdAt:analysis.createdAt,summary:analysis.summary,measurements:analysis.measurements||[],findings:analysis.findings||[],nativeListening:analysis.nativeListening===true,operationId:analysis.operationId};if(kind==='json')download(`audio-analysis-${analysis.audioVersionId}.json`,JSON.stringify(report,null,2),'application/json');else download(`audio-analysis-${analysis.audioVersionId}.md`,[`# تحلیل صوت ${project?.title||''}`,``,`- وضعیت: ${analysis.status}`,`- منبع: ${analysis.provider||'نامشخص'} / ${analysis.modelId||'نامشخص'}`,`- native listening: ${analysis.nativeListening===true?'verified':'انجام نشده / mock'}`,`- Project: ${analysis.projectId}`,`- Audio version: ${analysis.audioVersionId}`,`- SHA-256: ${analysis.sourceSha256}`,`- Schema: ${analysis.schemaVersion}`,``,`## خلاصه`,``,analysis.summary||'—',``,`## Measurements`,``,...(report.measurements.map(m=>`- ${m.name}: ${m.value} ${m.unit} · ${m.method}`)),``,`## Findings`,``,...(report.findings.map(f=>`- ${audioTime(f.startSec)}–${audioTime(f.endSec)} · ${f.severity} · confidence ${f.confidence} · ${f.kind}: ${f.text}\n  - Evidence: ${f.evidence}\n  - Correction: ${f.proposedCorrection||'—'}`)),``,`## منابع و محدودیت`,``,`فایل اصل immutable است. گزارش تنها یافته‌های ثبت‌شده را بازتاب می‌دهد.`].join('\n'),'text/markdown'); }
  function wireAudioIntel(projects) {
    const projectSelect=$('#audioProject'),versionSelect=$('#audioVersion'); if(projectSelect)projectSelect.addEventListener('change',()=>{collectAudioForm();clearAudioConsents();musicAudioIntel.audioVersionId='';musicAudioIntel.pendingAudioVersionId='';musicAudioIntel.asset=null;musicAudioIntel.analysis=null;musicAudioIntel.historyLoadedFor='';renderV7Studio('music');});
    if(versionSelect)versionSelect.addEventListener('change',()=>{clearAudioConsents();musicAudioIntel.audioVersionId=versionSelect.value;musicAudioIntel.pendingAudioVersionId=versionSelect.value?'':(musicAudioIntel.sourceFile?`audv_${crypto.randomUUID().replaceAll('-','')}`:'');musicAudioIntel.analysis=null;if(musicAudioIntel.asset&&musicAudioIntel.asset.audioVersionId!==versionSelect.value){musicAudioIntel.asset=null;$('#audioExistingAsset').value='';$('#audioRun').disabled=true;}});
    const modeSelect=$('#audioMode');if(modeSelect)modeSelect.addEventListener('change',()=>{clearAudioConsents({storage:false,provider:true});musicAudioIntel.mode=modeSelect.value;});
    $('#audioStorageConsent')?.addEventListener('change',e=>recordAudioConsent('storage',e.target.checked));
    $('#audioExternalConsent')?.addEventListener('change',e=>recordAudioConsent('external',e.target.checked));
    $('#audioPaidConsent')?.addEventListener('change',e=>recordAudioConsent('paid',e.target.checked));
    $('#audioBudgetUsd')?.addEventListener('input',()=>clearAudioConsents({storage:false,provider:true}));
    if(modeSelect&&!$('#audioFixtureConsent')){const label=document.createElement('label');label.className='audio-intel__consent';const checkbox=document.createElement('input');checkbox.type='checkbox';checkbox.id='audioFixtureConsent';label.append(checkbox,document.createTextNode('فقط برای mock تأیید می‌کنم که فایل synthetic fixture است؛ هیچ تحلیل شنیداری انجام نمی‌شود.'));modeSelect.closest('.audio-intel__form')?.after(label);}
    const methodSelect=$('#audioCorrectionMethod');if(methodSelect)methodSelect.addEventListener('change',()=>musicAudioIntel.correctionMethod=methodSelect.value);
    const style=$('#audioStylePrompt');if(style)style.addEventListener('input',()=>{musicAudioIntel.stylePrompt=style.value;const n=$('#audioStyleCount');if(n)n.textContent=fa(style.value.length);});
    const lyrics=$('#audioApprovedLyrics');if(lyrics)lyrics.addEventListener('input',()=>musicAudioIntel.approvedLyrics=lyrics.value);
    $$('[data-audio-preserve]').forEach(x=>x.addEventListener('change',()=>{musicAudioIntel.preserve=$$('[data-audio-preserve]').filter(y=>y.checked).map(y=>y.dataset.audioPreserve);}));
    const fileInput=$('#audioSourceFile');if(fileInput)fileInput.addEventListener('change',async()=>{const f=fileInput.files?.[0];clearAudioConsents();if(!f)return;if(musicAudioIntel.sourceUrl.startsWith('blob:'))URL.revokeObjectURL(musicAudioIntel.sourceUrl);musicAudioIntel.sourceFile=f;musicAudioIntel.pendingAudioVersionId=$('#audioVersion')?.value?'':`audv_${crypto.randomUUID().replaceAll('-','')}`;musicAudioIntel.sourceUrl=URL.createObjectURL(f);musicAudioIntel.asset=null;$('#audioExistingAsset').value='';$('#audioRun').disabled=true;const audio=$('#audioSourcePlayer');audio.src=musicAudioIntel.sourceUrl;audio.load();await drawAudioWave(f);setAudioNotice(`فایل فقط در مرورگر انتخاب شد (${fa(f.size)} بایت). ثبت آن نیازمند رضایت تازه برای همین فایل، نسخه و اندازه است.`);});
    const candidateInput=$('#audioCandidateFile');if(candidateInput)candidateInput.addEventListener('change',()=>{const f=candidateInput.files?.[0];if(!f)return;if(musicAudioIntel.candidateUrl.startsWith('blob:'))URL.revokeObjectURL(musicAudioIntel.candidateUrl);musicAudioIntel.candidateFile=f;musicAudioIntel.candidateUrl=URL.createObjectURL(f);const audio=$('#audioCandidatePlayer');audio.src=musicAudioIntel.candidateUrl;audio.load();setAudioNotice('کاندید فقط برای A/B محلی بارگذاری شد؛ خودکار ثبت، تأیید یا نهایی نمی‌شود.');});
    const source=$('#audioSourcePlayer'),candidate=$('#audioCandidatePlayer');
    if(source&&musicAudioIntel.sourceUrl)source.src=musicAudioIntel.sourceUrl;if(candidate&&musicAudioIntel.candidateUrl)candidate.src=musicAudioIntel.candidateUrl;
    function playTrack(track){const active=track==='A'?source:candidate,other=track==='A'?candidate:source;if(!active||!active.src)return;const t=active.currentTime||0;if(other&&other.src){other.pause();other.currentTime=t;}active.play().catch(()=>setAudioNotice('پخش نیازمند تعامل کاربر یا قالب پشتیبانی‌شده است.',true));}
    $('#audioSyncA')?.addEventListener('click',()=>playTrack('A'));$('#audioSyncB')?.addEventListener('click',()=>playTrack('B'));
    source?.addEventListener('timeupdate',()=>{const t=$('#audioCurrentTime');if(t)t.textContent=audioTime(source.currentTime);if(!source.paused&&candidate?.src){candidate.pause();candidate.currentTime=source.currentTime;}});
    candidate?.addEventListener('timeupdate',()=>{if(!candidate.paused&&source?.src){source.pause();source.currentTime=candidate.currentTime;}const t=$('#audioCurrentTime');if(t)t.textContent=audioTime(candidate.currentTime);});
    $('#audioWaveform')?.addEventListener('click',e=>{const canvas=e.currentTarget,rect=canvas.getBoundingClientRect(),ratio=Math.max(0,Math.min(1,(e.clientX-rect.left)/rect.width)),audio=source;if(audio&&Number.isFinite(audio.duration)&&audio.duration>0)audio.currentTime=ratio*audio.duration;});
    $('#audioExistingAsset')?.addEventListener('change',()=>{clearAudioConsents({storage:false,provider:true});musicAudioIntel.asset=musicAudioIntel.assets.find(a=>a.id===$('#audioExistingAsset').value)||null;if(musicAudioIntel.asset){musicAudioIntel.audioVersionId=musicAudioIntel.asset.audioVersionId;musicAudioIntel.analysis=null;setAudioNotice(`Asset انتخاب شد · ${musicAudioIntel.asset.sourceSha256.slice(0,16)}… رضایت انتقال و هزینه را جداگانه برای همین checksum ثبت کنید.`);$('#audioRun').disabled=false;}else{$('#audioRun').disabled=true;}});
    $('#audioLoadAsset')?.addEventListener('click',()=>loadAudioAsset(musicAudioIntel.asset||musicAudioIntel.assets.find(a=>a.id===$('#audioExistingAsset').value)));
    $('#audioUpload')?.addEventListener('click',async()=>{
      collectAudioForm();const project=projectById(musicAudioIntel.projectId),file=musicAudioIntel.sourceFile;
      if(!project||!file)return setAudioNotice('پروژه و فایل اصل را انتخاب کنید.',true);
      if(!audioStorageConsentValid())return setAudioNotice('رضایت ذخیره‌سازی برای همین فایل/نسخه ثبت نشده یا منقضی شده است؛ دوباره تأیید کنید.',true);
      const storageConsent=musicAudioIntel.storageConsent,button=$('#audioUpload');button.disabled=true;setAudioNotice('در حال بررسی پروژهٔ canonical و ثبت فایل خصوصی…');
      try{
        await ensureCanonicalMusicProject(project);
        const audioVersionId=$('#audioVersion')?.value||musicAudioIntel.pendingAudioVersionId||musicAudioIntel.audioVersionId||`audv_${crypto.randomUUID().replaceAll('-','')}`;
        if(storageConsent.binding.projectId!==project.id||storageConsent.binding.audioVersionId!==audioVersionId)throw Error('storage_consent_binding_mismatch');
        const response=await v7Fetch('/api/v1/music/audio/assets',{method:'POST',headers:{'content-type':'application/octet-stream','Idempotency-Key':'audio-upload-'+crypto.randomUUID(),'X-Project-ID':project.id,'X-Audio-Version-ID':audioVersionId,'X-Expected-Revision':String(musicAudioIntel.serverRevision),'X-Audio-Local-Consent':'yes','X-Audio-Storage-Consent-Sha256':await digestHex(await file.arrayBuffer()),'X-Audio-Storage-Consent-At':storageConsent.confirmedAt,'X-Audio-Storage-Consent-Project-ID':storageConsent.binding.projectId,'X-Audio-Storage-Consent-Version-ID':storageConsent.binding.audioVersionId,'X-Audio-Storage-Consent-Filename':encodeURIComponent(file.name),'X-Audio-Storage-Consent-Size-Bytes':String(storageConsent.binding.sizeBytes),'X-Audio-Filename':encodeURIComponent(file.name),'X-Audio-Mime-Type':file.type||'application/octet-stream'},body:file});
        const data=await response.json();musicAudioIntel.asset=data.asset;musicAudioIntel.audioVersionId=audioVersionId;musicAudioIntel.pendingAudioVersionId='';musicAudioIntel.serverRevision=data.revision;clearAudioConsents();
        const p=projectById(project.id);if(p&&!p.versions.some(v=>v.id===audioVersionId)){p.versions.push({id:audioVersionId,title:`Audio source · ${file.name}`,audioAssetId:data.asset.id,audioEvidence:{status:'private_registry_stored',sha256:data.asset.sourceSha256,mimeType:data.asset.mimeType,provenance:'Portal private storage receipt; not provider verified'},createdAt:data.asset.createdAt});p.updatedAt=new Date().toISOString();save();}
        musicAudioIntel.historyLoadedFor='';setAudioNotice(`فایل در registry خصوصی ذخیره شد · ${data.asset.container} · ${fa(Math.round(data.asset.durationSec))}s · SHA-256 ${data.asset.sourceSha256}. هنوز Astra به آن گوش نداده است.`);renderV7Studio('music');
      }catch(err){setAudioNotice(`ثبت فایل متوقف شد: ${err.data?.error||err.message}`,true);}finally{const b=$('#audioUpload');if(b)b.disabled=false;}
    });
    $('#audioRun')?.addEventListener('click',async()=>{
      collectAudioForm();const project=projectById(musicAudioIntel.projectId),asset=musicAudioIntel.asset;
      if(!project||!asset)return setAudioNotice('ابتدا فایل را در registry خصوصی ثبت یا از history بارگذاری کنید.',true);
      let providerBinding=null,externalReceipt=null,paidReceipt=null;
      if(musicAudioIntel.mode==='direct_astra'){
        if(!musicAudioIntel.capabilities?.astra?.executionEnabled)return setAudioNotice('Direct Astra مسدود است؛ credential اختصاصی server و live policy مجاز تنظیم نشده است.',true);
        providerBinding=audioProviderConsentBinding();externalReceipt=musicAudioIntel.providerConsents.external;paidReceipt=musicAudioIntel.providerConsents.paid;
        if(!$('#audioExternalConsent')?.checked||!$('#audioPaidConsent')?.checked||!audioConsentMatches(externalReceipt,providerBinding)||!audioConsentMatches(paidReceipt,providerBinding))return setAudioNotice('هر دو رضایت باید کمتر از ۵ دقیقهٔ پیش و برای همین checksum و budget ثبت شده باشند؛ تغییر فایل یا budget آن‌ها را باطل می‌کند.',true);
      }
      if(musicAudioIntel.mode==='mock'&&!$('#audioFixtureConsent')?.checked)return setAudioNotice('Mock فقط برای فایل synthetic fixture صریح مجاز است.',true);
      const button=$('#audioRun');button.disabled=true;setAudioNotice('در حال ثبت operation و receipt Gateway…');
      try{
        const list=await v7Api('/api/v1/projects');musicAudioIntel.serverRevision=list.revision;
        const body={projectId:project.id,audioVersionId:asset.audioVersionId,assetId:asset.id,mode:musicAudioIntel.mode,operationId:`audioop_${crypto.randomUUID().replaceAll('-','')}`,expectedRevision:list.revision,testFixture:musicAudioIntel.mode==='mock'&&$('#audioFixtureConsent')?.checked===true};
        if(musicAudioIntel.mode==='direct_astra'){
          body.modelId='gpt-6.3-astra';body.externalAudioConsent=true;body.paidCallConsent=true;body.consentVersion='audio-third-party/1';body.budget=providerBinding.budget;
          body.consentReceipt={version:'audio-third-party/1',projectId:providerBinding.projectId,audioVersionId:providerBinding.audioVersionId,assetId:providerBinding.assetId,sourceSha256:providerBinding.sourceSha256,budget:{...providerBinding.budget},externalConfirmedAt:externalReceipt.confirmedAt,paidConfirmedAt:paidReceipt.confirmedAt};
        }
        const data=await v7Api('/api/v1/music/audio/analyses',{method:'POST',headers:{'Idempotency-Key':'audio-analysis-'+crypto.randomUUID()},body:JSON.stringify(body)});
        musicAudioIntel.operation=data.operation;musicAudioIntel.analysis=data.analysis||null;musicAudioIntel.serverRevision=data.revision;musicAudioIntel.historyLoadedFor='';
        setAudioNotice(data.analysis?.status==='mock'?'Mock receipt ذخیره شد؛ هیچ audio listening یا music finding انجام نشده است.':data.operation?.status==='manual_required'?'Operation ثبت شد؛ dispatch خودکار Work/Codex وجود ندارد. بستهٔ دستی را export کنید.':data.operation?.status==='blocked_manual_required'?'Hybrid مسدود شد؛ Suno MCP runtime schema موجود نیست. هیچ provider فراخوانی نشد.':`وضعیت operation: ${data.operation?.status||'نامشخص'}`);renderV7Studio('music');
      }catch(err){setAudioNotice(`تحلیل/هندآف اجرا نشد: ${err.data?.error||err.message}`,true);}
      finally{clearAudioConsents({storage:false,provider:true});const n=$('#audioRun');if(n)n.disabled=!musicAudioIntel.asset;}
    });
    $('#audioPrepareCover')?.addEventListener('click',async()=>{collectAudioForm();const project=projectById(musicAudioIntel.projectId),analysis=musicAudioIntel.analysis;if(!project||!analysis)return setAudioNotice('ASTRA SMART COVER به analysis record همین نسخه نیاز دارد.',true);const b=$('#audioPrepareCover');b.disabled=true;try{const latest=await v7Api('/api/v1/projects');musicAudioIntel.serverRevision=latest.revision;const data=await v7Api('/api/v1/music/audio/smart-cover-plans',{method:'POST',headers:{'Idempotency-Key':'smart-cover-'+crypto.randomUUID()},body:JSON.stringify({projectId:project.id,audioVersionId:analysis.audioVersionId,analysisId:analysis.id,correctionMethod:musicAudioIntel.correctionMethod,preserve:musicAudioIntel.preserve,approvedLyrics:musicAudioIntel.approvedLyrics,stylePrompt:musicAudioIntel.stylePrompt,modelPreference:'v6.1',mode:project.workflow==='full_songcraft'?'full_songcraft':'production_only',expectedRevision:latest.revision})});musicAudioIntel.plan=data.plan;musicAudioIntel.serverRevision=data.revision;musicAudioIntel.historyLoadedFor='';setAudioNotice('ASTRA SMART COVER plan ثبت شد. مرحلهٔ تولید Suno در manual_required باقی می‌ماند؛ هیچ credit مصرف نشده است.');renderV7Studio('music');}catch(err){setAudioNotice(`آماده‌سازی Smart Cover متوقف شد: ${err.data?.error||err.message}`,true);}finally{const n=$('#audioPrepareCover');if(n)n.disabled=!musicAudioIntel.analysis;}});
    $('#audioExportMd')?.addEventListener('click',()=>downloadAudioReport('md'));$('#audioExportJson')?.addEventListener('click',()=>downloadAudioReport('json'));
    $('#audioExportManual')?.addEventListener('click',()=>{collectAudioForm();const pkg=audioManualPackage(projectById(musicAudioIntel.projectId),musicAudioIntel.asset);download(`ASTRA_MANUAL_HANDOFF_${pkg.audioVersionId||'draft'}.json`,JSON.stringify(pkg,null,2),'application/json');});
    $$('[data-audio-seek]').forEach(b=>b.addEventListener('click',()=>{if(source?.src){source.currentTime=Number(b.dataset.audioSeek)||0;source.play().catch(()=>{});}}));
    if(!musicAudioIntel.capabilities){v7Api('/api/v1/music/audio/capabilities').then(c=>{musicAudioIntel.capabilities=c;musicAudioIntel.notice=c.astra?.executionEnabled?'Astra credential و policy موجودند؛ اجرای زنده هنوز نیازمند consent و budget صریح است.':'Astra live provider پیکربندی نشده؛ گزینهٔ direct غیرفعال است.';renderV7Studio('music');}).catch(()=>{musicAudioIntel.notice='Gateway/audio capability در دسترس نیست؛ فایل بیرونی ارسال نمی‌شود.';});}
    if(musicAudioIntel.projectId&&musicAudioIntel.historyLoadedFor!==musicAudioIntel.projectId){const pid=musicAudioIntel.projectId;musicAudioIntel.historyLoadedFor=pid;Promise.all([v7Api(`/api/v1/music/audio/assets?projectId=${encodeURIComponent(pid)}`),v7Api(`/api/v1/music/audio/analyses?projectId=${encodeURIComponent(pid)}`)]).then(([a,h])=>{musicAudioIntel.assets=a.assets||[];musicAudioIntel.analyses=h.analyses||[];musicAudioIntel.plans=h.smartCoverPlans||[];musicAudioIntel.serverRevision=Math.max(musicAudioIntel.serverRevision||0,a.revision||0,h.revision||0);const project=projectById(pid),selected=project?.versions?.find(v=>v.id===musicAudioIntel.audioVersionId);if(!musicAudioIntel.asset&&selected?.audioAssetId)musicAudioIntel.asset=musicAudioIntel.assets.find(x=>x.id===selected.audioAssetId)||null;if(!musicAudioIntel.analysis&&musicAudioIntel.audioVersionId)musicAudioIntel.analysis=musicAudioIntel.analyses.find(x=>x.audioVersionId===musicAudioIntel.audioVersionId)||null;const plan=musicAudioIntel.plans.find(x=>x.audioVersionId===musicAudioIntel.audioVersionId);if(!musicAudioIntel.plan&&plan)musicAudioIntel.plan=plan;const route=location.hash.replace(/^#\/?/,'').split(/[/?]/)[0];if(route==='music')renderV7Studio('music');}).catch(()=>{musicAudioIntel.historyLoadedFor=pid;});}
  }
  function renderV7Studio(kind) {
    const bridgeLink=window.__PORTAL_PUBLIC_DEMO__?'':
      '<nav class="out-links out-portal-links" aria-label="آتلیهٔ موسیقی"><a class="btn btn--small btn--ghost" href="#/atelier">Gemini Studio v2 · موسیقی و موزیک‌ویدیو</a></nav>';
    const music = kind === 'music';
    if (!music) {
      v7Shell('استودیوی فیلم','FILM STUDIO · 9∶16','قاب‌های مرجع، تدوین صحنه‌ها و موسیقی را داخل پوشهٔ فیلم مدیریت کنید.',bridgeLink,'film','');
      return;
    }
    const musicRecords = S.projects.filter(p => p.specialtyId === 'music' && p.kind === 'music' && (window.__PORTAL_PUBLIC_DEMO__ === true || !p.sample)).sort(byUpdated);
    const projects = musicRecords;
    const approvedRecords = musicRecords.filter(p => { const v=(p.versions||[]).find(x=>x.id===p.approvedVersionId); return !!(v&&verifiedMusicAudio(v)); });
    const versionCount = musicRecords.reduce((n,p)=>n+(Array.isArray(p.versions)?p.versions.length:0),0);
    const featured = approvedRecords[0] || null;
    const featuredVersion = featured ? (featured.versions||[]).find(v=>v.id===featured.approvedVersionId) : null;
    const featuredCover = featured ? registrySafeUrl(featured.coverUrl || featuredVersion?.coverUrl) : '';
    const projectCards = projects.length ? projects.map(p => {
      const demoSample = window.__PORTAL_PUBLIC_DEMO__ === true && p.sample === true;
      const manual = Number.isFinite(p.manualProgress) ? p.manualProgress : 0;
      const version=selectedMusicVersion(p), cover=registrySafeUrl(p.coverUrl || version?.coverUrl), audioOK=verifiedMusicAudio(version), audioUrl=audioOK?registrySafeUrl(version.url):'';
      const evidenceGate=musicEvidenceGate(p,version), verified=evidenceGate?75:null, canApprove=audioOK&&!!p.selectedFinalVersionId;
      const approved=!!(p.approvedVersionId&&version&&p.approvedVersionId===version.id);
      const workflow=p.workflow==='production_only'?'فقط تولید':'ترانه‌پردازی و تولید';
      const versionCountLabel=demoSample?`${fa((p.versions||[]).length)} نسخهٔ ساختگی`:`${fa((p.versions||[]).length)} نسخه`;
      const progress=demoSample?'<div class="music-progress__unknown">دادهٔ نمونه؛ پیشرفت واقعی ثبت نشده</div>':`<div class="music-progress"><label>پیشرفت دستی <output data-progress-output="${esc(p.id)}">${fa(manual)}٪</output></label><div class="music-progress__rail"><input class="music-progress__range" type="range" min="0" max="100" value="${manual}" data-manual-progress="${esc(p.id)}" aria-label="پیشرفت دستی ${esc(p.title)}" aria-orientation="vertical"><div class="music-progress__track" aria-hidden="true"><i style="height:${manual}%"></i></div><output class="music-progress__number">${fa(manual)}٪</output></div></div>`;
      return `<article class="music-card ${demoSample?'music-card--demo':''}" data-music-card="${esc(p.id)}"><div class="music-card__art">${cover?`<img src="${esc(cover)}" alt="کاور ${esc(p.title)}" loading="lazy">`:`<span class="music-card__no-cover"><i class="ph ph-vinyl-record" aria-hidden="true"></i>بدون کاور</span>`}</div><div class="music-card__body"><div class="music-card__head"><div><a class="music-card__title" href="#/project/${encodeURIComponent(p.id)}">${esc(p.title)}</a><small>${versionCountLabel} · ${workflow}</small></div><span class="v7-chip ${demoSample?'music-card__demo-chip':''}">${demoSample?'نمونهٔ ساختگی':approved?'نسخهٔ انتخابی تأییدشده':'نیازمند بازبینی'}</span></div><div class="music-card__player">${audioOK?`<audio controls preload="none" src="${esc(audioUrl)}" aria-label="پخش نسخهٔ تأییدشدهٔ ${esc(p.title)}"></audio>`:`<span class="music-card__audio-empty">${demoSample?'فایل صوتی در نمونهٔ عمومی وجود ندارد':'فایل صوتی قابل‌اعتبارسنجی موجود نیست'}</span>`}</div>${progress}<details class="music-card__details"><summary>نسخه، شواهد و تأیید</summary><label class="music-version-label" for="musicVersion-${esc(p.id)}">انتخاب صریح نسخهٔ نهایی</label><select class="select" id="musicVersion-${esc(p.id)}" data-select-music-version="${esc(p.id)}">${musicVersionOptions(p)}</select><div class="music-card__meta"><span>نسخهٔ انتخابی: <b>${version?esc(version.id):'انتخاب نشده'}</b></span><span>شاهد صوتی: <b>${audioOK?'checksum / provenance تأیید شده':'تأیید نشده'}</b></span></div><div class="music-card__meta"><span>تکمیل دارای شواهد: <b>${verified==null?'نامشخص':fa(verified)+'٪'}</b></span><span>قاعدهٔ ۷۵٪: <b>${evidenceGate?'احراز شده':'شاهد کامل/نسخهٔ تأییدشده موجود نیست'}</b></span></div><button class="btn btn--small btn--ghost" type="button" data-approve-music="${esc(p.id)}" ${!approved&&!canApprove?'disabled title="ابتدا نسخه‌ای با audio evidence، checksum و provenance انتخاب کنید"':''}>${approved?'لغو تأیید نسخه':'تأیید نسخهٔ انتخابی'}</button></details></div></article>`;
    }).join('') : '<div class="v7-empty music-library__empty">هنوز پروژهٔ موسیقی واقعی ثبت نشده است؛ دادهٔ نمونه در فضای خصوصی نمایش داده نمی‌شود.</div>';
    const featuredPlayer = featured && featuredVersion ? `<div class="music-feature__track">${featuredCover?`<img src="${esc(featuredCover)}" alt="کاور تأییدشدهٔ ${esc(featured.title)}" loading="lazy">`:''}<div><b>${esc(featured.title)}</b><small>نسخهٔ انتخابی و تأییدشده · فایل صوتی دارای checksum</small><audio controls preload="none" src="${esc(registrySafeUrl(featuredVersion.url))}" aria-label="پخش آخرین نسخهٔ تأییدشده"></audio></div></div>` : `<div class="music-feature__empty"><b>هنوز نسخه‌ای تأیید نشده است.</b><small>${window.__PORTAL_PUBLIC_DEMO__===true?'این دموی عمومی فقط دادهٔ ساختگی دارد و فایل صوتی نمونه پخش نمی‌کند.':'برای نمایش در این قسمت، نسخهٔ نهایی را در پوشهٔ اثر تأیید کنید.'}</small></div>`;
    const libraryLink = musicLibraryAll ? '<a class="btn btn--small btn--ghost" href="#/music">آثار اخیر</a>' : '<a class="btn btn--small btn--ghost" href="#/music/all">نمایش همهٔ آثار</a>';
    v7Shell('استودیوی موسیقی','MUSIC STUDIO · LIBRARY','آثار، نسخه‌ها و تأیید نهایی',bridgeLink+`<div class="music-studio"><section class="music-spotlight"><div class="music-feature v7-card"><div class="music-feature__heading"><div><span class="v7-kicker">آخرین نسخهٔ تأییدشده</span><h3>پخش و مرور</h3></div><span class="v7-chip">${window.__PORTAL_PUBLIC_DEMO__===true?'دموی ساختگی':'REGISTRY'}</span></div>${featuredPlayer}</div><div class="music-metrics"><article class="v7-card"><b>${fa(musicRecords.length)}</b><span>${window.__PORTAL_PUBLIC_DEMO__===true?'رکورد نمونه':'پروژهٔ موسیقی'}</span></article><article class="v7-card"><b>${fa(versionCount)}</b><span>${window.__PORTAL_PUBLIC_DEMO__===true?'نسخهٔ نمونه':'نسخهٔ ثبت‌شده'}</span></article><article class="v7-card"><b>${fa(approvedRecords.length)}</b><span>نسخهٔ دارای تأیید و شاهد</span></article></div></section><details class="v7-card music-intake"><summary><b>پروژهٔ جدید</b><small>ایجاد فقط به‌صورت محلی/موقت در این محیط</small></summary><form id="musicProjectForm" class="v7-form"><input class="input" name="title" required maxlength="200" placeholder="عنوان اثر…"><select class="select" name="workflow"><option value="production_only">production-only</option><option value="full_songcraft">full-songcraft</option></select><button class="btn btn--solid" type="submit">ساخت intake</button></form><p class="v7-empty" id="musicIntakeResult">ساخت Suno، provider و dispatch بیرونی در این محیط فعال نیست.</p></details><section class="music-library"><div class="music-library__head"><div><h3>${musicLibraryAll?'همهٔ آثار موسیقی':'پروژه‌های اخیر موسیقی'}</h3><span id="musicResultCount" aria-live="polite">${fa(projects.length)} مورد</span></div><div class="music-library__head-actions"><span class="v7-chip">۷۵٪ فقط با شواهد کامل</span><button class="btn btn--small btn--solid music-intake__open" type="button" id="musicCreateProject">＋ ساخت موزیک جدید</button>${libraryLink}</div></div><div class="music-library__toolbar"><label>جست‌وجو<input class="input" id="musicSearch" type="search" value="${esc(musicLibrarySearch)}" placeholder="عنوان پروژه…"></label><label>تعداد اخیر<select class="select" id="musicRecentCount" ${musicLibraryAll?'disabled':''}><option value="10" ${musicLibraryLimit===10?'selected':''}>۱۰ اثر</option><option value="20" ${musicLibraryLimit===20?'selected':''}>۲۰ اثر</option></select></label><div class="music-library__view" role="group" aria-label="چیدمان کتابخانه"><button type="button" data-music-view="grid" aria-pressed="${musicLibraryLayout==='grid'}">شبکه</button><button type="button" data-music-view="list" aria-pressed="${musicLibraryLayout==='list'}">فهرست</button></div></div><div class="music-library__grid ${musicLibraryLayout==='list'?'is-list':''}" id="musicLibraryGrid">${projectCards}</div></section></div>`,'music','LOCAL REGISTRY / PROVIDER BLOCKED');
    $$('.music-card').forEach(card=>{const body=card.querySelector('.music-card__body'),details=card.querySelector('.music-card__details');if(!body||!details)return;const hidden=[...body.querySelectorAll('.music-version-label,select[data-select-music-version],.music-card__meta')];const approve=details.querySelector('[data-approve-music]');hidden.forEach(node=>details.append(node));if(approve)details.append(approve);});
    const libraryGrid=$('#musicLibraryGrid'), searchInput=$('#musicSearch'), recentSelect=$('#musicRecentCount'), resultCount=$('#musicResultCount');
    $('#musicCreateProject')?.addEventListener('click',()=>{const intake=$('.music-intake');if(!intake)return;intake.open=true;intake.scrollIntoView({behavior:S.settings.motion?'smooth':'auto',block:'center'});$('#musicProjectForm [name="title"]')?.focus({preventScroll:true});});
    if(searchInput)searchInput.addEventListener('input',()=>{musicLibrarySearch=searchInput.value;paintMusicLibrary();});
    if(recentSelect)recentSelect.addEventListener('change',()=>{musicLibraryLimit=Number(recentSelect.value)===20?20:10;paintMusicLibrary();});
    $$('[data-music-view]').forEach(button=>button.addEventListener('click',()=>{musicLibraryLayout=button.dataset.musicView==='list'?'list':'grid';libraryGrid?.classList.toggle('is-list',musicLibraryLayout==='list');$$('[data-music-view]').forEach(item=>item.setAttribute('aria-pressed',String(item===button)));}));
    function paintMusicLibrary(){if(!libraryGrid)return;const q=musicLibrarySearch.trim().toLocaleLowerCase();let shown=0;$$('.music-card',libraryGrid).forEach(card=>{const matches=!q||card.textContent.toLocaleLowerCase().includes(q);const within=musicLibraryAll||shown<musicLibraryLimit;card.hidden=!(matches&&within);if(matches&&within)shown+=1;});if(resultCount)resultCount.textContent=`${fa(shown)} مورد${window.__PORTAL_PUBLIC_DEMO__===true?' · دادهٔ ساختگی':''}`;}
    paintMusicLibrary();
    $$('.music-card').forEach(el=>folders.mount(el,projectById(el.dataset.musicCard)));
    if(!window.__PORTAL_PUBLIC_DEMO__){
      const b=document.createElement('button');b.className='btn btn--ghost btn--small';
      b.textContent='ضبط و مسترینگ';
      b.onclick=()=>{
        openModal(modalHead('صدای من و ایده‌های ملودی')+`<input type="search" class="input" placeholder="جست‌وجوی پروژه یا صدا" aria-label="جست‌وجوی پروژه یا صدا"><div class="reference-bank"></div>`,'folder-modal');
        const show=q=>{
          const host=$('.reference-bank');
          host.innerHTML=projects.map(p=>({p,files:folders.assets(p)})).filter(({p,files})=>[p.title,...files.map(v=>v.filename)].join(' ').toLowerCase().includes(q)).map(({p,files})=>`<button data-folder="${esc(p.id)}" class="btn btn--ghost">${esc(p.title)} · ${fa(files.length)} فایل</button>`).join('')||'ابتدا یک پروژهٔ موسیقی بسازید.';
        };
        show('');$('.folder-modal input').oninput=e=>show(e.target.value.toLowerCase());
      };
      $('#musicCreateProject')?.after(b);
    }
    if($('.music-studio')){
      const room=$('.music-studio').closest('.v7-surface');
      room.classList.add('sound-room');
      const hero=$('.v7-hero',room);
      hero.insertAdjacentHTML('afterbegin',`${studioHeadset()}${lightThreads()}`);
      $('.music-spotlight',room).prepend(hero);
    }
    folders.feature(projects);
    folders.routeBanner($('.music-library'));
    installMusicIntakeForm();
    $$('[data-select-music-version]').forEach(select=>select.addEventListener('change',()=>{const p=projectById(select.dataset.selectMusicVersion);if(!p)return;p.selectedFinalVersionId=select.value||null;p.updatedAt=new Date().toISOString();save();renderV7Studio('music');}));
    $$('[data-manual-progress]').forEach(input => { input.addEventListener('input', () => { const p=projectById(input.dataset.manualProgress); if(!p)return; p.manualProgress=Number(input.value); const o=$(`[data-progress-output="${input.dataset.manualProgress}"]`), bar=input.parentElement.querySelector('.music-progress__track i'); if(o)o.textContent=fa(p.manualProgress)+'٪'; if(bar)bar.style.height=p.manualProgress+'%'; const n=input.parentElement.querySelector('.music-progress__number'); if(n)n.textContent=fa(p.manualProgress)+'٪'; save(); }); input.addEventListener('change',()=>{const p=projectById(input.dataset.manualProgress);if(!p)return;p.updatedAt=new Date().toISOString();p.manualProgressHistory=Array.isArray(p.manualProgressHistory)?p.manualProgressHistory:[];p.manualProgressHistory.push({value:p.manualProgress,at:new Date().toISOString(),source:'manual'});save();folders.commit(p,'progress',{value:p.manualProgress}).catch(()=>toast('تغییر محلی است. ثبت سرور ناموفق بود.'));}); });
    $$('[data-approve-music]').forEach(b => b.addEventListener('click', () => { const p=projectById(b.dataset.approveMusic); if(!p)return; if(p.approvedVersionId){p.approvedVersionId=null;p.approved=false;} else { const v=selectedMusicVersion(p); if(!v||!p.selectedFinalVersionId||!verifiedMusicAudio(v)){toast('تأیید مسدود شد؛ ابتدا یک نسخهٔ مشخص با فایل صوتی واقعی و شواهد checksum/provenance انتخاب کنید.','warn');return;} p.approvedVersionId=v.id;p.approved=true;p.approvalEvidence={versionId:v.id,source:'explicit-user-selection',approvedAt:new Date().toISOString(),audioSha256:v.audioEvidence.sha256}; } p.updatedAt=new Date().toISOString(); save(); renderV7Studio('music'); toast(p.approved?'همین نسخهٔ انتخابی تأیید شد؛ تولید بیرونی انجام نشد.':'تأیید نسخه لغو شد.','ok'); }));
  }
  async function renderV7Connections(){
    const demo=window.__PORTAL_PUBLIC_DEMO__;
    v7Shell('اتصالات و هزینه‌ها','CONNECTIONS','وضعیت اتصال، سقف رزرو و رسیدهای سرویس‌های متنی',
      `<div id="serviceStatus" class="v7-grid" aria-live="polite">${demo?'در نسخهٔ نمایشی هیچ سرویسی فراخوانی نمی‌شود.':'بررسی دسترسی به سرور…'}</div>`,'connections',demo?'DEMO':'GATEWAY');
    if(demo)return;
    const target=$('#serviceStatus');
    try{
      const data=await v7Api('/api/v1/studio');
      if(!target.isConnected)return;
      const ledger=data.entries.filter(v=>v.reservation);
      const usd=amount=>Number.isSafeInteger(amount)?(amount/1e6).toFixed(6)+' USD':'نامشخص';
      const total=rows=>usd(rows.reduce((sum,v)=>sum+v.reservation.estimate,0));
      target.innerHTML=v7Card('سرور مشترک',`<p>اتصال برقرار است · نسخهٔ ${fa(data.revision)}</p>
        <p>${data.stopped?'توقف اضطراری فعال است.':'توقف اضطراری غیرفعال است.'}</p><a class="btn btn--ghost" href="#/missions">مدیریت مأموریت‌ها</a>`)+
        Object.entries(data.providers).map(([name,route])=>v7Card(name==='gpt'?'GPT':'Gemini',`<p>${esc(route.model||'مدلی تنظیم نشده')}</p>
        <p>${route.enabled?'آمادهٔ درخواست متنی با تأیید مالک':'ارسال خارجی غیرفعال'}</p>
        ${route.policy?`<p>تعرفهٔ ${esc(route.policy.revision)} · حداکثر هر درخواست ${usd(route.policy.estimate)}</p>`:''}
        <p>رزروهای این مسیر · ${total(ledger.filter(v=>v.provider===name))}</p>`)).join('')+
        v7Card('رزروهای متنی',`<p>مجموع رزروها · ${total(ledger)}</p><p>رزرو سقف هزینه است. مبلغ قطعی تا دریافت سند مالی نامشخص می‌ماند.</p>`)+
        v7Card('موسیقی و دستگاه‌ها','<p>تحویل Suno دستی است. وضعیت دستگاه‌ها در پوشهٔ همان پروژه بررسی می‌شود.</p>')+
        data.projects.filter(p=>ledger.some(v=>v.projectId===p.id)).map(p=>{
          const rows=ledger.filter(v=>v.projectId===p.id);
          return v7Card(p.title,`<p>${total(rows)}</p>`+rows.map(v=>`<p>${esc(v.provider)} · ${esc(v.reservation.revision)} · ${usd(v.reservation.estimate)} · ${v.usage?fa(v.usage.total)+' توکن':'نیازمند بررسی'}</p>`).join(''));
        }).join('');
    }catch{target.textContent='امکان دریافت وضعیت خصوصی وجود ندارد.'}
  }

  function newsStateLabel(value) {
    return ({ demo:'فقط نمونهٔ ساختگی', unavailable:'منبع مجاز متصل نیست', stale:'snapshot قدیمی', failed:'به‌روزرسانی ناموفق', partial:'snapshot ناقص', empty:'دادهٔ مجاز ثبت نشده', available:'snapshot موجود' })[value] || 'وضعیت نامشخص';
  }
  function newsItemHTML(item, index, categoryState='available') {
    if (!item) return `<article class="news-item news-item--empty" aria-label="جایگاه ${fa(index + 1)} خالی"><span class="news-item__type">بدون خبر</span><b>خبر مجاز در snapshot نیست</b><p>این جایگاه برای حفظ اندازهٔ یکنواخت دسته خالی مانده است.</p></article>`;
    const source = esc(item.source || 'منبع نامشخص');
    let published = 'زمان ثبت نشده';
    if (item.publishedAt && Number.isFinite(Date.parse(item.publishedAt))) {
      try { published = esc(new Intl.DateTimeFormat('fa-IR', { dateStyle: 'short', timeStyle: 'short', timeZone: item.timeZone || 'Asia/Tehran' }).format(new Date(item.publishedAt))); } catch (_) {}
    }
    const original = item.originalUrl ? registrySafeUrl(item.originalUrl) : '';
    const when=item.kickoff?new Intl.DateTimeFormat('fa-IR',{dateStyle:'short',timeStyle:'short',timeZone:item.timeZone}).format(new Date(item.kickoff))+' · '+item.timeZone:
      item.status==='postponed'?'به تعویق افتاد':item.status==='tbd'?'زمان اعلام نشده':'';
    const demo = item.itemType === 'synthetic-placeholder';
    return `<article class="news-item ${demo?'news-item--demo':''} news-item--${esc(categoryState)}"><span class="news-item__type">${demo?'نمونهٔ ساختگی':esc(newsStateLabel(categoryState))}</span><b>${esc(item.title || 'عنوان ثبت نشده')}</b><p>${esc(when?[item.competition,when].filter(Boolean).join(' · '):item.summary||'')}</p><footer><span>${source}</span><time>${published}</time></footer>${original ? `<a class="news-source-link" href="${esc(original)}" target="_blank" rel="noopener noreferrer">منبع اصلی</a>` : ''}</article>`;
  }

  function leagueHTML(category,detail){
    const l=category.league;
    const ranks=l.standings.map(t=>`<tr><td>${fa(t.rank)}</td><th scope="row">${esc(t.team)}</th><td>${fa(t.played)}</td><td>${fa(t.points)}</td></tr>`);
    const zone=l.source.timeZone;
    const games=l.results.map(r=>`<li><strong>${esc(r.home)} ${fa(r.homeGoals)} – ${fa(r.awayGoals)} ${esc(r.away)}</strong><time datetime="${esc(r.kickoff)}">${new Intl.DateTimeFormat('fa-IR',{dateStyle:'short',timeStyle:'short',timeZone:zone}).format(new Date(r.kickoff))} · ${esc(zone)}</time></li>`);
    const head=`<p>${esc(l.region)} · ${esc(l.season)} · ${({league:'لیگ',group:'گروهی',knockout:'حذفی'})[l.phase]}</p>`;
    return `<div class="league-data">${head}
      <div class="league-switch"><button type="button" aria-pressed="true" data-view="table">جدول</button><button type="button" aria-pressed="false" data-view="results">نتایج</button></div>
      <section data-list="table">${l.phase==='knockout'?'مرحلهٔ حذفی جدول رده‌بندی ندارد.':!ranks.length?'جدولی دریافت نشده است.':`<table><thead><tr><th>رتبه</th><th>تیم</th><th>بازی</th><th>امتیاز</th></tr></thead><tbody>${(detail?ranks:ranks.slice(0,3)).join('')}</tbody></table><small>${l.complete?'رتبه‌های رسمی منبع':'جدول ناقص'} · ${fa(ranks.length)} تیم</small>`}</section>
      <section data-list="results" hidden>${games.length?`<ol>${(detail?games:games.slice(0,3)).join('')}</ol>`:'نتیجه‌ای ثبت نشده است.'}</section>
      <a class="news-source-link" target="_blank" rel="noopener noreferrer" href="${esc(registrySafeUrl(l.source.originalUrl))}">${esc(l.source.source)}</a>
      </div>`;
  }

  function newsCategoryHTML(category, detail = false) {
    const slots = Array.isArray(category.items) ? category.items.slice(0, detail?undefined:3) : [];
    while (slots.length < 3) slots.push(null);
    const state = category.state || (slots.some(Boolean) ? 'available' : 'empty');
    const count = Array.isArray(category.items) ? category.items.length : 0;
    return `<section class="news-category news-category--${esc(state)} ${detail ? 'news-category--detail' : ''}" aria-labelledby="news-${esc(category.id)}"><header><div><span>${esc(category.kind || 'news')}</span><h3 id="news-${esc(category.id)}">${esc(category.name)}</h3></div>${detail ? `<span class="news-category__state">${esc(newsStateLabel(state))}</span>` : `<a href="#/news/${encodeURIComponent(category.id)}" aria-label="بازکردن دستهٔ ${esc(category.name)}">مشاهدهٔ دسته</a>`}</header>${category.league?leagueHTML(category,detail):`<div class="news-category__items">${slots.map((item, index) => newsItemHTML(item, index, state)).join('')}</div>`}<footer class="news-category__foot"><span>${esc(newsStateLabel(state))} · ${fa(count)} جایگاه پرشده</span><a href="#/news">همهٔ دسته‌ها</a></footer></section>`;
  }

  let newsRenderToken = 0;
  function renderV7News(categoryId = '') {
    const token = ++newsRenderToken;
    const title = categoryId ? 'جزئیات دستهٔ خبر' : 'مرکز خبرها';
    v7Shell(title, 'NEWS HUB · CANONICAL SNAPSHOT', '۱۵ دسته با سه جایگاه ثابت. منبع زنده و زمان‌بندی شبانه تا زمان تأیید منبع مجاز و زیرساخت سروری خاموش‌اند.', `<section class="news-hub"><div class="news-toolbar"><div><b id="newsSnapshotState" aria-live="polite">در حال خواندن snapshot…</b><small id="newsSnapshotMeta">درخواست فقط‌خواندنی؛ بدون دریافت از feed بیرونی</small></div><div><span id="newsScheduleState">هر شب ۲۳:۰۰ · Asia/Tehran · زمان‌بندی خاموش</span><button class="btn btn--small btn--ghost" id="newsRefresh" type="button">بازخوانی دستی</button>${categoryId ? '<a class="btn btn--small btn--solid" href="#/news">بازگشت به همهٔ دسته‌ها</a>' : ''}</div></div><div class="news-grid" id="newsGrid" aria-live="polite"><div class="v7-empty">در حال بارگذاری دسته‌ها…</div></div></section>`, 'news', 'SNAPSHOT / SCHEDULER OFF');
    const grid = $('#newsGrid'); const state = $('#newsSnapshotState'); const meta = $('#newsSnapshotMeta'); const schedule = $('#newsScheduleState'); const refresh = $('#newsRefresh');
    async function loadSnapshot(manual = false) {
      if (!grid || token !== newsRenderToken) return;
      if (manual) { refresh.disabled = true; refresh.textContent = 'در حال دریافت…'; }
      state.textContent = manual ? 'بازخوانی snapshot…' : 'در حال خواندن snapshot…';
      try {
        const snapshot = await v7Api('/api/v1/news/snapshot');
        if (token !== newsRenderToken) return;
        const selected = categoryId ? snapshot.categories.find((category) => category.id === categoryId) : null;
        if (categoryId && !selected) grid.innerHTML = '<div class="news-route-error" role="status"><b>این دسته در فهرست ثابت News Hub نیست.</b><a class="btn btn--small btn--solid" href="#/news">بازگشت به مرکز خبرها</a></div>';
        else grid.innerHTML = selected ? newsCategoryHTML(selected, true) : snapshot.categories.map((category) => newsCategoryHTML(category)).join('');
        for(const toggle of $$('.league-switch button',grid))toggle.onclick=()=>{
          const root=toggle.closest('.league-data');
          for(const tab of $$('[data-view]',root))tab.setAttribute('aria-pressed',String(tab===toggle));
          for(const part of $$('[data-list]',root))part.hidden=part.dataset.list!==toggle.dataset.view;
        };
        state.className = `news-snapshot-state news-snapshot-state--${esc(snapshot.state || 'unknown')}`;
        state.textContent = `${newsStateLabel(snapshot.state)} · ${snapshot.state === 'demo' ? 'خبر واقعی نمایش داده نمی‌شود' : snapshot.state === 'unavailable' ? 'خبر ساختگی ساخته نشده' : 'وضعیت snapshot'}`;
        const lastAt = snapshot.lastSuccessAt || snapshot.generatedAt;
        meta.textContent = lastAt ? `آخرین snapshot${snapshot.lastSuccessAt?' موفق':''}: ${new Intl.DateTimeFormat('fa-IR', { dateStyle: 'medium', timeStyle: 'short', timeZone: snapshot.schedule?.timeZone || 'Asia/Tehran' }).format(new Date(lastAt))} · ${snapshot.scope || 'scope نامشخص'}` : 'زمان آخرین snapshot موجود نیست';
        if (snapshot.schedule) schedule.textContent = `برنامهٔ طراحی‌شده: ${fa(snapshot.schedule.hour).padStart(2, '۰')}:${fa(snapshot.schedule.minute).padStart(2, '۰')} · ${esc(snapshot.schedule.timeZone)} · ${snapshot.schedule.enabled ? 'فعال' : 'خاموش'}`;
      } catch (error) {
        if (token !== newsRenderToken) return;
        state.textContent = 'snapshot در دسترس نیست';
        meta.textContent = 'اتصال به endpoint خبر انجام نشد؛ نمایش دادهٔ ساختگی یا خبر قدیمی ساخته نمی‌شود.';
        grid.innerHTML = '<div class="v7-empty">منبع خبر در این محیط موجود نیست. هر ۱۵ دسته خالی می‌مانند تا منبع مجاز متصل شود.</div>';
      } finally {
        if (refresh && manual) { refresh.disabled = false; refresh.textContent = 'بازخوانی دستی'; }
      }
    }
    refresh?.addEventListener('click', () => loadSnapshot(true));
    loadSnapshot(false);
  }

  // One sealed delivery per browser profile. Retrying preserves the exact
  // request bytes and key, even when the previous tab lost its receipt.
  async function pendingDelivery(mode,item){
    const open=indexedDB.open('milad-sara-outbox-1',1);
    open.onupgradeneeded=()=>open.result.createObjectStore('pending');
    const db=await new Promise((resolve,reject)=>{
      open.onsuccess=()=>resolve(open.result);
      open.onerror=()=>reject(open.error);
    });
    try{
      let record;
      if(mode==='save'){
        const key=await crypto.subtle.generateKey({name:'AES-GCM',length:256},false,['encrypt','decrypt']);
        const iv=crypto.getRandomValues(new Uint8Array(12));
        const cipher=await crypto.subtle.encrypt({name:'AES-GCM',iv},key,new TextEncoder().encode(item.body));
        record={key,iv,cipher,id:item.key};
      }
      const previous=await new Promise((resolve,reject)=>{
        const tx=db.transaction('pending','readwrite'),store=tx.objectStore('pending');
        const read=store.get('request');
        read.onsuccess=()=>{
          if(mode==='save'&&!read.result)store.add(record,'request');
          if(mode==='clear'&&read.result?.id===item.key)store.delete('request');
        };
        tx.oncomplete=()=>resolve(read.result);
        tx.onabort=()=>reject(tx.error);
      });
      if(!previous||mode==='clear')return null;
      const decoded=await crypto.subtle.decrypt({name:'AES-GCM',iv:previous.iv},previous.key,previous.cipher);
      return {key:previous.id,body:new TextDecoder().decode(decoded)};
    }finally{db.close()}
  }
  async function mountReportLibrary(root){
    const box=document.createElement('details');
    box.className='sara-control report-library';
    box.innerHTML=`<summary>گزارش‌های سارا</summary>
      <label>جست‌وجو در پروژه، متن و شناسه گزارش<input type="search" data-report-query></label>
      <label>پروژه<select data-report-project></select></label>
      <output role="status">در حال دریافت…</output><div data-report-rows></div>`;
    root.append(box);
    const notice=$('output',box),search=$('input',box),select=$('select',box),rows=$('[data-report-rows]',box);
    try{
      const data=await v7Api('/api/v1/sara',{cache:'no-store'});
      const titles=new Map(data.projects.map(p=>[p.id,p.title]));
      select.add(new Option('همه پروژه‌ها',''));
      for(const [id,title] of titles)select.add(new Option(title,id));
      function show(){
        const query=search.value.trim().toLocaleLowerCase();
        const matches=data.files.filter(f=>titles.has(f.projectId)&&(!select.value||select.value===f.projectId)&&
          [titles.get(f.projectId),f.body,f.operationId,f.id].some(t=>t.toLocaleLowerCase().includes(query))).reverse();
        notice.textContent=matches.length?fa(matches.length)+' گزارش ثبت‌شده':'گزارشی پیدا نشد.';
        rows.replaceChildren();
        for(const file of matches){
          const entry=document.createElement('article');
          entry.innerHTML=`<strong>${esc(titles.get(file.projectId))}</strong> · <time>${esc(new Date(file.createdAt).toLocaleString('fa-IR'))}</time>
          <details><summary>متن گزارش</summary><pre dir="auto">${esc(file.body)}</pre><small dir="ltr">${esc(file.operationId)}</small></details>
          <button data-report-download>دریافت Markdown</button>`;
          $('button',entry).onclick=async()=>{
            if(await sha(file.body)!==file.sha256){notice.textContent='اثر انگشت فایل معتبر نیست.';return}
            download(file.id+'.md',file.body,'text/markdown');
          };
          rows.append(entry);
        }
      }
      search.oninput=select.onchange=show;show();
    }catch{notice.textContent='گزارش‌ها در دسترس نیستند. اتصال یا نشست مالک را بررسی کنید.'}
  }
  const saraDrafts = new Map();
  function saraWorkspace(root){
    if(window.__PORTAL_PUBLIC_DEMO__||!root)return;
    const host=document.createElement('section');
    root.before(host);host.className='sara-control';
    host.innerHTML=`<header><img class="sara-avatar" src="assets/media/sara.webp" alt=""><h2>سارا · فضای مشترک</h2><button data-refresh class="btn btn--ghost">تازه‌سازی</button></header>
      <output role="status">در حال دریافت…</output>
      <div class="sara-stack"><section>
        <details data-new-project><summary>پروژهٔ جدید در پورتال مادر</summary>
        <form data-register><input aria-label="نام پروژه" required maxlength="200" placeholder="نام پروژه"><button>ثبت پروژه</button></form></details>
        <label>پروژه<select id="sharedProject"></select></label>
        <label>گفتگو<select id="sharedThread"></select></label>
        <form data-create><input required maxlength="120" placeholder="عنوان گفتگوی تازه" aria-label="عنوان گفتگوی تازه"><button>گفتگوی تازه</button></form>
        <label>مسیر پیشنهادی<select id="sharedRoute"><option value="local">محلی</option><option value="gemini">Gemini</option><option value="gpt">GPT</option></select></label>
        <small>ثبت پیام محلی است. ارسال به مدل فقط با تأیید جداگانهٔ همان پیام انجام می‌شود. صدای زنده خاموش است.</small>
        <details><summary>جفت‌سازی و مجوزها</summary><select aria-label="نوع دستگاه" id="sharedDevice"><option value="windows">Windows</option><option value="android">Android</option><option value="command">Command</option></select>
        <button data-pair>کد یک‌بارمصرف</button><code dir="ltr"></code><div data-devices></div></details>
      </section><section>
        <section data-pending hidden><p></p><button data-retry-delivery>ارسال مجدد همان درخواست</button>
        <button data-discard-delivery>حذف از صف این مرورگر</button></section>
        <details class="sara-project-tasks" open><summary>تسک‌های پروژه</summary><div data-project-tasks></div></details>
        <div data-stream></div>
        <form data-compose><textarea required maxlength="300" aria-label="درخواست" placeholder="پیام یا عنوان تسک"></textarea>
        <button value="message">ثبت پیام</button><button value="task">ثبت تسک</button><button value="report" formnovalidate>ساخت گزارش</button></form>
        <div data-results></div></section></div>
        <details><summary>حافظه و دستورهای پروژه · فقط مالک</summary>
          <input type="search" placeholder="جست‌وجوی حافظه" aria-label="جست‌وجوی حافظه">
          <div data-memory></div>
          <label>خروجی JSON حافظهٔ سارا ۰٫۲ یا اندروید<input data-portable type="file" accept=".json,application/json"></label>
          <small>فایل روی همین دستگاه خوانده می‌شود. دستورها فقط متن‌اند. حداکثر ۱۰۰ مورد در هر انتقال انتخاب کنید.</small>
          <div data-preview-count role="status"></div>
          <textarea data-import aria-label="متن انتخابی" placeholder="هر مورد در یک خط، بدون اطلاعات ورود"></textarea>
          <button data-preview>پیش‌نمایش انتقال</button><div data-selection></div>
          <button data-save>با رضایت من موارد انتخابی ذخیره شوند</button>
          <small>انتقال به مدل خاموش است.</small></details>`;
    const q=k=>$(k,host),project=q('#sharedProject'),thread=q('#sharedThread'),notice=q('output');
    let data,serial=0,busy=false,last,reportId,poll,refreshFailures=0;
    const target=new URLSearchParams(location.hash.split('?')[1]||'');
    const select=(el,rows,value)=>{el.replaceChildren(...rows.map(r=>new Option(r.title,r.id)));if(rows.some(r=>r.id===value))el.value=value};
    const mine=rows=>rows.filter(r=>r.projectId===project.value);
    const current=rows=>mine(rows).filter(r=>r.threadId===thread.value);
    let pending;
    const editor=q('[data-compose] textarea');
    let draftKey;
    function bindDraft(){
      draftKey=project.value+'\n'+thread.value;
      editor.value=saraDrafts.get(draftKey)||'';
    }
    editor.oninput=()=>{
      if(!project.value||!draftKey)return;
      if(editor.value)saraDrafts.set(draftKey,editor.value);
      else saraDrafts.delete(draftKey);
    };
    q('[data-project-tasks]').onclick=e=>{
      const id=e.target.closest('[data-sara-task-edit]')?.dataset.saraTaskEdit;
      const task=id&&mine(data.tasks).find(row=>row.id===id);
      if(!task)return;
      if(!thread.value){notice.textContent='برای ثبت ویرایش، ابتدا گفتگوی پروژه را انتخاب کنید.';return}
      openModal(modalHead('ویرایش عنوان تسک')+`<form id="saraTaskEdit"><label for="saraTaskTitle">عنوان</label>
        <input class="input" id="saraTaskTitle" value="${esc(task.title)}" maxlength="300" required>
        <button class="btn btn--solid">ثبت تغییر</button></form>`);
      $('#saraTaskEdit').onsubmit=event=>{
        event.preventDefault();
        const text=$('#saraTaskTitle').value.trim();
        if(!text)return;
        closeModal();send('edit',{taskId:task.id,revision:task.revision,text});
      };
    };
    async function readPending(){
      try{
        const saved=await pendingDelivery('get');
        pending=saved;
        const el=q('[data-pending]');
        el.hidden=!saved;
        if(!saved)return;
        const request=JSON.parse(saved.body);
        const same=request.projectId===project.value;
        const name=data.projects.find(p=>p.id===request.projectId)?.title;
        $('p',el).textContent='در صف · '+(name||'پروژه در دسترس نیست')+(same?' · '+(request.text||'گزارش'):' · برای ادامه پروژه را انتخاب کنید.');
        q('[data-retry-delivery]').disabled=!same||!name;
      }catch{notice.textContent='صف رمزگذاری‌شده این مرورگر در دسترس نیست.'}
    }
    q('[data-retry-delivery]').onclick=()=>{
      if(!pending||busy)return;
      const request=JSON.parse(pending.body);
      if(request.projectId!==project.value||!['message','task','thread','report','edit'].includes(request.action))return;
      if(request.action!=='thread'&&!mine(data.threads).some(t=>t.id===request.threadId))return;
      send(request.action,{},pending);
    };
    q('[data-discard-delivery]').onclick=async()=>{
      if(busy||!pending||!confirm('ممکن است قبلاً روی سرور ثبت شده باشد. فقط نسخهٔ محلی حذف شود؟'))return;
      await pendingDelivery('clear',pending);last=null;await readPending();
    };
    function renderMessages(){
      function providerControl(m){
        const c=data.providers?.[m.route], r=m.inference;
        if(m.route==='local'||m.state!=='recorded')return '';
        if(r)return '<small>'+esc(r.model)+' · '+esc(r.state)+' · '+esc(r.tokens??'—')+' توکن · '+esc(r.elapsedMs??'—')+' ms · هزینه نامشخص</small><p dir="auto">'+esc(r.answer||'')+'</p>';
        if(!c?.remaining||m.actor!==data.actor)return '<small>ارسال به مدل در دسترس نیست</small>';
        return '<button data-infer="'+esc(m.operationId)+'">ارسال به '+esc(c.model)+' · هزینه نامشخص</button>';
      }
      q('[data-stream]').onclick=async e=>{
        const b=e.target.closest('[data-infer]');if(!b)return;
        const m=data.messages.find(m=>m.operationId===b.dataset.infer);
        if(!m)return;
        const model=data.providers[m.route].model;
        const action=b.dataset.running?'stopInference':'infer';
        if(action==='infer'&&!confirm('فقط متن همین پیام به '+model+' ارسال شود؟ یک فراخوانی با هزینه نامشخص، حداکثر ۵۱۲ توکن خروجی.'))return;
        b.dataset.running='1';b.textContent='توقف درخواست';
        try{
          await v7Api('/api/v1/sara',{method:'POST',body:JSON.stringify({action,model,operationId:m.operationId,threadId:m.threadId,projectId:m.projectId,consent:true,acceptUnknownCost:true})});
        }catch{notice.textContent='نتیجهٔ درخواست مدل تأیید نشد.'}
        await refresh(thread.value,true);
      };
      q('[data-stream]').innerHTML=current(data.messages).map(m=>`<article><small>${esc(m.route)} · ${esc(new Date(m.at).toLocaleString('fa-IR'))}</small><p dir="auto">${esc(m.text)}</p>${providerControl(m)}${(m.attachments||[]).map(a=>`<a data-capture-download href="/api/v1/studio/file/${esc(a.sha256)}" download="${esc(a.name)}">${esc(a.name)} ↓</a> `).join('')}${m.taskId?`<a href="#/tasks?focus=${encodeURIComponent(m.taskId)}">مشاهده تسک</a>`:''}</article>`).join('')||'گفتگو را بسازید یا انتخاب کنید.';
      q('[data-project-tasks]').innerHTML=mine(data.tasks).slice().reverse().map(task=>`<article>
        <a href="#/tasks?focus=${encodeURIComponent(task.id)}">${esc(task.title)}</a>
        <small>${esc(TASK_STATUS[task.status]?.name||task.status)}</small>
        <button type="button" class="btn btn--ghost btn--small" data-sara-task-edit="${esc(task.id)}">ویرایش عنوان</button></article>`).join('')||'<small>تسکی در این پروژه ثبت نشده است.</small>';
      clearTimeout(poll);
      const jobs=current(data.jobs);
      const tracking=jobs.find(j=>j.id===reportId);
      if(tracking){
        const labels={queued:'گزارش در صف قرار گرفت.',completed:'گزارش آمادهٔ دریافت است.',cancelled:'گزارش لغو شد.',failed:'ساخت گزارش ناموفق بود.'};
        notice.textContent=labels[tracking.status]||'وضعیت گزارش نامشخص است.';
        if(tracking.status!=='queued')reportId=null;
      }
      if(jobs.some(j=>j.status==='queued')){
        poll=setTimeout(function check(){
          if(!host.isConnected)return;
          if(busy){poll=setTimeout(check,900);return}
          refresh(thread.value,true);
        },900);
      }
      q('[data-results]').innerHTML=current(data.jobs).map(j=>`<article>${esc(j.title)} · ${esc(j.status)} ${j.status==='queued'?`<button data-cancel="${esc(j.id)}">لغو</button>`:j.fileId?`<button data-file="${esc(j.fileId)}">دریافت Markdown</button>`:''}</article>`).join('')+
        '<details><summary>رسیدهای پروژه</summary>'+mine(data.receipts.map(r=>({...r,projectId:r.operation.projectId}))).reverse().map(r=>`<p>${esc(r.status)} · ${esc(r.operationId)}</p>`).join('')+'</details>';
    }
    function memory(){
      const needle=q('[type=search]').value.toLowerCase();
      q('[data-memory]').innerHTML=mine(data.memory).filter(m=>!m.deleted&&m.text.toLowerCase().includes(needle)).map(m=>`<article><small>${m.kind==='instruction'?'دستور':'یادداشت'}</small><p>${esc(m.text)}</p><small>نسخه ${m.revision}</small>
        <button data-edit="${m.id}">ویرایش</button><button data-forget="${m.id}">حذف</button>
        ${m.batch?`<button data-undo="${m.batch}">بازگردانی این انتقال</button>`:''}
        <details><summary>تاریخچه</summary>${m.history.map(h=>'<p>'+esc(h.text)+'</p>').join('')}</details></article>`).join('');
    }
    function renderProject(tid){
      select(thread,mine(data.threads),tid);bindDraft();renderMessages();memory();readPending();
      q('[data-devices]').innerHTML=mine(data.devices).filter(d=>!d.revoked&&d.expires>Date.now()).map(d=>`<p>${esc(d.client)} · ${esc(d.id.slice(-6))}<button data-revoke="${d.id}">ابطال</button></p>`).join('');
    }
    async function refresh(tid=thread.value,keep=false){
      const n=++serial;
      try{
        const state=await v7Api('/api/v1/sara',{cache:'no-store'});
        if(!host.isConnected||serial!==n)return;
        if(!data&&target.has('project')&&state.projects.some(p=>p.id===target.get('project'))){
          const projectId=target.get('project');
          select(project,state.projects,projectId);
          const match=state.messages.find(m=>m.projectId===projectId&&m.taskId===target.get('task'));
          if(match)tid=match.threadId;
        }
        refreshFailures=0;
        data=state;select(project,data.projects,project.value);renderProject(tid);
        if(!project.value)q('[data-new-project]').open=true;
        if(!keep&&!reportId)notice.textContent=project.value?'متصل به سرویس مادر':'برای آغاز، پروژه‌ای ثبت کنید.';

      }catch(error){
        if(!host.isConnected||serial!==n)return;
        notice.textContent=keep?'ثبت قطعی انجام شد، تازه‌سازی ناموفق بود.':'میزبان در دسترس نیست یا نشست منقضی شده است.';
        if(reportId&&![401,403].includes(error.status)&&refreshFailures<4){
          clearTimeout(poll);
          poll=setTimeout(()=>{
            if(host.isConnected&&serial===n&&!busy&&reportId)refresh(thread.value,true);
          },1000*2**refreshFailures++);
        }
      }
    }
    async function send(action,fields={},retry=null){
      if(!data||busy||!project.value)return;
      if(!retry&&['task','message','report','edit'].includes(action)&&!thread.value){notice.textContent='ابتدا گفتگو را انتخاب کنید.';return}
      const body=retry?.body||JSON.stringify({action,projectId:project.value,threadId:thread.value,route:q('#sharedRoute').value,...fields});
      const durable=['thread','task','message','report','edit'].includes(action);
      if(retry)last=retry;
      if(body!==last?.body)last={body,key:crypto.randomUUID()};
      busy=true;project.disabled=thread.disabled=true;
      try{
        if(durable){
          let old;
          try{old=await pendingDelivery('save',last)}
          catch{notice.textContent='ذخیرهٔ امن ممکن نیست. درخواست ارسال نشد.';return}
          if(old){
            if(old.body!==body||retry&&old.key!==retry.key){notice.textContent='ابتدا مورد قبلی صف را بررسی کنید.';await readPending();return}
            last=old;
          }
        }
        const r=await v7Api('/api/v1/sara',{method:'POST',headers:{'Idempotency-Key':last.key},body});
        if(durable){
          try{await pendingDelivery('clear',last)}
          catch{notice.textContent='ثبت قطعی انجام شد. حذف از صف ناموفق بود.';return}
        }
        last=null;
        if(r.code){
          q('code').textContent=r.code;
          setTimeout(()=>{if(q('code').textContent===r.code)q('code').textContent=''},120000);
          notice.textContent='کد اتصال این پروژه تا دو دقیقه معتبر است.';return;
        }
        refreshFailures=0;
        reportId=action==='report'?r.operationId:r.cancelled;
        notice.textContent=r.added!=null?`ذخیره ${fa(r.added)} · تکراری ${fa(r.duplicates)}`:r.receipt?.status==='queued'?'گزارش در صف قرار گرفت.':'ثبت قطعی در سرویس مادر';
        if(['task','message'].includes(action)&&editor.value===JSON.parse(body).text){
          saraDrafts.delete(draftKey);
          q('[data-compose]').reset();
        }
        if(action==='thread')q('[data-create]').reset();
        if(action==='import'){clearSelection();q('[data-import]').value='';q('[data-portable]').value=''}
        await refresh(r.threadId||(retry&&JSON.parse(body).threadId)||thread.value,true);
        if(action==='task'||action==='edit')syncServerTasks();
      }catch(e){
        if(durable){
          if([400,409,413,422].includes(e.status))await pendingDelivery('clear',last);
          await readPending();
        }
        notice.textContent=e.status?'ثبت نشد · '+(e.data?.error||e.status):'رسید نامشخص · متن را تغییر ندهید و دوباره بفرستید.';
      }
      finally{busy=false;project.disabled=thread.disabled=false}
    }
    let registering;
    q('[data-register]').onsubmit=async e=>{
      e.preventDefault();
      if(!data||busy)return;
      const form=e.target,title=form.elements[0].value.trim();
      if(!title)return;
      if(registering?.project.title!==title)registering={action:'create',projectId:'prj_'+crypto.randomUUID(),expectedRevision:data.revision,project:{title,kind:'project',specialtyId:'tech'}};
      busy=true;form.elements[1].disabled=true;
      try{
        await v7Api('/api/v1/studio',{method:'POST',headers:{'Idempotency-Key':registering.projectId},body:JSON.stringify(registering)});
        const id=registering.projectId;
        registering=null;form.reset();q('[data-new-project]').open=false;
        notice.textContent='ثبت قطعی پروژه';
        await refresh('',true);
        if(data.projects.some(p=>p.id===id)){project.value=id;project.onchange()}
      }catch(err){
        if(err.status===409){registering=null;await refresh();notice.textContent='اطلاعات تغییر کرده. فهرست را بررسی و دوباره ثبت کنید.'}
        else notice.textContent=err.status?'ثبت پروژه رد شد.':'رسید نامشخص، بدون تغییر دوباره بفرستید.';
      }finally{busy=false;form.elements[1].disabled=false}
    };
    q('[data-refresh]').onclick=()=>refresh();
    q('[data-pair]').onclick=()=>send('pair',{client:q('#sharedDevice').value});
    project.onchange=()=>{serial++;reportId=null;notice.textContent='';q('code').textContent='';clearSelection();q('[data-import]').value='';q('[data-portable]').value='';renderProject()};
    thread.onchange=()=>{serial++;reportId=null;notice.textContent='';bindDraft();renderMessages()};
    q('[data-create]').onsubmit=e=>{e.preventDefault();send('thread',{text:e.target.elements[0].value})};
    q('[data-compose]').onsubmit=e=>{e.preventDefault();const action=e.submitter?.value||'message';send(action,action==='report'?{}:{text:e.target.elements[0].value})};
    q('[type=search]').oninput=memory;
    let candidates=[],previewId=0;
    function clearSelection(){
      previewId++;candidates=[];
      q('[data-selection]').replaceChildren();q('[data-preview-count]').textContent='';
    }
    function preview(items){
      const privatePattern=/-----BEGIN .*PRIVATE KEY|(?:access[_-]?token|refresh[_-]?token|token|secret|api[_-]?key|password|passwd|رمز\s*عبور|گذرواژه|توکن)\s*[:=]|Bearer\s+\S+|AIza[\w-]{20,}|sk-[\w-]{16,}|eyJ[\w-]{8,}\.[\w-]{8,}\.[\w-]{8,}|data:audio\//i;
      candidates=items.filter(row=>typeof row.text==='string'&&row.text.trim()&&row.text.length<=4000&&!privatePattern.test(row.text)&&
        !row.disabled&&!row.expired);
      q('[data-preview-count]').textContent=`${fa(candidates.length)} قابل انتخاب · ${fa(items.length-candidates.length)} مورد مسدود یا نامعتبر · مقصد ${project.selectedOptions[0]?.text||'انتخاب نشده'}`;
      for(const [i,row] of candidates.entries()){
        const label=document.createElement('label'),check=document.createElement('input');
        check.type='checkbox';check.value=String(i);
        label.append(check,document.createTextNode((row.kind==='instruction'?'دستور':'یادداشت')+' · '+(row.source||'متن')+' · '+row.text));
        q('[data-selection]').append(label);
      }
    }
    q('[data-import]').oninput=()=>{clearSelection();q('[data-portable]').value=''};
    q('[data-preview]').onclick=()=>{
      clearSelection();
      preview(q('[data-import]').value.split('\n').filter(Boolean).map(text=>({text,kind:'note'})));
    };
    q('[data-portable]').onchange=async e=>{
      clearSelection();q('[data-import]').value='';
      const file=e.target.files[0],ticket=previewId;
      if(!file)return;
      try{
        if(file.size>2*1024*1024)throw Error();
        const doc=JSON.parse(await file.text());
        if(ticket!==previewId)return;
        let items;
        if(doc.format==='personal-assistant-memory-export-v1'&&Array.isArray(doc.entries)){
          items=doc.entries.map(r=>({kind:'note',source:r.memoryNamespace,text:r.text,disabled:r.retention==='Session',
            expired:!!r.expiresAt&&!(Date.parse(r.expiresAt)>Date.now())}));
        }else if(doc.version===1&&Array.isArray(doc.documents)){
          items=doc.documents.map(r=>({kind:'note',source:r.project,text:r.body}));
          for(const row of doc.instructions?.sections||[])items.push({kind:'instruction',source:row.title,text:row.body,
            disabled:doc.instructions.enabled!==true||row.enabled!==true});
        }else throw Error();
        if(items.length>2000)throw Error();
        preview(items);
      }catch{if(ticket===previewId){clearSelection();q('[data-preview-count]').textContent='قالب نامعتبر یا بیش از ۲ مگابایت. هیچ موردی منتقل نشد.'}}
    };
    q('[data-save]').onclick=()=>{
      const items=$$('[data-selection] :checked',host).map(x=>candidates[Number(x.value)]).map(({kind,text})=>({kind,text}));
      if(!items.length||items.length>100){notice.textContent='بین یک و صد مورد انتخاب کنید.';return}
      send('import',{items,consent:true});
    };
    host.addEventListener('click',e=>{
      const d=e.target.dataset;
      if(d.file){const f=mine(data.files).find(x=>x.id===d.file);if(f)download('report.md',f.body,'text/markdown')}
      if(d.cancel)send('cancel',{operationId:d.cancel});
      if(d.revoke&&confirm('مجوز این دستگاه باطل شود؟'))send('revoke',{deviceId:d.revoke});
      if(d.undo&&confirm('همهٔ موارد این انتقال حذف شوند؟'))send('undo',{batch:d.undo,consent:true});
      if(d.edit||d.forget){
        const m=mine(data.memory).find(x=>x.id===(d.edit||d.forget));
        const value=d.edit?prompt('ویرایش حافظه',m.text):confirm('از حافظه و تاریخچه حذف شود؟');
        if(value)send(d.edit?'remember':'forget',{memoryId:m.id,revision:m.revision,text:value,consent:true});
      }
    });
    refresh();
  }
  function renderV7Command() {
    const demo=window.__PORTAL_PUBLIC_DEMO__===true;
    const shortcuts=[['tasks','check-square','تسک‌ها'],['registry','folders','پروژه‌ها'],['news','newspaper','اخبار'],['connections','broadcast','اتصال‌ها']];
    v7Shell('میلاد کامند','MILAD COMMAND · WINDOWS','ثبت سریع و پیگیری کارها در فضای مشترک',`
      <div class="command-room">
        <nav aria-label="میان‌بر کامند">${shortcuts.map(([route,icon,name])=>`<a href="#/${route}"><i class="ph ph-${icon}"></i>${name}</a>`).join('')}</nav>
        <section class="command-vitals">
          <h3>وضعیت اتصال</h3>
          <div role="status">${demo?'نسخهٔ نمایشی · اطلاعات دستگاه خصوصی است':'در حال بررسی اتصال…'}</div>
          ${demo?'':'<button class="btn btn--ghost" type="button">بررسی دوباره</button>'}
        </section>${demo?'':quickHTML()}
      </div>`,'command','');
    if(demo)return;
    const status=$('.command-vitals [role=status]'),button=$('.command-vitals button');
    async function check(){
      button.disabled=true;
      status.textContent='در حال بررسی اتصال…';
      try{
        const signal=AbortSignal.timeout(8000);
        const [health,studio]=await Promise.all([v7Api('/api/v1/health',{signal}),v7Api('/api/v1/studio',{signal})]);
        const received=studio.entries.filter(x=>x.type==='assigned'&&x.client==='command').sort((a,b)=>Date.parse(b.at)-Date.parse(a.at));
        status.innerHTML=`<b>${health.emergencyStop?'توقف اضطراری':health.ok?'سرور در دسترس':'خطای سرور'}</b>
          <p>مجوز فعال ویندوز · ${fa(studio.commandDevices??0)}</p><p>رسیدهای کامند · ${fa(received.length)}</p>
          ${received.length?`<time>آخرین دریافت · ${esc(new Date(received[0].at).toLocaleString('fa-IR'))}</time>`:''}
          <small>وضعیت آنلاین دستگاه تأیید نشده است.</small>`;
      }catch{status.textContent='وضعیت تأیید نشد. اتصال سرور و ورود به حساب را بررسی کنید.'}
      finally{button.disabled=false}
    }
    button.onclick=check;
    bindQuickForm();syncServerTasks();check();saraWorkspace($(".command-room"));
  }

  /* --------------------------------- router -------------------------------- */
  let routeKey = null;
  window.portalToolProject = id => {
    const p = projectById(id);
    return p?.kind === 'film' || p?.kind === 'music' ? p.kind : p?.specialtyId;
  };
  function render() {
    closeModal(); closePops(); hideTip();
    const raw = location.hash.replace(/^#\/?/, '');
    const [path, qs] = raw.split('?');
    const parts = path.split('/').filter(Boolean);
    const params = new URLSearchParams(qs || '');
    const key = parts[0] || 'home';
    const prevKey = routeKey;
    if (key !== routeKey) {
      ui.folderGrid=true;ui.q = ''; ui.status = ''; ui.priority = ''; ui.ai = ''; ui.sort = 'updated'; ui.page = 1; ui.open = null;
      routeKey = key;
    }
    if (parts[0] === 'specialty' && SPEC[parts[1]]) {
      ui.spec = parts[1]; ui.open = params.get('open');
      renderSpecialty(SPEC[parts[1]]);
    } else if (parts[0] === 'project') {
      const projectId = decodeURIComponent(parts[1] || '');
      const p = projectById(projectId);
      if (p && params.get('folder') === '1' && !window.__PORTAL_PUBLIC_DEMO__) {
        if (p.kind === 'music' || p.kind === 'film') renderV7Studio(p.kind);
        else renderRegistry();
        folders.open(p);
      } else if (p && SPEC[p.specialtyId]) { ui.spec = p.specialtyId; ui.open = p.id; renderSpecialty(SPEC[p.specialtyId]); }
      else if (p) { renderRegistry(); folders.open(p); }
      else {
        const requested = location.hash;
        v7Shell('پروندهٔ پروژه', 'REGISTRY', 'در حال خواندن رجیستری', '<p id="projectRouteStatus" role="status">در حال خواندن پروژه…</p>', 'registry', '');
        folders.refresh().then(() => {
          if (requested !== location.hash) return;
          if (projectById(projectId)) render();
          else $('#projectRouteStatus').textContent = 'این پروژه در رجیستری پیدا نشد.';
        }).catch(() => {
          if (requested === location.hash) $('#projectRouteStatus').textContent = 'دریافت پروژه ممکن نشد. اتصال را بررسی کنید.';
        });
      }
    } else if(key==='independent-panel'&&!window.__PORTAL_PUBLIC_DEMO__){
      renderHome();
    } else if (key === 'atelier' && !window.__PORTAL_PUBLIC_DEMO__) {
      v7Shell('آتلیهٔ موسیقی میلاد', 'GEMINI STUDIO V2', 'پیگیری موسیقی، میکس و بستهٔ موزیک‌ویدیو در آتلیهٔ محلی', '<section id="atelierBridge" class="out-workspace"></section>', key, '');
      window.renderAtelierBridge($('#atelierBridge'), {api:v7Api, projectId:params.get('project')});
    } else if (['gallery','production-analytics','google-studios','output-import'].includes(key) && !window.__PORTAL_PUBLIC_DEMO__) {
      const [title,desc] = {
        gallery:['گالری آثار و خروجی‌ها','آرشیو فایل‌های تولید وابسته به پروژه'],
        'production-analytics':['تحلیل تولید و پیشرفت','وضعیت خروجی‌ها بر اساس نوع و پنل'],
        'google-studios':['مرکز اتصال استودیوهای گوگل','دسترسی به استودیوی مستقل و بازگرداندن خروجی به پروژه'],
        'output-import':['ورود خروجی تولید','ثبت فایل واقعی در پروندهٔ پروژه']
      }[key];
      v7Shell(title,'MILAD AI TEAM',desc,'<section id="productionOutputs" class="out-workspace"></section>',key,'');
      window.renderProductionOutputs($('#productionOutputs'),key,params,v7Fetch);
    } else if(parts[0]==='production'){
      v7Shell('پنل‌های تولید','MILAD AI TEAM','پروژه و مسیر تولید را انتخاب کنید',(window.__PORTAL_PUBLIC_DEMO__?'':productionLinksHTML())+productionHTML(),'production','');
    } else if (parts[0] === 'dashboard') {
      ui.spec = ''; renderDashboard();
    } else if (['analysis','toop'].includes(parts[0])) {
      const title=key==='analysis'?'تحلیل نرم‌افزار':'توپ';
      v7Shell(title,key.toUpperCase(),key==='analysis'?'بررسی مجاز، شواهد، طراحی و مستندات فنی':'ثبت و تحویل موارد برای مرور','<section id="ws"></section>',key,'');
      folders.gallery(key,$('#ws'));
      if(key==='toop')window.renderToopBox?.($('#ws'),{fetcher:v7Fetch,toast});
    } else if (parts[0] === 'stickers') {
      v7Shell('دیوار یادداشت', 'NOTES', 'ثبت، دسته‌بندی و تبدیل یادداشت به تسک', '<section id="ws" class="sticker-workspace"></section>', 'stickers', '');
      window.renderStickerBoard?.($('#ws'), v7Api);
    } else if (parts[0] === 'accounting' && !window.__PORTAL_PUBLIC_DEMO__) {
      v7Shell('حسابداری', 'FINANCE', 'دفتر خصوصی و گزارش هفتگی بانک', '<section id="ws" class="ac-workspace"></section>', 'accounting', '');
      window.renderAccounting?.($('#ws'), {fetcher:v7Fetch});
    } else if (parts[0] === 'acceptance') {
      v7Shell('پنل پذیرش مالک', 'ACCEPTANCE', 'بررسی بندها، رأی و فیدبک مالک', '<section id="ws" class="acc-workspace"></section>', 'acceptance', '');
      document.body.classList.add('route-acceptance');
      window.renderAcceptancePanel?.($('#ws'), { fetcher: v7Fetch });
    } else if (parts[0] === 'registry') {
      ui.spec = ''; renderRegistry(params.get('agent') || '');
    } else if (parts[0] === 'sara') {
      v7Shell('میز سارا','SARA','گفتگوها، ارجاع‌ها و رونوشت تسک‌ها','<section id="ws"></section>','sara','');folders.gallery('sara',$('#ws'));saraWorkspace($('#ws'));
    } else if (parts[0] === 'projects') {
      ui.spec = ''; renderSara();
    } else if (parts[0] === 'tasks') {
      ui.spec = ''; renderTasks();
    } else if (parts[0] === 'missions') {
      renderV7Missions();
    } else if (parts[0] === 'prompt-hub') {
      renderV7Catalog('prompt-hub');
    } else if (parts[0] === 'tools') {
      renderV7Catalog('tools');
    } else if (parts[0] === 'news') {
      renderV7News(parts[1] || '');
    } else if (parts[0] === 'command') {
      renderV7Command();$('.v7-surface')?.insertAdjacentHTML('beforeend',productionHTML());
    } else if (parts[0] === 'music') {
      musicLibraryAll = parts[1] === 'all';
      renderV7Studio('music');
    } else if (parts[0] === 'film') {
      renderV7Studio('film');
    } else if (parts[0] === 'connections' || parts[0] === 'usage') {
      renderV7Connections();
    } else if (parts[0] === 'ideas') {
      renderV7Missions();
    } else {
      renderHome();
    }
    const workspace={film:'film','prompt-hub':'prompt',command:'command',registry:'project',news:'news'}[key];
    if(workspace&&!parts[1]){
      const root=document.createElement('section');root.className='workspace';
      const hero=$('#app .v7-hero')||$('#app .spec-hero');
      if(hero)hero.after(root);else $('#app').append(root);
      if(key==='registry'){
        if(!window.__PORTAL_PUBLIC_DEMO__){
          root.innerHTML='<button class="btn btn--solid" id="newRegistry">پوشهٔ تازه</button>';
          $('#newRegistry').onclick=()=>{openModal(modalHead('پوشهٔ پروژه')+'<section id="newFolder"></section>');folders.gallery('project',$('#newFolder'))};
        }
      }else folders.gallery(workspace,root);
    }
    if(['command','film'].includes(key))folders.routeBanner($('.workspace'));
    v7Nav(key); decorateStudio(); folders?.library?.board();
    if (prevKey !== key) {
      window.scrollTo(0, 0);
      $('#app').scrollTop = 0;
    }
    resumeVisibleVideos();
  }

  function installMusicIntakeForm() {
    const panel = $('.music-intake');
    if (!panel) return;
    const musicOptions = S.projects
      .filter(project => project.kind === 'music' && project.specialtyId === 'music' && !project.sample)
      .slice(0, 80)
      .map(project => `<option value="${esc(project.id)}">${esc(project.title)}</option>`)
      .join('');
    const publicDemo = window.__PORTAL_PUBLIC_DEMO__ === true;
    panel.innerHTML = `<summary><b>ساخت یا تکمیل draft موسیقی</b><small>ثبت در مرورگر · بدون dispatch یا هزینه</small></summary>
      <form id="musicProjectForm" class="music-intake__form">
        <div class="music-intake__fields">
          <label>عنوان اثر *<input class="input" name="title" required maxlength="200" placeholder="عنوان کاری"></label>
          <label>پروژهٔ کانونی موجود (اختیاری)<select class="select" name="linkedProjectId"><option value="">ساخت کار تازه</option>${musicOptions}</select></label>
          <label>دستهٔ پیشنهادی<input class="input" name="categoryProposal" maxlength="80" placeholder="پیشنهاد؛ هنوز به دستهٔ کانونی نگاشت نشده"></label>
          <label>سازنده / عامل مبدأ<input class="input" name="sourceCreator" maxlength="100" placeholder="نام واقعی یا unknown"></label>
          <label>عامل مقصد / مجری<input class="input" name="targetExecutor" maxlength="100" placeholder="نام مقصد یا manual"></label>
          <label>نوع درخواست<select class="select" name="generationType" required><option value="create">ساخت اثر تازه</option><option value="cover" disabled>Cover — در این فرم پشتیبانی نمی‌شود</option><option value="extend" disabled>Extend — در این فرم پشتیبانی نمی‌شود</option><option value="remaster" disabled>Remaster — در این فرم پشتیبانی نمی‌شود</option></select></label>
        </div>
        <fieldset class="music-intake__workflow"><legend>مسیر کار — انتخاب صریح الزامی است</legend>
          <label class="music-intake__choice"><input type="radio" name="workflow" value="production_only" required><span><b>production_only</b><small>ساختار و بستهٔ آمادهٔ تولید؛ بدون بازنویسی خودکار</small></span></label>
          <label class="music-intake__choice"><input type="radio" name="workflow" value="full_songcraft" required><span><b>full_songcraft</b><small>فرآیند کامل با نسخه‌ها، بررسی و gateهای تأیید</small></span></label>
        </fieldset>
        <div class="music-intake__fields">
          <label class="music-intake__wide">هدف، داستان و جهت احساسی<textarea class="textarea" name="objective" maxlength="10000" placeholder="ایده و خواستهٔ اصلی را بنویسید…"></textarea></label>
          <label class="music-intake__wide">متن خام V0 — بدون ویرایش خودکار<textarea class="textarea" name="lyricsV0" maxlength="30000" dir="auto" placeholder="متن اصلی را دقیقاً همان‌طور که نوشته‌اید وارد کنید…"></textarea></label>
          <label class="music-intake__wide">متن بخش‌بندی‌شده / نسخهٔ پیشنهادی<textarea class="textarea" name="sectionedLyrics" maxlength="30000" dir="auto" placeholder="[Verse]، [Chorus] و متن هر بخش؛ تأیید Gate A هنوز pending است."></textarea></label>
          <label>Style prompt<textarea class="textarea" name="stylePrompt" maxlength="999" dir="auto" placeholder="درخواست سبک؛ تا ۹۹۹ نویسه"></textarea></label>
          <label>Exclude / موارد ممنوع<textarea class="textarea" name="negativePrompt" maxlength="2000" placeholder="جدا از Style ثبت می‌شود…"></textarea></label>
          <label>مرجع صوتی — URL<input class="input" name="audioReferenceUrl" type="url" maxlength="2048" placeholder="https://…"></label>
          <label>هدف مرجع و حق استفاده<input class="input" name="referencePurpose" maxlength="300" placeholder="مثلاً ریتم، تلفظ یا رنگ صدا"></label>
          <label>مجوز مرجع<select class="select" name="referencePermission"><option value="unknown">نامشخص — dispatch متوقف</option><option value="owner">اثر متعلق به خودم</option><option value="licensed">مجوز معتبر دارم</option><option value="explicit-permission">اجازهٔ صریح صاحب اثر</option></select></label>
          <label>مدل درخواستی<select class="select" name="requestedModel" required><option value="">انتخاب کنید</option><option value="suno-v6">Suno v6 — entitlement هنوز تأیید نشده</option><option value="suno-v6.1" selected>Suno v6.1 — entitlement هنوز تأیید نشده</option><option value="unknown">نامشخص / manual</option></select></label>
          <label>Persona / voice ID<input class="input" name="voiceId" maxlength="160" placeholder="خالی بماند تا ID واقعی بررسی شود"></label>
          <label>Tempo برآوردی (BPM)<input class="input" name="tempoEstimate" type="number" min="20" max="320" step="1" placeholder="اختیاری؛ اندازه‌گیری‌شده نیست"></label>
          <label>گام برآوردی<input class="input" name="keyEstimate" maxlength="40" placeholder="اختیاری؛ اندازه‌گیری‌شده نیست"></label>
          <label>Weirdness درخواستی (%)<input class="input" name="weirdnessPercent" type="number" min="0" max="100" step="1" placeholder="ثبت درخواست؛ تبدیل API انجام نمی‌شود"></label>
          <label>Style Influence درخواستی (%)<input class="input" name="styleInfluencePercent" type="number" min="0" max="100" step="1" placeholder="ثبت درخواست؛ تبدیل API انجام نمی‌شود"></label>
          <label>Audio Influence درخواستی (%)<input class="input" name="audioInfluencePercent" type="number" min="0" max="100" step="1" placeholder="اختیاری؛ تبدیل API انجام نمی‌شود"></label>
          <label>حداکثر اعتبار درخواستی<input class="input" name="creditCeiling" type="number" min="0" max="100000" step="1" value="0"><small>۰ یعنی هیچ خرجی مجاز نیست؛ این فیلد مجوز پرداخت نیست.</small></label>
          <label>نقش فایل‌های انتخابی<select class="select" name="attachmentRole"><option value="audio_reference">audio reference</option><option value="cover_art">cover art</option><option value="structure">structure / lyrics</option><option value="attachment">سند همراه</option></select><input class="input" name="attachments" type="file" multiple aria-describedby="musicAttachmentNotice"></label>
          <p id="musicAttachmentNotice" class="music-intake__notice music-intake__wide">فایل‌های انتخابی فقط metadata محلی (نام، اندازه و نوع) می‌گیرند؛ bytes آپلود یا به provider فرستاده نمی‌شود. audio و cover فقط از مسیرهای upload مجاز موجود قابل ثبت‌اند.</p>
          <label class="music-intake__wide">محدودیت‌ها و یادداشت‌ها<textarea class="textarea" name="constraints" maxlength="4000" placeholder="مثلاً یک خواننده، بدون فریاد، متن قفل‌شده…"></textarea></label>
        </div>
        <p class="music-intake__notice" role="note">Gateهای متن، جهت موسیقی و تولید جدا باقی می‌مانند. ذخیرهٔ این draft به‌معنی تأیید متن، فراخوانی agent/provider یا اجازهٔ هزینه نیست.</p>
        <button class="btn btn--solid" type="submit">ثبت draft و حفظ نسخهٔ intake</button>
      </form>
      <p class="v7-empty" id="musicIntakeResult" aria-live="polite">${publicDemo ? 'نمونهٔ عمومی فقط در حافظهٔ همین صفحه می‌ماند.' : 'این draft در state مرورگر ذخیره می‌شود؛ به سرور خصوصی یا provider ارسال نمی‌شود.'}</p>`;

    const form = $('#musicProjectForm', panel);
    form?.addEventListener('submit', event => {
      event.preventDefault();
      event.stopImmediatePropagation();
      const values = new FormData(form);
      const raw = name => String(values.get(name) ?? '');
      const trimmed = name => raw(name).trim();
      const at = new Date().toISOString();
      const requestedCredit = trimmed('creditCeiling');
      const selectedFiles = values.getAll('attachments')
        .filter(file => file instanceof File && file.name && file.size > 0)
        .map(file => ({ name: file.name, sizeBytes: file.size, mimeType: file.type || 'application/octet-stream', role: trimmed('attachmentRole'), transferStatus: 'not_uploaded' }));
      const existingId = trimmed('linkedProjectId');
      let project = existingId ? projectById(existingId) : null;
      if (existingId && (!project || project.sample || project.kind !== 'music')) {
        toast('پروژهٔ مقصد معتبر نیست؛ draft ذخیره نشد.', 'warn');
        return;
      }
      const revision = (project?.musicIntake?.revision || 0) + 1;
      const intake = {
        schemaVersion: 'milad-music-intake/1', revision, state: 'draft', dispatchState: 'manual_required',
        title: trimmed('title'), linkedProjectId: existingId || null, categoryProposal: trimmed('categoryProposal'), categoryMapping: 'unmapped',
        sourceCreator: trimmed('sourceCreator') || 'unknown', targetExecutor: trimmed('targetExecutor') || 'manual',
        workflow: trimmed('workflow'), generationType: trimmed('generationType'), requestedModel: trimmed('requestedModel'), maxMode:'ON', modelEntitlement: 'unverified',
        objective: raw('objective'), lyricsV0: raw('lyricsV0'), sectionedLyrics: raw('sectionedLyrics'), lyricsFinalApproval: 'pending',
        stylePrompt: raw('stylePrompt'), negativePrompt: raw('negativePrompt'),
        audioReference: { url: trimmed('audioReferenceUrl') || null, purpose: trimmed('referencePurpose') || null, permission: trimmed('referencePermission') || 'unknown' },
        voice: { personaId: trimmed('voiceId') || null, voiceCount: 1 },
        settings: {
          tempoEstimateBpm: trimmed('tempoEstimate') ? Number(trimmed('tempoEstimate')) : null,
          keyEstimate: trimmed('keyEstimate') || null,
          weirdnessPercentRequested: trimmed('weirdnessPercent') ? Number(trimmed('weirdnessPercent')) : null,
          styleInfluencePercentRequested: trimmed('styleInfluencePercent') ? Number(trimmed('styleInfluencePercent')) : null,
          audioInfluencePercentRequested: trimmed('audioInfluencePercent') ? Number(trimmed('audioInfluencePercent')) : null,
          apiUnitConversion: 'not_applied', creditCeilingRequested: requestedCredit === '' ? null : Number(requestedCredit),
        },
        pendingAttachments: selectedFiles, constraints: raw('constraints'),
        approvals: { lyricGate: 'pending', directionGate: 'pending', generation: 'not_authorized' },
        source: 'manual-intake', createdAt: project?.musicIntake?.createdAt || at, updatedAt: at,
      };
      if (!project) {
        project = { id: D.uid('prj'), slug: '', title: intake.title, kind: 'music', specialtyId: 'music', assigneeId: 'manual', status: 'idea', priority: 'normal', progress: 0, manualProgress: 0, verifiedProductionCompletion: null, workflow: intake.workflow, versions: [], sample: publicDemo, registryRecord: true, createdAt: at, updatedAt: at, source: publicDemo ? 'public-demo-session' : 'Music Studio intake', notes: 'Evidence required before verified completion.' };
        S.projects.unshift(project);
      }
      project.title = intake.title;
      project.workflow = intake.workflow;
      project.musicIntake = intake;
      project.musicIntakeHistory = Array.isArray(project.musicIntakeHistory) ? project.musicIntakeHistory : [];
      project.musicIntakeHistory.push({ revision, savedAt: at, snapshot: intake });
      project.updatedAt = at;
      save();
      if(!publicDemo)folders.commit(project,'draft',{panel:'brief',text:JSON.stringify(intake,null,2),providers:['local']}).catch(()=>toast('نسخه در مرورگر باقی ماند. ثبت روی سرور انجام نشد.','warn'));
      toast(publicDemo ? 'draft نمونه فقط برای همین صفحه ثبت شد؛ persistence انجام نشد.' : 'draft intake و نسخهٔ آن در state مرورگر ثبت شد؛ dispatch انجام نشد.', 'ok');
      renderV7Studio('music');
    }, true);
  }

  if(window.__PORTAL_V6_TEST__)window.__PORTAL_V6_TEST_EXPORTS__={dateForDisplay,dateKeyInZone,pParts,localDateKey,isVideoVisible,stripBackupSecrets,validDateOnly,validateBackup,mergeBackupState,pageForStableId,verifyBackupBinaries,audioEstimateSummary,fa};
  /* ---------------------------------- init --------------------------------- */
  let resizeTimer = null;
  function bindStudioSound() {
    const button=$('#soundMode');
    if(window.__PORTAL_PUBLIC_DEMO__){button.hidden=true;return;}
    let sound,context;
    function tick(){
      if(!window.AudioContext)return;
      context??=new AudioContext();
      if(context.state==='suspended')context.resume().catch(()=>{});
      const t=context.currentTime,osc=context.createOscillator(),gain=context.createGain();
      osc.type='sine';
      osc.frequency.setValueAtTime(1150,t);
      osc.frequency.exponentialRampToValueAtTime(210,t+.046);
      gain.gain.setValueAtTime(.0001,t);
      gain.gain.exponentialRampToValueAtTime(.10,t+.002);
      gain.gain.exponentialRampToValueAtTime(.0001,t+.06);
      osc.connect(gain).connect(context.destination);osc.start(t);osc.stop(t+.061);
    }
    function paint(){
      button.setAttribute('aria-pressed',String(!!S.settings.sound));
      button.title=S.settings.sound?'قطع صدا':'فعال‌کردن صدای دکمه‌ها';
      button.firstElementChild.className='ph ph-speaker-'+(S.settings.sound?'high':'slash');
    }
    paint();
    button.onclick=()=>{S.settings.sound=!S.settings.sound;save();paint()};
    document.addEventListener('click',e=>{
      const control=e.target.closest('button,a,summary');
      if(!control||!S.settings.sound||(!document.body.classList.contains('route-home')&&!control.matches('.stellar')))return;
      if(!sound)return tick();
      sound.currentTime=0;
      sound.play().catch(tick);
    });
    return ()=>{sound=new Audio('assets/media/art-mode.mp3')};
  }
  // Revolve a stepped metal profile around Z. Project the mesh to a small
  // canvas so the controls work without a GPU context per navigation tile.
  function machineKey(slot){
    const canvas=document.createElement('canvas'),ctx=canvas.getContext('2d');
    if(!ctx)return;
    canvas.width=canvas.height=192;
    canvas.setAttribute('aria-hidden','true');
    const ink=getComputedStyle(slot).color.match(/[0-9]+/g)?.slice(0,3).map(Number);
    if(!ink||ink.length!==3)return;
    slot.append(canvas);slot.classList.add('machine-key');
    const profile=[[84,-16],[88,-11],[88,0],[86,4],[82,5],[74,5],[72,3],[71,1],[69,2],[68,6],[66,8],[62,8],[60,6],[59,5],[57,8],[55,10],[51,11],[0,13]];
    const count=80;
    const ring=Array.from({length:count+1},(_,i)=>[Math.cos(i*2*Math.PI/count),Math.sin(i*2*Math.PI/count)]);
    let tilt=0,pitch=.18,pressed=0,frame;
    function draw(){
      ctx.clearRect(0,0,192,192);
      const ca=Math.cos(tilt),sa=Math.sin(tilt),cb=Math.cos(pitch),sb=Math.sin(pitch);
      const project=([r,z],i)=>{
        if(r<=69)z-=pressed;
        const x=ring[i][0]*r,y=ring[i][1]*r,h=z*ca-x*sa;
        return [96+x*ca+z*sa,96+y*cb-h*sb];
      };
      for(let j=1;j<profile.length;j++){
        const a=profile[j-1],b=profile[j],dr=a[0]-b[0],dz=b[1]-a[1],norm=Math.hypot(dr,dz);
        const neon=j>=9&&j<=12;
        for(let i=0;i<count;i++){
          const [u,v]=ring[i],nx=dz*u/norm,ny=dz*v/norm,nz=dr/norm;
          const h=nz*ca-nx*sa,x=nx*ca+nz*sa,y=ny*cb-h*sb,z=ny*sb+h*cb;
          if(z<0)continue;
          const shine=Math.pow(Math.max(0,-.28*x-.38*y+.88*z),26);
          const light=Math.max(0,-.44*x-.78*y+.43*z);
          const value=8+(j<6?69:34)*light+130*shine+13*Math.max(0,x);
          const rgb=ink.map((c,k)=>Math.round(neon?c*(.65+.46*light)+130*shine:value+k*4+(j>=16?.06*c:0)));
          ctx.fillStyle=ctx.strokeStyle='rgb('+rgb.join(',')+')';
          ctx.lineWidth=.9;ctx.beginPath();
          ctx.moveTo(...project(a,i));ctx.lineTo(...project(a,i+1));
          ctx.lineTo(...project(b,i+1));ctx.lineTo(...project(b,i));ctx.closePath();
          ctx.fill();ctx.stroke();
        }
      }
    }
    draw();
    const tile=slot.closest('a');
    function change(x,y,down){
      if(document.body.classList.contains('reduced')||matchMedia('(prefers-reduced-motion: reduce)').matches)return;
      tilt=x;pitch=y;pressed=down;
      cancelAnimationFrame(frame);frame=requestAnimationFrame(draw);
    }
    tile.addEventListener('pointermove',e=>{
      if(e.pointerType!=='mouse')return;
      const r=tile.getBoundingClientRect();
      change(((e.clientX-r.left)/r.width-.5)*.62,.14+((e.clientY-r.top)/r.height-.5)*.44,pressed);
    });
    tile.addEventListener('pointerdown',()=>change(tilt,pitch,6));
    for(const event of ['pointerup','pointerleave','pointercancel','blur'])tile.addEventListener(event,()=>change(0,.18,0));
  }
  function decorateStudio(){
    paintLandscape();
    $$('.portraits a').forEach((a,i)=>{
      if(i===2||window.__PORTAL_PUBLIC_DEMO__)return;
      const label=document.createElement('span');
      label.className='portrait-label';label.textContent=a.getAttribute('aria-label');
      a.append(label);
    });
    $$('.landing-strip a').forEach((el,i)=>{
      el.insertAdjacentHTML('beforeend',tileArt(i));
      const m=MODULE_NAV.find(x=>x.href===el.getAttribute('href'));
      if(!m)return;
      const slot=el.querySelector('.landing-tile__icon');
      slot.textContent='';slot.classList.add('ph','ph-'+m.icon);machineKey(slot);
    });
    const launch=$('.panel-launch>span.ph');
    if(launch)machineKey(launch);
    const jump=$('.landing-actions .team-jump');
    if(jump)jump.onclick=e=>{
      e.preventDefault();
      $('#stageWrap').scrollIntoView({behavior:document.body.classList.contains('reduced')?'instant':'smooth'});
      $('#stageWrap a,#stageWrap button')?.focus({preventScroll:true});
    };
    for(const link of $$('[data-v7-nav]')){
      const item=MODULE_NAV.find(x=>x.id===link.dataset.v7Nav);
      if(!link.querySelector('i'))link.insertAdjacentHTML('afterbegin',`<i class="ph ph-${item?.icon||({home:'house',dashboard:'squares-four'}[link.dataset.v7Nav]||'circle')}" aria-hidden="true"></i>`);
    }
    const grid=$('.modnav__grid');
    if(grid){
      const sara=grid.firstElementChild;
      sara.insertAdjacentHTML('beforeend',lightThreads());
      if(!window.__PORTAL_PUBLIC_DEMO__)sara.insertAdjacentHTML('afterbegin','<img alt="" src="assets/media/sara.webp">');
      sara.insertAdjacentHTML('beforeend',`<small>${fa(S.tasks.filter(t=>t.status==='referred').length)} ارجاع</small>`);
    }
    const bar=$('.home-quick-nav');
    for(const el of $$('.landing-strip a,.landing-actions a,.modtile')){
      el.addEventListener('pointermove',e=>{
        if(e.pointerType!=='mouse'||!S.settings.motion||matchMedia('(prefers-reduced-motion: reduce)').matches)return;
        const box=el.getBoundingClientRect();
        el.style.setProperty('--beam-x',100*(e.clientX-box.left)/box.width+'%');
        el.style.setProperty('--beam-y',100*(e.clientY-box.top)/box.height+'%');
      });
    }
    if(bar)bar.insertAdjacentHTML('beforeend','<a href="#/analysis">تحلیل نرم‌افزار</a><a href="#/toop">توپ</a>');
  }

  const folders=window.createFolders?.({state:()=>S,api:v7Api,request:v7Fetch,esc,rail,fa,download,toast,save,show:openModal,modalHead,close:closeModal,render,agents:ASSIGNEES,sync:syncServerTasks,safeUrl:registrySafeUrl,verified:verifiedMusicAudio});
  function init() {
    updateClock(); setInterval(updateClock, 1000);
    const cb = $('#clockBtn'), wb = $('#weatherBtn');
    cb && cb.addEventListener('click', toggleCalendar);
    wb && wb.addEventListener('click', toggleWeather);
    $('#dataToolsBtn') && $('#dataToolsBtn').addEventListener('click', openImportHelp);
    $('#nightToggle') && $('#nightToggle').addEventListener('click', toggleNight);
    $('#motionToggle') && $('#motionToggle').addEventListener('click', toggleMotion);
    const stored = window.__PORTAL_PUBLIC_DEMO__ === true ? null : (() => { try { return localStorage.getItem(KEY); } catch (e) { return null; } })();
    if (!stored && window.matchMedia('(prefers-reduced-motion: reduce)').matches) S.settings.motion = false;
    applySettings();
    const useCustomSound=bindStudioSound();
    if(!window.__PORTAL_PUBLIC_DEMO__){
      v7Api('/api/v1/health').then(status=>{
        if(status.customUiSound)useCustomSound?.();
        if(status.mode==='synthetic')return;
        const b=document.createElement('button');b.className='btn btn--ghost btn--small';b.textContent='خروج';
        b.onclick=async()=>{const r=await fetch('/api/v1/auth/logout',{method:'POST'});if(r.ok)location.replace('/');else toast('خروج ناموفق بود.')};
        $('.topbar__tools').append(b);
      }).catch(()=>{});
    }
    render();
    if(!window.__PORTAL_PUBLIC_DEMO__){
      const initial=location.hash;
      folders.refresh().then(async()=>{
        folders.library?.board();folders.dashboard();
        if(['#/sara','#/tasks'].includes(initial.split('?')[0]))await syncServerTasks();
        if(initial===location.hash&&!document.activeElement?.matches('input,textarea,select')&&$('#modalRoot').hidden&&!['','#/','#/dashboard','#/toop','#/acceptance','#/stickers','#/accounting'].includes(initial.split('?')[0]))render();
      }).catch(()=>{});
    }
    initWeather();
    window.addEventListener('hashchange',render);
    document.addEventListener('visibilitychange',()=>{if(document.hidden)$$('video[data-src]').forEach(v=>v.pause());else resumeVisibleVideos();});
    window.addEventListener('online',()=>syncServerTasks());
    window.addEventListener('resize', () => {
      clearTimeout(resizeTimer);
      resizeTimer = setTimeout(() => {
        if (!location.hash || location.hash === '#/' || location.hash === '') { fitStage(); drawCables(); }
      }, 160);
    });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
