(() => {
  'use strict';
  const colors = { amber: 'کهربایی', rose: 'گلبهی', mint: 'نعنایی', sky: 'آبی', lavender: 'بنفش' };
  const make = (tag, props, ...children) => {
    const node = Object.assign(document.createElement(tag), props);
    node.append(...children.filter(Boolean));
    return node;
  };
  const button = (textContent, onclick, style = 'ghost') => make('button', { type: 'button', textContent, onclick, className: 'btn btn--small btn--' + style });

  window.renderStickerBoard = async function (host, api) {
    if (window.__PORTAL_PUBLIC_DEMO__) {
      host.textContent = 'دیوار یادداشت در نشست خصوصی مالک در دسترس است.';
      return;
    }
    const message = make('output', { className: 'sticker-status' });
    message.setAttribute('role', 'status');
    const board = make('div', { className: 'sticker-grid' });
    const form = make('form', { className: 'sticker-form' });
    const text = make('textarea', { id: 'stickerText', maxLength: 2000, rows: 4, dir: 'auto', required: true });
    const category = make('input', { id: 'stickerCategory', maxLength: 60 });
    const color = make('select', { id: 'stickerColor' });
    Object.entries(colors).forEach(([value, textContent]) => color.add(make('option', { value, textContent })));
    const project = make('select', { id: 'stickerProject' });
    const save = make('button', { type: 'submit', className: 'btn btn--solid', textContent: 'چسباندن یادداشت', disabled: true });
    const label = (name, control) => make('label', { htmlFor: control.id }, name, control);
    let id = crypto.randomUUID();
    let state, dragging, busy = false;
    const search = make('input', { type: 'search', placeholder: 'متن یا دسته' });
    search.setAttribute('aria-label', 'جست‌وجوی یادداشت‌ها');
    const reload = button('تازه‌سازی دیوار', load);
    form.append(label('متن یادداشت', text), label('دسته', category), label('رنگ', color), label('پروژه', project), save,
      button('یادداشت تازه', () => edit(null)));
    host.replaceChildren(form, make('div', { className: 'sticker-filter' }, search, reload), message, board);

    function edit(note) {
      id = note?.id || crypto.randomUUID();
      text.value = note?.text || '';
      category.value = note?.category || '';
      color.value = note?.color || 'amber';
      project.value = note?.projectId || '';
      save.textContent = note ? 'ذخیرهٔ تغییر یادداشت' : 'چسباندن یادداشت';
      text.focus();
    }
    async function load() {
      try {
        const [notes, registry] = await Promise.all([api('/api/v1/stickers'), api('/api/v1/projects')]);
        state = notes;
        const chosen = project.value || '';
        project.replaceChildren(make('option', { value: '', textContent: 'بدون پروژه' }),
          ...registry.projects.map(entry => make('option', { value: entry.id, textContent: entry.title })));
        project.value = chosen || '';
        save.disabled = false;
        draw();
      } catch (error) {
        message.textContent = error.message;
      }
    }
    async function send(action, noteId, fields = {}) {
      if (!state || busy) return;
      busy = true;
      save.disabled = true;
      try {
        const data = await api('/api/v1/stickers', { method: 'POST', body: JSON.stringify({ action, id: noteId, expectedRevision: state.revision, ...fields }) });
        if (action === 'task') {
          const note = data.note;
          message.textContent = 'تسک ثبت شد. رسید ' + note.receiptId;
          await load();
        } else {
          state = data;
          message.textContent = 'دیوار ذخیره شد.';
          draw();
        }
        return true;
      } catch (error) {
        message.textContent = error.message;
        if (error.status === 409) await load();
      } finally {
        save.disabled = false;
        busy = false;
      }
    }
    function draw() {
      const query = search.value.trim().toLocaleLowerCase('fa');
      const notes = state.notes.filter(note => !query || (note.text + ' ' + note.category).toLocaleLowerCase('fa').includes(query));
      function move(id, index) {
        if (notes[index]) void send('move', id, { targetId: notes[index].id });
      }
      board.replaceChildren(...notes.map((note, index) => {
        const grab = make('span', { className: 'sticker-grab' });
        grab.draggable = true;
        grab.textContent = '↕';
        grab.title = 'برای جابه‌جایی بکشید';
        grab.setAttribute('aria-hidden', 'true');
        grab.ondragstart = event => {
          dragging = note.id;
          event.dataTransfer.setData('text/plain', note.id);
          event.dataTransfer.effectAllowed = 'move';
        };
        grab.ondragend = () => { dragging = null; };
        const before = button('قبل', () => move(note.id, index - 1));
        const after = button('بعد', () => move(note.id, index + 1));
        before.disabled = index === 0;
        after.disabled = index === notes.length - 1;
        const linked = note.taskId
          ? make('a', { className: 'btn btn--small btn--solid', textContent: 'مشاهدهٔ تسک', href: '#/tasks?focus=' + encodeURIComponent(note.taskId) })
          : button('تبدیل به تسک', () => send('task', note.id), 'solid');
        const card = make('article', { className: 'sticker-card sticker-card--' + note.color },
          make('header', {}, grab, make('b', { textContent: note.category || 'یادداشت' })),
          make('p', { textContent: note.text, dir: 'auto' }),
          make('div', { className: 'sticker-actions' }, button('ویرایش', () => edit(note)), before, after, linked,
            button('بایگانی', () => { if (confirm('یادداشت از دیوار برداشته شود؟')) void send('archive', note.id); })));
        card.ondragover = event => { if (dragging && dragging !== note.id) event.preventDefault(); };
        card.ondrop = event => {
          event.preventDefault();
          if (dragging && dragging !== note.id) void send('move', dragging, { targetId: note.id });
          dragging = null;
        };
        return card;
      }));
      if (!notes.length) board.append(make('p', { textContent: query ? 'یادداشتی پیدا نشد.' : 'دیوار خالی است.' }));
    }
    form.onsubmit = async event => {
      event.preventDefault();
      if (await send('save', id, { text: text.value, category: category.value, color: color.value, projectId: project.value || null })) edit(null);
    };
    search.oninput = () => { if (state) draw(); };
    await load();
  };
})();
