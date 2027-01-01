/* Toop inbox: drop anything, it becomes a row inside a category folder. */
window.renderToopBox = function (host, { fetcher, toast }) {
  const demo = window.__PORTAL_PUBLIC_DEMO__ === true;
  const kinds = { image: 'عکس', video: 'ویدیو', audio: 'صدا', pdf: 'PDF', link: 'لینک', text: 'متن', file: 'فایل' };
  const marks = { image: '🖼', video: '🎬', audio: '🎵', pdf: '📄', link: '🔗', text: '✍', file: '📦' };
  const el = (tag, props = {}, ...children) => { const node = Object.assign(document.createElement(tag), props); node.append(...children.filter(Boolean)); return node; };
  const ball = el('button', { type: 'button', className: 'tb-ball', title: 'فایل را اینجا رها کن' });
  ball.setAttribute('aria-label', 'توپ: انتخاب فایل');
  const picker = el('input', { type: 'file', multiple: true, hidden: true, id: 'tbFiles' });
  const folderPicker = el('input', { type: 'file', webkitdirectory: true, hidden: true, id: 'tbFolder' });
  const note = el('textarea', { className: 'input', rows: 3, id: 'tbText', placeholder: 'لینک، کپشن یا متن را اینجا بچسبان…' });
  note.setAttribute('aria-label', 'متن یا لینک برای توپ');
  const addText = el('button', { type: 'button', className: 'btn btn--solid', textContent: 'بده به توپ' });
  const addFolder = el('button', { type: 'button', className: 'btn btn--ghost', textContent: 'انتخاب یک پوشه' });
  const vacuum = el('button', { type: 'button', className: 'btn btn--ghost tb-vacuum', textContent: '🧹 جاروبرقی صفحه' });
  vacuum.title = 'همه‌ی لینک‌های قابل مشاهده‌ی این صفحه را جمع می‌کند و داخل توپ می‌اندازد';
  const exportBtn = el('button', { type: 'button', className: 'btn btn--ghost', textContent: 'خروجی فهرست توپ' });
  const status = el('output', { className: 'tb-status' }); status.setAttribute('role', 'status');
  const search = el('input', { className: 'input', type: 'search', id: 'tbSearch', placeholder: 'جست‌وجو در همه‌ی ذخیره‌ها' });
  search.setAttribute('aria-label', 'جست‌وجو در توپ');
  const shelves = el('div', { className: 'tb-shelves' }), rows = el('div', { className: 'tb-rows' });
  const providersBox = el('details', { className: 'tb-providers' }, el('summary', { textContent: 'منبع‌ها و وضعیت اتصال' }));
  const catBox = el('details', { className: 'tb-catbox' }, el('summary', { textContent: 'ویرایش دسته‌ها (نام، آیکون، رنگ و ترتیب)' }));
  const chips = el('div', { className: 'tb-chips', role: 'group' }); chips.setAttribute('aria-label', 'نمای سریع توپ');
  const norm = value => String(value || '').toLocaleLowerCase('fa').replace(/[يى]/g, 'ی').replace(/ك/g, 'ک').replace(/ة/g, 'ه').replace(/[\u064b-\u0652\u0670]/g, '').replace(/\u200c/g, ' ').replace(/\s+/g, ' ').trim();
  const root = el('section', { className: 'tb' },
    el('div', { className: 'tb-intake' }, ball, el('div', { className: 'tb-fields' }, note, el('div', { className: 'tb-actions' }, addText, addFolder, vacuum, exportBtn), status)),
    picker, folderPicker, search, chips, shelves, providersBox, catBox, rows);
  host.prepend(root);
  if (demo) { status.textContent = 'در نسخه‌ی نمایشی ذخیره خاموش است.'; addText.disabled = addFolder.disabled = ball.disabled = vacuum.disabled = exportBtn.disabled = true; }

  let data = { items: [], categories: [] }, providers = null, open = '', view = 'all', expandedId = '', projects = null;
  const api = async (url, options) => (await fetcher('/api/v1/toop-box' + url, options)).json();
  const catOf = item => data.categories.find(c => c.id === item.categoryId) || { id: 'inbox', title: item.category || 'صندوق ورودی', icon: '📥', accent: '#94a3b8' };
  const refresh = async () => {
    if (!demo) {
      data = await api('');
      try { providers = (await api('/providers')).providers; } catch (_) { providers = null; }
    }
    draw(); drawProviders(); drawCatEditor();
  };

  async function thumbnail(source, isVideo) {
    const url = URL.createObjectURL(source);
    try {
      const media = document.createElement(isVideo ? 'video' : 'img');
      await new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(Error('timeout')), 8000);
        media.onerror = () => { clearTimeout(timer); reject(Error('decode')); };
        if (isVideo) { media.muted = true; media.preload = 'auto'; media.onloadeddata = () => { media.onseeked = () => { clearTimeout(timer); resolve(); }; media.currentTime = Math.min(1, (media.duration || 2) / 2); }; }
        else media.onload = () => { clearTimeout(timer); resolve(); };
        media.src = url;
      });
      const canvas = el('canvas', { width: 240, height: 180 });
      const w = media.videoWidth || media.naturalWidth, h = media.videoHeight || media.naturalHeight, scale = Math.max(240 / w, 180 / h);
      canvas.getContext('2d').drawImage(media, (240 - w * scale) / 2, (180 - h * scale) / 2, w * scale, h * scale);
      return canvas.toDataURL('image/webp', .72);
    } finally { URL.revokeObjectURL(url); }
  }
  function swallow(label) {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const ghost = el('span', { className: 'tb-ghost', textContent: label.slice(0, 28) });
    ball.append(ghost); ghost.addEventListener('animationend', () => ghost.remove());
  }
  async function addOne(text, source = 'manual', importProvider = null) { swallow(text); return api('', { method: 'POST', body: JSON.stringify({ text, source, importProvider }) }); }
  async function addFile(file, caption) {
    swallow(file.name);
    const result = await api('/file', { method: 'POST', body: file, headers: { 'content-type': 'application/octet-stream', 'x-toop-name': encodeURIComponent(file.name), 'x-toop-note': encodeURIComponent(caption.slice(0, 4000)) } });
    if (!result.duplicate && ['image', 'video'].includes(result.item.kind)) {
      try { await api('/item/' + result.item.id, { method: 'PATCH', body: JSON.stringify({ thumb: await thumbnail(file, result.item.kind === 'video') }) }); } catch (_) { /* the type mark stays as the cover */ }
    }
    return result;
  }
  async function take(files, text = '') {
    if (demo) return;
    const jobs = [];
    const queueText = (label, value, source = 'import', provider = null) => { if (value && value.trim()) jobs.push([label, () => addOne(value.trim().slice(0, 20000), source, provider)]); };
    const queueLines = (label, value, provider = 'local-files') => {
      const lines = String(value || '').split(/\r?\n/).map(x => x.trim()).filter(Boolean);
      const urls = lines.filter(x => /^https?:\/\/\S+$/.test(x));
      if (urls.length > 1 && urls.length === lines.length) urls.forEach(u => queueText(u, u, 'import', provider));
      else queueText(label, value, 'import', provider);
    };
    let added = 0, known = 0, failed = [];
    for (const file of files) {
      if (/\.html?$/i.test(file.name) && file.size < 20e6) {
        const source = await file.text();
        if (source.includes('NETSCAPE-Bookmark-file-1')) {
          for (const a of new DOMParser().parseFromString(source, 'text/html').querySelectorAll('a[href^="http"]')) jobs.push([a.textContent, () => addOne((a.textContent + '\n' + a.href).trim(), 'import', 'chrome-bookmarks')]);
          continue;
        }
      }
      if (/\.(json|csv|md|txt)$/i.test(file.name) && file.size < 30e6) {
        const source = await file.text();
        if (/\.json$/i.test(file.name)) {
          try {
            const parsed = JSON.parse(source);
            if (parsed && parsed.app === 'milad-toop' && Array.isArray(parsed.items)) { jobs.push([file.name, () => api('/import', { method: 'POST', body: JSON.stringify({ items: parsed.items, taxonomy: parsed.taxonomy }) }).then(r => ({ duplicate: !r.added }))]); continue; }
            const messages = parsed && Array.isArray(parsed.messages) ? parsed.messages : Array.isArray(parsed) ? parsed : null;
            if (messages) { // Telegram Desktop export or a plain array of records
              for (const m of messages.slice(0, 5000)) {
                const body = typeof m === 'string' ? m : typeof m.text === 'string' ? m.text : Array.isArray(m.text) ? m.text.map(x => typeof x === 'string' ? x : x.text || '').join('') : [m.title, m.url || m.link, m.description].filter(Boolean).join('\n');
                queueText(file.name, body, 'import', Array.isArray(parsed.messages) ? 'telegram' : 'generic');
              }
              continue;
            }
          } catch (_) { /* fall through: stored as a plain file */ }
        } else if (/\.csv$/i.test(file.name)) {
          for (const line of source.split(/\r?\n/).slice(0, 5000)) { const url = (line.match(/https?:\/\/[^,;\s"]+/) || [])[0]; if (url) queueText(url, line.replace(/[,;"]/g, ' ').trim(), 'import', 'local-files'); }
          continue;
        } else { queueLines(file.name, source); continue; }
      }
      // A single file plus typed text is one post: picture and caption stay together.
      jobs.push([file.name, () => addFile(file, files.length === 1 ? text : '')]);
    }
    if (text && files.length !== 1) queueLines('متن', text, null);
    for (const [index, [name, job]] of jobs.entries()) {
      status.textContent = `در حال بلعیدن ${(index + 1).toLocaleString('fa-IR')} از ${jobs.length.toLocaleString('fa-IR')}…`;
      try { (await job()).duplicate ? known++ : added++; }
      catch (e) { failed.push(name + ': ' + e.message); }
    }
    status.textContent = `${added.toLocaleString('fa-IR')} مورد اضافه شد` + (known ? ` · ${known.toLocaleString('fa-IR')} مورد از قبل بود` : '') + (failed.length ? ` · ثبت نشد: ${failed.slice(0, 3).join('، ')}` : '');
    if (!failed.length) note.value = '';
    await refresh();
  }
  async function walk(entry) {
    if (entry.isFile) return [await new Promise((ok, no) => entry.file(ok, no))];
    const reader = entry.createReader(), out = [];
    for (;;) {
      const batch = await new Promise((ok, no) => reader.readEntries(ok, no));
      if (!batch.length) return out;
      for (const child of batch) if (!child.name.startsWith('.')) out.push(...await walk(child));
    }
  }
  root.ondragover = e => { e.preventDefault(); ball.classList.add('is-hungry'); };
  root.ondragleave = e => { if (!root.contains(e.relatedTarget)) ball.classList.remove('is-hungry'); };
  root.ondrop = async e => {
    e.preventDefault(); ball.classList.remove('is-hungry');
    const entries = [...e.dataTransfer.items].map(i => i.webkitGetAsEntry && i.webkitGetAsEntry()).filter(Boolean);
    const dropped = [...e.dataTransfer.files], text = e.dataTransfer.getData('text/uri-list') || e.dataTransfer.getData('text/plain');
    try {
      const list = entries.length ? (await Promise.all(entries.map(walk))).flat() : dropped;
      if (list.length) await take(list, note.value.trim()); else if (text) await take([], text);
    } catch (err) { toast(err.message, 'warn'); }
  };
  root.onpaste = e => { const list = [...e.clipboardData.files]; if (list.length) { e.preventDefault(); take(list, note.value.trim()); } };
  ball.onclick = () => picker.click();
  addFolder.onclick = () => folderPicker.click();
  picker.onchange = () => { take([...picker.files], note.value.trim()); picker.value = ''; };
  folderPicker.onchange = () => { take([...folderPicker.files].filter(f => !f.name.startsWith('.'))); folderPicker.value = ''; };
  addText.onclick = () => { const text = note.value.trim(); if (text) take([], text); else status.textContent = 'اول لینک یا متن را بنویس.'; };
  search.oninput = () => draw();
  vacuum.onclick = async () => {
    if (demo) return;
    const seen = new Set(), found = [];
    for (const a of document.querySelectorAll('a[href^="http"]')) {
      if (root.contains(a) || !a.offsetParent) continue;
      const href = a.href.split('#')[0];
      if (seen.has(href)) continue;
      seen.add(href);
      found.push(((a.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 120) + '\n' + href).trim());
      if (found.length >= 100) break;
    }
    const selected = String(getSelection() || '').trim();
    if (selected) found.unshift(selected.slice(0, 4000));
    if (!found.length) { status.textContent = 'جاروبرقی چیزی روی این صفحه پیدا نکرد.'; return; }
    if (!confirm(found.length.toLocaleString('fa-IR') + ' مورد از این صفحه داخل توپ انداخته شود؟')) return;
    ball.classList.add('is-hungry');
    let added = 0, known = 0;
    for (const [index, value] of found.entries()) {
      status.textContent = `جاروبرقی: ${(index + 1).toLocaleString('fa-IR')} از ${found.length.toLocaleString('fa-IR')}…`;
      try { (await addOne(value, 'vacuum')).duplicate ? known++ : added++; } catch (_) { /* counted below by difference */ }
    }
    ball.classList.remove('is-hungry');
    status.textContent = `جاروبرقی تمام شد: ${added.toLocaleString('fa-IR')} مورد تازه` + (known ? ` · ${known.toLocaleString('fa-IR')} مورد از قبل بود` : '');
    await refresh();
  };
  exportBtn.onclick = async () => {
    const bundle = await api('/export');
    const url = URL.createObjectURL(new Blob([JSON.stringify(bundle, null, 2)], { type: 'application/json' }));
    el('a', { href: url, download: 'milad-toop-backup.json' }).click();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
    toast('فهرست توپ دانلود شد. فایل‌ها در پشتیبان رمزدار میزبان قرار می‌گیرند.');
  };

  async function openFile(item) {
    const blob = await (await fetcher('/api/v1/toop-box/file/' + item.id)).blob();
    const url = URL.createObjectURL(blob);
    const view = /^(image|video|audio)\/|^application\/pdf$/.test(item.file.mime);
    el('a', view ? { href: url, target: '_blank', rel: 'noopener' } : { href: url, download: item.file.name }).click();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  }
  const sourceLabels = { manual: 'دستی', vacuum: 'جاروبرقی صفحه', import: 'واردشده', clipboard: 'کلیپ‌بورد', file: 'فایل' };
  async function loadProjects() {
    if (projects || demo) return projects || [];
    try { const data = await (await fetcher('/api/v1/projects')).json(); projects = Array.isArray(data.projects) ? data.projects : []; }
    catch (_) { projects = []; }
    return projects;
  }
  const converting = new Set();
  async function convert(item, mode) {
    const key = item.id + ':' + mode;
    if (converting.has(key)) return;
    converting.add(key);
    let result;
    try {
      result = await api('/item/' + item.id + '/convert', { method: 'POST', body: JSON.stringify({ mode }) });
      projects = null;
      if(result.local || !result.receipt?.id || result.item?.conversionReceipts?.[mode]!==result.receipt.id){
        toast(result.local?'فقط محلی ذخیره شد؛ رسید پورتال ندارد.':'پیوند موجود است؛ رسید تبدیل تأیید نشد.','warn');
        await refresh().catch(()=>toast('فهرست تازه نشد.','warn'));
        return;
      }
      toast(result.duplicate ? 'پیوند قبلی بازیابی شد' : mode === 'task' ? 'تسک در پورتال ساخته شد' : 'پروژه در پورتال ساخته و وصل شد');
      await refresh();
    } catch (err) {
      toast(result ? 'تبدیل ثبت شد، فهرست تازه نشد. ' + err.message : err.message + ' پس از بررسی اتصال، همین تبدیل را دوباره بزنید.', 'warn');
    } finally {
      converting.delete(key);
    }
  }
  function panel(item, patch, act) {
    const list = Array.isArray(item.checklist) ? item.checklist : [];
    const saveList = next => patch({ checklist: next });
    const checks = el('div', { className: 'tb-checks' }, ...list.map(entry => {
      const box = el('input', { type: 'checkbox', checked: !!entry.done });
      box.setAttribute('aria-label', entry.text);
      box.onchange = () => saveList(list.map(x => x.id === entry.id ? { ...x, done: box.checked } : x));
      const del = el('button', { type: 'button', className: 'btn btn--small btn--ghost', textContent: 'حذف' });
      del.onclick = () => saveList(list.filter(x => x.id !== entry.id));
      return el('label', { className: 'tb-check' + (entry.done ? ' is-done' : '') }, box, el('span', { textContent: entry.text, dir: 'auto' }), del);
    }));
    const newCheck = el('input', { className: 'input', maxLength: 300, placeholder: 'قدم بعدی را بنویس…' });
    newCheck.setAttribute('aria-label', 'قدم تازه‌ی چک‌لیست');
    const addCheck = act('افزودن قدم', () => { const text = newCheck.value.trim(); if (text) return saveList([...list, { id: 'chk_' + Math.random().toString(16).slice(2, 14), text, done: false }]); });
    newCheck.onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); addCheck.click(); } };
    const sync = el('input', { type: 'checkbox', checked: !!item.progressFromChecklist });
    sync.onchange = () => patch({ progressFromChecklist: sync.checked });
    const desc = el('textarea', { className: 'input tb-area', rows: 4, value: item.text || '', dir: 'auto', placeholder: 'توضیح یا متن کامل…' });
    desc.setAttribute('aria-label', 'توضیح');
    const promptText = item.prompt || (item.categoryId === 'prompts' ? item.text || '' : '');
    const prompt = el('textarea', { className: 'input tb-area', rows: 4, value: promptText, dir: 'auto', placeholder: 'پرامپت آماده‌ی کپی…' });
    prompt.setAttribute('aria-label', 'پرامپت');
    const tags = el('input', { className: 'input', value: (item.tags || []).join('، '), placeholder: 'برچسب‌ها با ویرگول' });
    tags.setAttribute('aria-label', 'برچسب‌ها');
    const projectSelect = el('select', { className: 'select' }, el('option', { value: '', textContent: 'بدون پروژه' }));
    projectSelect.setAttribute('aria-label', 'پروژه‌ی پورتال');
    const manual = el('input', { className: 'input', value: item.linkedProjectId ? '' : item.linkedProjectTitle || '', placeholder: 'یا عنوان پروژه را دستی بنویس' });
    manual.setAttribute('aria-label', 'عنوان دستی پروژه');
    manual.setAttribute('list', 'tbProjects-' + item.id);
    const datalist = el('datalist', { id: 'tbProjects-' + item.id });
    loadProjects().then(found => {
      projectSelect.replaceChildren(el('option', { value: '', textContent: 'بدون پروژه' }),
        ...found.map(p => el('option', { value: p.id, textContent: p.title, selected: p.id === item.linkedProjectId })));
      datalist.replaceChildren(...found.map(p => el('option', { value: p.title })));
    });
    const attach = act('وصل‌کردن به پروژه', async () => {
      const found = (projects || []).find(p => p.id === projectSelect.value) || (projects || []).find(p => p.title === manual.value.trim());
      if (found) return patch({ linkedProjectId: found.id, linkedProjectTitle: found.title });
      if (manual.value.trim()) return patch({ linkedProjectId: null, linkedProjectTitle: manual.value.trim() });
      return patch({ linkedProjectId: null, linkedProjectTitle: '' });
    });
    const preview = item.thumb ? el('img', { className: 'tb-preview', src: item.thumb, alt: '' })
      : item.file && /^(video|audio)\//.test(item.file.mime) ? act(item.kind === 'video' ? 'پخش ویدیو' : 'پخش صدا', () => openFile(item))
      : null;
    return el('div', { className: 'tb-panel' },
      el('p', { className: 'tb-source', textContent: 'منبع: ' + (sourceLabels[item.source] || item.source || 'دستی') + ' · ' + kinds[item.kind] + ' · ' + new Date(item.createdAt).toLocaleDateString('fa-IR') + (item.file ? ' · ' + item.file.name : '') }),
      preview,
      item.link ? el('a', { href: item.link, target: '_blank', rel: 'noopener noreferrer', textContent: item.link, dir: 'ltr', className: 'tb-link' }) : null,
      el('label', { className: 'tb-label', textContent: 'توضیح / متن کامل' }), desc,
      el('div', { className: 'tb-actions' }, act('ذخیره‌ی توضیح', () => patch({ text: desc.value }))),
      el('label', { className: 'tb-label', textContent: 'پرامپت' }), prompt,
      el('div', { className: 'tb-actions' },
        act('ذخیره‌ی پرامپت', () => patch({ prompt: prompt.value })),
        act('کپی پرامپت', async () => { await navigator.clipboard.writeText(prompt.value); toast('پرامپت کپی شد'); })),
      el('label', { className: 'tb-label', textContent: 'برچسب‌ها' }), tags,
      el('div', { className: 'tb-actions' }, act('ذخیره‌ی برچسب‌ها', () => patch({ tags: tags.value.split(/[،,]/).map(t => t.trim()).filter(Boolean) }))),
      el('label', { className: 'tb-label', textContent: 'چک‌لیست' + (list.length ? ' (' + list.filter(x => x.done).length.toLocaleString('fa-IR') + ' از ' + list.length.toLocaleString('fa-IR') + ')' : '') }),
      checks,
      el('div', { className: 'tb-check-add' }, newCheck, addCheck),
      el('label', { className: 'tb-sync' }, sync, el('span', { textContent: 'پیشرفت از چک‌لیست حساب شود' })),
      el('label', { className: 'tb-label', textContent: 'پروژه‌ی مرتبط' }),
      el('div', { className: 'tb-project' }, projectSelect, manual, datalist, attach),
      item.linkedProjectTitle ? el('p', { className: 'tb-linked', textContent: 'وصل است به: ' + item.linkedProjectTitle + (item.linkedProjectId ? '' : ' (عنوان دستی)') }) : null,
      el('div', { className: 'tb-actions tb-convert' },
        item.convertedTaskId ? el('a', { className: 'tb-done-chip', href: '#/tasks?focus=' + encodeURIComponent(item.convertedTaskId), textContent: 'مشاهدهٔ تسک' }) : act('تبدیل به تسک', () => convert(item, 'task')),
        item.linkedProjectId ? el('a', { className: 'tb-done-chip', href: '#/project/' + encodeURIComponent(item.linkedProjectId), textContent: 'مشاهدهٔ پروژه' }) : act('تبدیل به پروژه', () => convert(item, 'project')),
        ...Object.entries(item.conversionReceipts || {}).map(([mode, receipt]) => act('کپی رسید ' + (mode === 'task' ? 'تسک' : 'پروژه'), async () => {
          await navigator.clipboard.writeText(receipt);
          toast('رسید کپی شد');
        }))));
  }
  function row(item) {
    const cover = item.thumb ? el('img', { src: item.thumb, alt: '' }) : el('span', { textContent: marks[item.kind] });
    const title = el('input', { className: 'tb-title', value: item.title, maxLength: 180, dir: 'auto' }); title.setAttribute('aria-label', 'عنوان');
    const category = el('select', { className: 'select' }, ...data.categories.map(c => el('option', { value: c.id, textContent: c.icon + ' ' + c.title, selected: c.id === item.categoryId }))); category.setAttribute('aria-label', 'دسته');
    const patch = async body => { if (demo) { toast('در نسخه‌ی نمایشی ذخیره خاموش است.', 'warn'); return; } try { await api('/item/' + item.id, { method: 'PATCH', body: JSON.stringify(body) }); await refresh(); } catch (e) { toast(e.message, 'warn'); } };
    title.onchange = () => patch({ title: title.value });
    category.onchange = () => patch({ categoryId: category.value });
    const fav = el('button', { type: 'button', className: 'btn btn--small btn--ghost', textContent: item.favorite ? '★ علاقه‌مندی' : '☆ علاقه‌مندی' });
    fav.setAttribute('aria-pressed', String(!!item.favorite));
    fav.onclick = () => patch({ favorite: !item.favorite });
    const priority = el('select', { className: 'select' }, ...[['low', 'اولویت کم'], ['normal', 'اولویت عادی'], ['high', 'اولویت بالا']].map(([v, l]) => el('option', { value: v, textContent: l, selected: v === (item.priority || 'normal') })));
    priority.setAttribute('aria-label', 'اولویت');
    priority.onchange = () => patch({ priority: priority.value });
    const rail = el('div', { className: 'tb-rail' });
    if (item.progress === null || item.progress === undefined) {
      const start = el('button', { type: 'button', className: 'btn btn--small btn--ghost', textContent: 'فعال‌کردن ریل پیشرفت' });
      start.onclick = () => patch({ progress: 0 });
      rail.append(start);
    } else {
      const bar = el('div', { className: 'tb-rail__bar' }, el('i', {}));
      bar.firstChild.style.width = item.progress + '%';
      const range = el('input', { type: 'range', min: 0, max: 100, value: item.progress });
      range.setAttribute('aria-label', 'پیشرفت');
      const pct = el('b', { textContent: item.progress.toLocaleString('fa-IR') + '٪' });
      range.oninput = () => { bar.firstChild.style.width = range.value + '%'; pct.textContent = Number(range.value).toLocaleString('fa-IR') + '٪'; };
      range.onchange = () => patch({ progress: Number(range.value) });
      rail.append(bar, range, pct);
    }
    const act = (label, run) => { const b = el('button', { type: 'button', className: 'btn btn--small btn--ghost', textContent: label }); b.onclick = () => Promise.resolve().then(run).catch(e => toast(e.message, 'warn')); return b; };
    const expanded = expandedId === item.id;
    const toggle = el('button', { type: 'button', className: 'btn btn--small btn--ghost tb-toggle', textContent: expanded ? 'بستن جزئیات' : 'جزئیات' });
    toggle.setAttribute('aria-expanded', String(expanded));
    toggle.onclick = () => { expandedId = expanded ? '' : item.id; draw(); };
    const checkCount = (item.checklist || []).length;
    return el('article', { className: 'tb-row' + (expanded ? ' is-expanded' : '') },
      el('div', { className: 'tb-cover' }, cover),
      el('div', { className: 'tb-body' }, title,
        el('div', { className: 'tb-meta' }, el('b', { textContent: kinds[item.kind] }), el('time', { textContent: new Date(item.createdAt).toLocaleDateString('fa-IR') }), category, priority, fav, toggle,
          checkCount ? el('span', { className: 'tb-chip-static', textContent: '☑ ' + (item.checklist.filter(x => x.done).length).toLocaleString('fa-IR') + '/' + checkCount.toLocaleString('fa-IR') }) : null,
          item.linkedProjectTitle ? el('span', { className: 'tb-chip-static', textContent: 'پروژه: ' + item.linkedProjectTitle }) : null,
          item.convertedTaskId ? el('span', { className: 'tb-chip-static', textContent: '✓ تسک' }) : null),
        rail,
        expanded ? panel(item, patch, act) : null,
        !expanded && item.link ? el('a', { href: item.link, target: '_blank', rel: 'noopener noreferrer', textContent: item.link, dir: 'ltr', className: 'tb-link' }) : null,
        el('div', { className: 'tb-actions' },
          item.file ? act('باز کردن فایل', () => openFile(item)) : null,
          item.text || item.link ? act('کپی', async () => { await navigator.clipboard.writeText([item.text, item.link].filter(Boolean).join('\n')); toast('کپی شد'); }) : null,
          act('برداشتن از فهرست', async () => { if (!confirm('از فهرست برداشته شود؟ فایل روی سیستم می‌ماند.')) return; await api('/item/' + item.id, { method: 'DELETE' }); await refresh(); }))));
  }
  function draw() {
    const q = norm(search.value);
    const views = [['all', 'همه'], ['ranked','۱۰ پیشنهاد'], ['favorite', '★ علاقه‌مندی‌ها'], ['nearly', 'نزدیک آماده (۷۵ تا ۹۹٪)'], ['high', 'اولویت بالا'], ['vacuum', 'جاروبرقی‌شده‌ها']];
    chips.replaceChildren(...views.map(([key, label]) => {
      const chip = el('button', { type: 'button', className: 'tb-chip' + (view === key ? ' is-on' : ''), textContent: label });
      chip.setAttribute('aria-pressed', String(view === key));
      chip.onclick = () => { view = key; draw(); };
      return chip;
    }));
    shelves.replaceChildren(...data.categories.map(cat => {
      const list = data.items.filter(x => x.categoryId === cat.id);
      if (!list.length) return null;
      const art = list.find(x => x.thumb);
      const card = el('button', { type: 'button', className: 'tb-folder' + (open === cat.id ? ' is-open' : '') },
        art ? el('img', { src: art.thumb, alt: '' }) : el('span', { textContent: cat.icon }),
        el('strong', { textContent: cat.title }), el('small', { textContent: list.length.toLocaleString('fa-IR') + ' مورد' }));
      card.style.setProperty('--tb-accent', cat.accent);
      card.setAttribute('aria-pressed', String(open === cat.id));
      card.onclick = () => { open = open === cat.id ? '' : cat.id; draw(); };
      return card;
    }).filter(Boolean));
    const inView = x => view === 'all' || view === 'ranked' || (view === 'favorite' && x.favorite) || (view === 'nearly' && x.progress >= 75 && x.progress < 100) || (view === 'high' && x.priority === 'high') || (view === 'vacuum' && x.source === 'vacuum');
    const list = data.items.filter(x => inView(x) && (!open || x.categoryId === open) && (!q || q.split(/\s+/).every(word => norm([x.title, x.text, x.prompt, x.link, catOf(x).title, x.linkedProjectTitle, (x.tags || []).join(' '), (x.checklist || []).map(c => c.text).join(' '), x.file && x.file.name].join(' ')).includes(word))));
    if(view==='ranked'){
      const score=x=>(x.favorite?4:0)+(x.priority==='high'?3:0)+(x.progress>=75&&x.progress<100?2:0);
      list.sort((a,b)=>score(b)-score(a)||String(b.createdAt).localeCompare(String(a.createdAt))||a.id.localeCompare(b.id));
      rows.replaceChildren(...list.slice(0,10).map(x=>el('section',{},el('small',{textContent:[
        'امتیاز '+score(x),x.favorite&&'علاقه‌مندی',x.priority==='high'&&'اولویت بالا',
        x.progress>=75&&x.progress<100&&'نزدیک آماده',new Date(x.createdAt).toLocaleDateString('fa-IR')
      ].filter(Boolean).join(' · ')}),row(x))));
      if(!list.length)rows.textContent='داده‌ای برای پیشنهاد نیست.';
      return;
    }
    rows.replaceChildren(...(list.length ? list.slice(0, 200).map(row) : [el('p', { className: 'tb-empty', textContent: data.items.length ? 'چیزی پیدا نشد.' : 'توپ هنوز خالی است. اولین چیزت را بینداز داخلش.' })]));
    if (list.length > 200) rows.append(el('p', { textContent: 'فقط ۲۰۰ مورد اول نشان داده شد. با جست‌وجو محدودش کن.' }));
  }
  const scopeLabels = { task_lists_preview: 'نمونهٔ فهرست تسک‌ها', drive_file_metadata_preview: 'نمونهٔ مشخصات فایل‌ها', owned_playlists_preview: 'نمونهٔ پلی‌لیست‌های حساب', accessible_repositories_preview: 'نمونهٔ مخازن قابل‌دسترسی' };
  function drawProviders() {
    const summary = providersBox.querySelector('summary');
    if (!providers) {
      providersBox.replaceChildren(summary, el('p', { className: 'tb-empty', textContent: demo ? 'در نسخه‌ی نمایشی وضعیت اتصال نشان داده نمی‌شود.' : 'وضعیت منبع‌ها خوانده نشد.' }));
      return;
    }
    const faDate = value => value ? new Date(value).toLocaleString('fa-IR') : 'ثبت نشده';
    providersBox.replaceChildren(summary, el('div', { className: 'tb-provider-grid' }, ...providers.map(p => {
      const check = el('button', { type: 'button', className: 'btn btn--small btn--ghost', textContent: 'بررسی وضعیت' });
      check.disabled = demo;
      check.hidden = p.mode === 'import';
      check.onclick = async () => {
        try {
          const result = (await api('/providers/' + p.id + '/test', { method: 'POST', body: '{}' })).provider;
          toast(p.title + ': ' + result.stateLabel + (result.tested ? '' : ' (مجوز خواندن تنظیم نشده)'));
          await refresh();
        } catch (e) { toast(e.message, 'warn'); }
      };
      const chip = el('span', { className: 'tb-provider-state', textContent: p.stateLabel });
      chip.dataset.state = p.state;
      return el('article', { className: 'tb-provider' },
        el('div', { className: 'tb-provider-head' }, el('strong', { textContent: p.icon + ' ' + p.title }), chip),
        el('small', { textContent: p.hint }),
        el('small', { textContent: p.mode === 'import'
          ? 'آخرین واردات: ' + faDate(p.lastImportAt) + ' · موارد: ' + (p.totalImported || 0).toLocaleString('fa-IR') + ' · فایل‌ها: ' + (p.fileCount || 0).toLocaleString('fa-IR')
          : 'آخرین آزمون خواندن: ' + faDate(p.lastTestAt) + (p.lastTestScope ? ' · ' + (scopeLabels[p.lastTestScope] || p.lastTestScope) : '') + (p.lastErrorCode ? ' · ' + p.lastErrorCode : '') }),
        check);
    })));
  }
  function drawCatEditor() {
    const summary = catBox.querySelector('summary');
    if (!data.categories.length) { catBox.replaceChildren(summary); return; }
    const list = el('div', { className: 'tb-cat-list' }, ...data.categories.map(cat => {
      const icon = el('input', { className: 'input tb-cat-icon', value: cat.icon, maxLength: 8 }); icon.setAttribute('aria-label', 'آیکون ' + cat.title);
      const title = el('input', { className: 'input', value: cat.title, maxLength: 60 }); title.setAttribute('aria-label', 'نام دسته');
      const accent = el('input', { type: 'color', value: cat.accent, className: 'tb-cat-accent' }); accent.setAttribute('aria-label', 'رنگ ' + cat.title);
      const up = el('button', { type: 'button', className: 'btn btn--small btn--ghost', textContent: '↑' }); up.setAttribute('aria-label', 'بالاتر');
      const down = el('button', { type: 'button', className: 'btn btn--small btn--ghost', textContent: '↓' }); down.setAttribute('aria-label', 'پایین‌تر');
      const rowEl = el('div', { className: 'tb-cat-row' }, icon, title, accent, up, down);
      rowEl.dataset.id = cat.id;
      up.onclick = () => { if (rowEl.previousElementSibling) list.insertBefore(rowEl, rowEl.previousElementSibling); };
      down.onclick = () => { const next = rowEl.nextElementSibling; if (next && next.dataset.id !== 'inbox') list.insertBefore(next, rowEl); };
      if (cat.id === 'inbox') { up.disabled = down.disabled = true; }
      return rowEl;
    }));
    const save = el('button', { type: 'button', className: 'btn btn--solid', textContent: 'ذخیره‌ی دسته‌ها' });
    save.disabled = demo;
    save.onclick = async () => {
      const order = [], overrides = {};
      for (const rowEl of list.children) {
        order.push(rowEl.dataset.id);
        const [icon, title, accent] = rowEl.querySelectorAll('input');
        overrides[rowEl.dataset.id] = { title: title.value, icon: icon.value, accent: accent.value };
      }
      try { await api('/categories', { method: 'PATCH', body: JSON.stringify({ order, overrides }) }); toast('دسته‌ها ذخیره شد'); await refresh(); }
      catch (e) { toast(e.message, 'warn'); }
    };
    const reset = el('button', { type: 'button', className: 'btn btn--ghost', textContent: 'بازنشانی به دسته‌های پیش‌فرض' });
    reset.disabled = demo;
    reset.onclick = async () => {
      if (!confirm('نام و ترتیب دسته‌ها به پیش‌فرض برگردد؟ خود موردها سر جایشان می‌مانند.')) return;
      try { await api('/categories/reset', { method: 'POST', body: '{}' }); toast('دسته‌ها بازنشانی شد'); await refresh(); }
      catch (e) { toast(e.message, 'warn'); }
    };
    catBox.replaceChildren(summary, list, el('div', { className: 'tb-actions' }, save, reset));
  }
  refresh().catch(e => { status.textContent = 'خواندن انبار توپ ممکن نشد: ' + e.message; });
};
