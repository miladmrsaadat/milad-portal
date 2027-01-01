(() => {
  'use strict';
  if (window.__PORTAL_PUBLIC_DEMO__) return;
  const endpoint = '/api/provider-registry';
  const byPanel = new Map(Object.entries({
    tech:'engineering',automation:'engineering',analysis:'engineering',connections:'engineering',
    tools:'engineering',cyber:'engineering',music:'m14',atelier:'m14',film:'m15',graphic:'m15',
    'google-studios':'m15','output-import':'m15',gallery:'m15','production-analytics':'m15',
    'prompt-hub':'prompts',content:'prompts',ideas:'research',news:'research',market:'research',
    uiux:'design',medical:'medical',toop:'research',acceptance:'engineering'
  }));
  function initialProject() {
    const [page,id] = location.hash.slice(2).split('?')[0].split('/');
    const explicit = page === 'project' ? id : new URLSearchParams(location.hash.split('?')[1]).get('project');
    if (['barbverse-content','barbverse-online','echo-shift','shahgol','m14','m15'].includes(explicit)) return explicit;
    const key = page === 'project' ? window.portalToolProject?.(id) : page === 'specialty' ? id : page;
    return byPanel.get(key) || 'operations';
  }
  const rail = document.querySelector('.v7-rail');
  const host = rail || document.querySelector('header nav, header');
  if (!host) return;
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'pt-trigger';
  button.setAttribute('aria-haspopup','dialog');
  button.innerHTML = '<span aria-hidden="true">⌘</span> ابزارها';
  if (rail) rail.querySelector('[data-v7-nav="dashboard"]').after(button);
  else host.append(button);
  const drawer = document.createElement('dialog');
  drawer.id = 'provider-tools';
  drawer.dir = 'rtl';
  drawer.setAttribute('aria-labelledby','pt-title');
  drawer.innerHTML = `
    <div class="pt-top"><div><small dir="ltr">MILAD AI TEAM</small><h2 id="pt-title">ابزارهای پروژه</h2></div>
      <button type="button" data-close-tools aria-label="بستن ابزارها">×</button></div>
    <section><label>حوزهٔ پروژه<select id="pt-project"></select></label>
    <label>نوع کار<select id="pt-task"></select></label>
    <label>ابزار منتخب<select id="pt-tool" dir="auto"></select></label>
    <article><strong id="pt-name" dir="auto"></strong><p id="pt-note"></p>
      <p>هزینه تأیید نشده است. بررسی فقط روی این میزبان انجام می‌شود و هیچ داده‌ای به سرویس بیرونی نمی‌فرستد.</p></article>
    <button id="pt-check">بررسی اتصال و آماده‌سازی پرامپت</button>
    <button id="pt-stop" hidden>لغو بررسی</button>
    <p role="status" id="pt-state"></p>
    <div id="pt-manual" hidden>
      <label>پرامپت تحویل دستی<textarea readonly dir="auto" rows="5"></textarea></label>
      <button id="pt-copy">کپی پرامپت</button>
      <a href="https://chatgpt.com/" target="_blank" rel="noopener noreferrer">باز کردن ChatGPT ↗</a>
    </div></section>`;
  const get = selector => drawer.querySelector(selector);
  const project=get('#pt-project'), task=get('#pt-task'), tool=get('#pt-tool');
  const state=get('#pt-state'), check=get('#pt-check'), stop=get('#pt-stop'), prompt=get('textarea');
  let catalog, controller, requestId, resultText;
  function reset() {
    controller?.abort();
    controller = null;
    check.disabled = true;
    stop.hidden = true;
    get('#pt-manual').hidden = true;
    prompt.value = state.textContent = '';
  }
  function selectTool() {
    reset();
    requestId = null;
    const provider = catalog.routes[task.selectedIndex]?.providers[tool.selectedIndex];
    get('#pt-name').textContent = provider?.displayName || '';
    get('#pt-note').textContent = provider ? provider.constraints : '';
    if (!provider) return;
    state.textContent = provider.connectionStatus === 'not_connected' ? 'متصل نیست' : 'اتصال تأیید نشده است';
    check.disabled = false;
  }
  function selectTask() {
    const route = catalog.routes[task.selectedIndex];
    tool.replaceChildren(...(route?.providers || []).map((p,i) =>
      new Option((i ? 'جایگزین' : 'پیشنهادی') + ' · ' + p.displayName,p.providerId)));
    selectTool();
  }
  async function load(id) {
    reset();
    controller = new AbortController();
    const {signal} = controller;
    project.replaceChildren();
    task.replaceChildren();
    tool.replaceChildren();
    get('#pt-name').textContent = get('#pt-note').textContent = '';
    state.textContent = 'در حال خواندن مسیرها…';
    try {
      const response = await fetch(endpoint+'?projectId='+encodeURIComponent(id),{signal,cache:'no-store'});
      if (!response.ok) throw Error();
      const data = await response.json();
      if (signal.aborted) return;
      catalog = data;
      project.replaceChildren(...data.projects.map(p=>new Option(p.label,p.id)));
      project.value = data.projectId;
      task.replaceChildren(...data.routes.map(r=>new Option(r.label,r.capability)));
      selectTask();
    } catch {
      if (!signal.aborted) state.textContent = 'مسیرها در دسترس نیستند. اتصال و نشست مالک را بررسی کنید.';
    }
  }
  // The host can own another dialog (e.g. MiladPass). Keep the drawer detached while idle.
  function openTools() {
    if (drawer.open) return;
    document.body.append(drawer);
    drawer.showModal();
    load(initialProject());
  }
  button.onclick = openTools;
  if (rail) document.addEventListener('click', event => {
    if (event.target.closest('[data-open-tools]')) openTools();
  });
  get('[data-close-tools]').onclick = () => drawer.close();
  drawer.onclose = () => {
    if (!drawer.open) { reset(); drawer.remove(); }
  };
  window.addEventListener('hashchange',()=>drawer.close());
  project.onchange = () => load(project.value);
  task.onchange = selectTask;
  tool.onchange = selectTool;
  stop.onclick = () => {reset();check.disabled=false;state.textContent='بررسی لغو شد.';};
  check.onclick = async () => {
    reset();
    controller = new AbortController();
    const {signal} = controller;
    stop.hidden = false;
    state.textContent = 'در حال بررسی مجوز محلی…';
    requestId ||= Array.from(crypto.getRandomValues(new Uint32Array(4)),x=>x.toString(16).padStart(8,'0')).join('');
    const body = JSON.stringify({projectId:project.value,capability:task.value,providerId:tool.value,requestId});
    try {
      const res = await fetch(endpoint+'/preflight',{method:'POST',headers:{'Content-Type':'application/json'},body,signal});
      if (res.status===429) {
        const delay = Math.min(300,Math.max(1,Number(res.headers.get('Retry-After')) || 60));
        state.textContent = 'محدودیت درخواست. پس از '+delay+' ثانیه دوباره بررسی کنید.';
        stop.hidden = true;
        await new Promise(resolve=>{
          const timer=setTimeout(resolve,delay*1000);
          signal.addEventListener('abort',()=>{clearTimeout(timer);resolve();},{once:true});
        });
        return;
      }
      if (!res.ok) throw Error();
      const data = await res.json();
      if (signal.aborted) return;
      if (data.executed !== false || data.mode !== 'manual_handoff' || !data.prompt) throw Error();
      resultText = 'متصل نیست · تحویل دستی · اجرا نشده · '+data.correlationId;
      state.textContent = resultText;
      get('#pt-manual').hidden = false;
      prompt.value = data.prompt;
      prompt.scrollIntoView({block:'nearest'});
    } catch {
      if (!signal.aborted) state.textContent = 'بررسی ناموفق بود. اتصال را بررسی و دوباره تلاش کنید.';
    } finally {
      if (!signal.aborted) { check.disabled=false;stop.hidden=true; }
    }
  };
  get('#pt-copy').onclick = async () => {
    const value = prompt.value;
    try {
      await navigator.clipboard.writeText(value);
      if (value===prompt.value) state.textContent = 'کپی شد · '+resultText;
    } catch {
      if (value===prompt.value) {prompt.select();state.textContent='متن را دستی کپی کنید. اجرا نشده است.';}
    }
  };
})();
