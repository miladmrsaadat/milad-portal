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
  const exportBtn = el('button', { type: 'button', className: 'btn btn--ghost', textContent: 'خروجی بکاپ' });
  const status = el('output', { className: 'tb-status' }); status.setAttribute('role', 'status');
  const search = el('input', { className: 'input', type: 'search', id: 'tbSearch', placeholder: 'جست‌وجو در همه‌ی ذخیره‌ها' });
  search.setAttribute('aria-label', 'جست‌وجو در توپ');
  const shelves = el('div', { className: 'tb-shelves' }), rows = el('div', { className: 'tb-rows' });
  const chips = el('div', { className: 'tb-chips', role: 'group' }); chips.setAttribute('aria-label', 'نمای سریع توپ');
  const norm = value => String(value || '').toLocaleLowerCase('fa').replace(/[يى]/g, 'ی').replace(/ك/g, 'ک').replace(/ة/g, 'ه').replace(/[\u064b-\u0652\u0670]/g, '').replace(/\u200c/g, ' ').replace(/\s+/g, ' ').trim();
  const root = el('section', { className: 'tb' },
    el('div', { className: 'tb-intake' }, ball, el('div', { className: 'tb-fields' }, note, el('div', { className: 'tb-actions' }, addText, addFolder, vacuum, exportBtn), status)),
    picker, folderPicker, search, chips, shelves, rows);
  host.prepend(root);
  if (demo) { status.textContent = 'در نسخه‌ی نمایشی ذخیره خاموش است.'; addText.disabled = addFolder.disabled = ball.disabled = vacuum.disabled = exportBtn.disabled = true; }

  let data = { items: [], categories: [] }, open = '', view = 'all';
  const api = async (url, options) => (await fetcher('/api/v1/toop-box' + url, options)).json();
  const refresh = async () => { data = demo ? data : await api(''); draw(); };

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
  async function addOne(text, source = 'manual') { swallow(text); return api('', { method: 'POST', body: JSON.stringify({ text, source }) }); }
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
    const queueText = (label, value, source = 'import') => { if (value && value.trim()) jobs.push([label, () => addOne(value.trim().slice(0, 20000), source)]); };
    const queueLines = (label, value) => {
      const lines = String(value || '').split(/\r?\n/).map(x => x.trim()).filter(Boolean);
      const urls = lines.filter(x => /^https?:\/\/\S+$/.test(x));
      if (urls.length > 1 && urls.length === lines.length) urls.forEach(u => queueText(u, u));
      else queueText(label, value);
    };
    let added = 0, known = 0, failed = [];
    for (const file of files) {
      if (/\.html?$/i.test(file.name) && file.size < 20e6) {
        const source = await file.text();
        if (source.includes('NETSCAPE-Bookmark-file-1')) {
          for (const a of new DOMParser().parseFromString(source, 'text/html').querySelectorAll('a[href^="http"]')) jobs.push([a.textContent, () => addOne((a.textContent + '\n' + a.href).trim(), 'import')]);
          continue;
        }
      }
      if (/\.(json|csv|md|txt)$/i.test(file.name) && file.size < 30e6) {
        const source = await file.text();
        if (/\.json$/i.test(file.name)) {
          try {
            const parsed = JSON.parse(source);
            if (parsed && parsed.app === 'milad-toop' && Array.isArray(parsed.items)) { jobs.push([file.name, () => api('/import', { method: 'POST', body: JSON.stringify({ items: parsed.items }) }).then(r => ({ duplicate: !r.added }))]); continue; }
            const messages = parsed && Array.isArray(parsed.messages) ? parsed.messages : Array.isArray(parsed) ? parsed : null;
            if (messages) { // Telegram Desktop export or a plain array of records
              for (const m of messages.slice(0, 5000)) {
                const body = typeof m === 'string' ? m : typeof m.text === 'string' ? m.text : Array.isArray(m.text) ? m.text.map(x => typeof x === 'string' ? x : x.text || '').join('') : [m.title, m.url || m.link, m.description].filter(Boolean).join('\n');
                queueText(file.name, body);
              }
              continue;
            }
          } catch (_) { /* fall through: stored as a plain file */ }
        } else if (/\.csv$/i.test(file.name)) {
          for (const line of source.split(/\r?\n/).slice(0, 5000)) { const url = (line.match(/https?:\/\/[^,;\s"]+/) || [])[0]; if (url) queueText(url, line.replace(/[,;"]/g, ' ').trim()); }
          continue;
        } else { queueLines(file.name, source); continue; }
      }
      // A single file plus typed text is one post: picture and caption stay together.
      jobs.push([file.name, () => addFile(file, files.length === 1 ? text : '')]);
    }
    if (text && files.length !== 1) queueLines('متن', text);
    for (const [index, [name, job]] of jobs.entries()) {
      status.textContent = `در حال بلعیدن ${(index + 1).toLocaleString('fa-IR')} از ${jobs.length.toLocaleString('fa-IR')}…`;
      try { (await job()).duplicate ? known++ : added++; } catch (e) { failed.push(name + ': ' + e.message); }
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
    toast('بکاپ توپ دانلود شد');
  };

  async function openFile(item) {
    const blob = await (await fetcher('/api/v1/toop-box/file/' + item.id)).blob();
    const url = URL.createObjectURL(blob);
    const view = /^(image|video|audio)\/|^application\/pdf$/.test(item.file.mime);
    el('a', view ? { href: url, target: '_blank', rel: 'noopener' } : { href: url, download: item.file.name }).click();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  }
  function row(item) {
    const cover = item.thumb ? el('img', { src: item.thumb, alt: '' }) : el('span', { textContent: marks[item.kind] });
    const title = el('input', { className: 'tb-title', value: item.title, maxLength: 180, dir: 'auto' }); title.setAttribute('aria-label', 'عنوان');
    const category = el('select', { className: 'select' }, ...data.categories.map(c => el('option', { value: c, textContent: c, selected: c === item.category }))); category.setAttribute('aria-label', 'دسته');
    const patch = async body => { try { await api('/item/' + item.id, { method: 'PATCH', body: JSON.stringify(body) }); await refresh(); } catch (e) { toast(e.message, 'warn'); } };
    title.onchange = () => patch({ title: title.value });
    category.onchange = () => patch({ category: category.value });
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
    return el('article', { className: 'tb-row' },
      el('div', { className: 'tb-cover' }, cover),
      el('div', { className: 'tb-body' }, title,
        el('div', { className: 'tb-meta' }, el('b', { textContent: kinds[item.kind] }), el('time', { textContent: new Date(item.createdAt).toLocaleDateString('fa-IR') }), category, priority, fav),
        rail,
        item.text ? el('details', {}, el('summary', { textContent: 'متن' }), el('p', { textContent: item.text, dir: 'auto' })) : null,
        item.link ? el('a', { href: item.link, target: '_blank', rel: 'noopener noreferrer', textContent: item.link, dir: 'ltr', className: 'tb-link' }) : null,
        el('div', { className: 'tb-actions' },
          item.file ? act('باز کردن فایل', () => openFile(item)) : null,
          item.text || item.link ? act('کپی', async () => { await navigator.clipboard.writeText([item.text, item.link].filter(Boolean).join('\n')); toast('کپی شد'); }) : null,
          act('برداشتن از فهرست', async () => { if (!confirm('از فهرست برداشته شود؟ فایل روی سیستم می‌ماند.')) return; await api('/item/' + item.id, { method: 'DELETE' }); await refresh(); }))));
  }
  function draw() {
    const q = norm(search.value);
    const views = [['all', 'همه'], ['favorite', '★ علاقه‌مندی‌ها'], ['nearly', 'نزدیک آماده (۷۵ تا ۱۰۰)'], ['high', 'اولویت بالا'], ['vacuum', 'جاروبرقی‌شده‌ها']];
    chips.replaceChildren(...views.map(([key, label]) => {
      const chip = el('button', { type: 'button', className: 'tb-chip' + (view === key ? ' is-on' : ''), textContent: label });
      chip.setAttribute('aria-pressed', String(view === key));
      chip.onclick = () => { view = key; draw(); };
      return chip;
    }));
    shelves.replaceChildren(...data.categories.map(name => {
      const list = data.items.filter(x => x.category === name);
      if (!list.length) return null;
      const art = list.find(x => x.thumb);
      const card = el('button', { type: 'button', className: 'tb-folder' + (open === name ? ' is-open' : '') },
        art ? el('img', { src: art.thumb, alt: '' }) : el('span', { textContent: marks[list[0].kind] }),
        el('strong', { textContent: name }), el('small', { textContent: list.length.toLocaleString('fa-IR') + ' مورد' }));
      card.setAttribute('aria-pressed', String(open === name));
      card.onclick = () => { open = open === name ? '' : name; draw(); };
      return card;
    }).filter(Boolean));
    const inView = x => view === 'all' || (view === 'favorite' && x.favorite) || (view === 'nearly' && x.progress > 75 && x.progress < 100) || (view === 'high' && x.priority === 'high') || (view === 'vacuum' && x.source === 'vacuum');
    const list = data.items.filter(x => inView(x) && (!open || x.category === open) && (!q || norm([x.title, x.text, x.link, x.category, (x.tags || []).join(' '), x.file && x.file.name].join(' ')).includes(q)));
    rows.replaceChildren(...(list.length ? list.slice(0, 200).map(row) : [el('p', { className: 'tb-empty', textContent: data.items.length ? 'چیزی پیدا نشد.' : 'توپ هنوز خالی است. اولین چیزت را بینداز داخلش.' })]));
    if (list.length > 200) rows.append(el('p', { textContent: 'فقط ۲۰۰ مورد اول نشان داده شد. با جست‌وجو محدودش کن.' }));
  }
  refresh().catch(e => { status.textContent = 'خواندن انبار توپ ممکن نشد: ' + e.message; });
};
