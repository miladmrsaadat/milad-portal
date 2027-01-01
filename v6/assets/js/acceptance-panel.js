/* Owner review of the versioned release ledger. */
(() => {
  'use strict';
  const STORE_KEY = 'msp_v6_acceptance_v1';
  const VERDICTS = { approved: 'تأیید', rejected: 'رد', 'needs-change': 'اصلاح لازم', 'not-tested': 'تست‌نشده' };
  const TEST_STATES = { verified: 'آزمون تأییدشده', partial: 'آزمون جزئی', blocked: 'آزمون مسدود', not_run: 'آزمون اجرا نشده' };
  const norm = text => String(text ?? '').toLocaleLowerCase('fa').replace(/[يى]/g, 'ی').replace(/ك/g, 'ک').replace(/[\u064b-\u065f]/g, '').replace(/\u200c/g, ' ').trim();
  const fa = new Intl.NumberFormat('fa-IR');
  const el = (tag, props, ...children) => {
    const node = Object.assign(document.createElement(tag), props);
    node.append(...children.filter(child => child != null));
    return node;
  };
  const button = (textContent, onclick, style = 'ghost') => el('button', { type: 'button', textContent, onclick, className: 'acc-btn acc-btn--' + style });
  const chip = (textContent, style = '') => el('span', { className: 'acc-chip ' + style, textContent });
  const voteName = verdict => VERDICTS[verdict] || 'در انتظار رأی';

  window.renderAcceptancePanel = async function (host, { fetcher }) {
    const root = el('section', { className: 'acc', dir: 'rtl' });
    const status = el('output', { className: 'acc-saved' });
    status.setAttribute('role', 'status');
    if (window.__PORTAL_PUBLIC_DEMO__ === true) {
      host.replaceChildren(el('p', { className: 'acc-empty', textContent: 'دفتر پذیرش در نشست خصوصی مالک در دسترس است.' }));
      return;
    }
    const api = async body => (await fetcher('/api/v1/acceptance', body ? { method: 'POST', body: JSON.stringify(body) } : {})).json();
    let ledger;
    async function load() {
      status.textContent = 'در حال خواندن دفتر پذیرش…';
      host.replaceChildren(status);
      try {
        ledger = await api();
      } catch (error) {
        status.textContent = error.message === 'auth_unavailable' ? 'نشست مالک را دوباره از راه‌انداز باز کنید.' : error.message;
        host.append(button('تلاش دوباره', load));
        return;
      }
      if (!host.isConnected || location.hash.split('?')[0] !== '#/acceptance') return;
      render();
    }

    function render() {
      const { items, legacy, version, legacyVersion } = ledger;
      const votes = ledger.votes || {};
      let archives = ledger.archivedVotes || {};
      let current = items[0].id;
      let busy = false;
      const drafts = new Map();
      const search = el('input', { type: 'search', className: 'acc-input', placeholder: 'شناسه، بند، مسیر یا آزمون…' });
      search.setAttribute('aria-label', 'جست‌وجو در بندهای پذیرش');
      const select = (label, options) => {
        const node = el('select', { className: 'acc-input' }, el('option', { value: '', textContent: label }));
        node.setAttribute('aria-label', label);
        for (const [value, textContent] of options) node.append(el('option', { value, textContent }));
        return node;
      };
      const panels = [...new Set(items.map(item => item.destination || item.action))];
      const panel = select('همهٔ پنل‌ها', panels.map(name => [name, name]));
      const priority = select('همهٔ اولویت‌ها', ['P0', 'P1', 'P2'].map(value => [value, value]));
      const filter = select('همهٔ وضعیت‌ها', [
        ['vote:pending', 'در انتظار رأی'],
        ...Object.entries(VERDICTS).map(([v, label]) => ['vote:' + v, 'رأی مالک · ' + label]),
        ...Object.entries(TEST_STATES).map(([v, label]) => ['test:' + v, label]),
      ]);
      const list = el('div', { className: 'acc-list' });
      list.setAttribute('role', 'group');
      list.setAttribute('aria-label', 'بندهای پذیرش');
      const detail = el('section', { className: 'acc-detail' });
      const summary = el('div', { className: 'acc-summary' });
      const counts = el('div', { className: 'acc-counts' });
      const ownerProgress = el('progress', { max: items.length, value: 0 });
      ownerProgress.setAttribute('aria-label', 'بندهای دارای رأی مالک');
      const progressText = el('span', { className: 'acc-label' });
      summary.append(counts, ownerProgress, progressText);

      const exportButton = button('دانلود دفتر و رأی‌ها', () => {
        const data = { version, legacyVersion, items, legacy, votes, archivedVotes: archives };
        const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
        const link = el('a', { href: url, download: 'MILAD-acceptance.json' });
        document.body.append(link);
        link.click();
        link.remove();
        setTimeout(() => URL.revokeObjectURL(url), 4000);
      }, 'solid');
      const archive = button('انتقال امن رأی‌های قبلی', async () => {
        archive.disabled = true;
        try {
          const result = await api({ action: 'migrate', decisions: oldVotes });
          archives = result.archivedVotes;
          status.textContent = 'رأی‌های قبلی در بایگانی مشترک ثبت شدند.';
          archive.hidden = true;
        } catch (error) {
          status.textContent = error.message;
          archive.disabled = false;
        }
      });
      let oldVotes = [];
      try {
        const raw = JSON.parse(localStorage.getItem(STORE_KEY) || 'null');
        oldVotes = Object.entries(raw?.decisions || {}).filter(([id, record]) => /^acc-[\w-]+$/.test(id) && record &&
          (record.verdict == null || ['approved', 'rejected', 'needs-change'].includes(record.verdict)) &&
          (record.verdict || (typeof record.feedback === 'string' && record.feedback.trim())))
          .map(([id, record]) => ({ id, verdict: record.verdict ?? null, feedback: String(record.feedback || '').slice(0, 4000), updatedAt: record.updatedAt }));
      } catch (_) { /* A damaged draft stays in the browser's storage. */ }
      archive.hidden = !oldVotes.length;

      const controls = el('div', { className: 'acc-filters' }, search, panel, priority, filter, exportButton, archive);
      root.replaceChildren(summary, controls, el('div', { className: 'acc-body' }, list, detail), status);
      status.textContent = '';
      host.replaceChildren(root);

      function filtered() {
        const query = norm(search.value);
        return items.filter(item => {
          const result = filter.value;
          const verdict = votes[item.id]?.verdict || 'pending';
          return (!panel.value || (item.destination || item.action) === panel.value)
            && (!priority.value || item.priority === priority.value)
            && (!result || result === 'vote:' + verdict || result === 'test:' + item.status)
            && (!query || norm([item.id, item.action, item.destination, item.path, item.acceptance, item.actual].join(' ')).includes(query));
        });
      }
      function draw(focus = false) {
        const matching = filtered();
        if (!matching.some(item => item.id === current)) current = matching[0]?.id;
        const testCount = items.filter(item => item.status === 'verified').length;
        counts.replaceChildren(chip(fa.format(items.length) + ' بند نسخه‌دار'), chip(fa.format(testCount) + ' آزمون تأییدشده', 'is-ok'),
          chip(fa.format(items.length - testCount) + ' آزمون باز'), chip(fa.format(legacy.length) + ' شناسهٔ تاریخی'));
        const reviewed = items.filter(item => votes[item.id]?.verdict && votes[item.id].verdict !== 'not-tested').length;
        ownerProgress.value = reviewed;
        progressText.textContent = fa.format(reviewed) + ' از ' + fa.format(items.length) + ' بررسی مالک · پیشرفت آزمون ' + fa.format(Math.round(testCount / items.length * 100)) + '٪ از همین دفتر';
        list.replaceChildren(...matching.map(item => {
          const row = button('', () => { current = item.id; draw(true); });
          row.className = 'acc-row' + (item.id === current ? ' is-current' : '');
          row.setAttribute('aria-current', item.id === current ? 'true' : 'false');
          row.append(el('span', { className: 'acc-row__main' }, el('b', { textContent: item.id + ' · ' + item.action }),
            el('small', { textContent: item.destination || item.path })), el('span', { className: 'acc-row__meta' },
            chip(item.priority, 'is-' + item.priority.toLowerCase()), chip(voteName(votes[item.id]?.verdict))));
          return row;
        }));
        const active = list.querySelector('.is-current');
        if (focus && active) {
          active.focus({ preventScroll: true });
          const itemRect = active.getBoundingClientRect();
          const listRect = list.getBoundingClientRect();
          if (itemRect.top < listRect.top || itemRect.bottom > listRect.bottom) list.scrollTop += itemRect.top - listRect.top;
        }
        const item = matching.find(item => item.id === current);
        if (!item) {
          detail.replaceChildren(el('p', { className: 'acc-empty', textContent: 'بندی پیدا نشد.' }));
          return;
        }

        const record = votes[item.id] || { verdict: null, feedback: '', revision: 0 };
        const feedback = el('textarea', { className: 'acc-feedback', value: drafts.get(item.id) ?? record.feedback, maxLength: 4000, rows: 3, dir: 'auto', id: 'accFeedback' });
        feedback.oninput = () => drafts.set(item.id, feedback.value);
        async function save(verdict) {
          if (busy) return;
          busy = true;
          status.textContent = 'در حال ثبت…';
          try {
            const result = await api({ action: 'vote', id: item.id, version, expectedRevision: record.revision, verdict, feedback: feedback.value });
            votes[item.id] = result.record;
            drafts.delete(item.id);
            status.textContent = 'در دفتر مشترک ثبت شد.';
            draw(true);
          } catch (error) {
            if (error.data?.record) {
              votes[item.id] = error.data.record;
              draw();
            }
            status.textContent = error.message;
          } finally {
            busy = false;
          }
        }
        const facts = el('dl', { className: 'acc-facts' }, ...[
          ['رفتار مورد انتظار', item.acceptance], ['نتیجهٔ ثبت‌شده', item.actual],
          ['مسیر', item.path], ['گام بعدی', item.next],
        ].filter(([, value]) => value).map(([label, value]) => el('div', {}, el('dt', { textContent: label }), el('dd', { textContent: value }))));
        const next = direction => {
          current = matching[(matching.findIndex(row => row.id === current) + direction + matching.length) % matching.length].id;
          draw(true);
        };
        const actions = Object.entries(VERDICTS).map(([v, label], index) => {
          const action = button(label, () => save(v), ['ok', 'bad', 'warn', 'ghost'][index]);
          action.setAttribute('aria-pressed', String(record.verdict === v));
          action.classList.toggle('is-on', record.verdict === v);
          return action;
        });
        detail.replaceChildren(
          el('h3', { textContent: item.id + ' · ' + item.action }),
          el('div', { className: 'acc-counts' }, chip(TEST_STATES[item.status]), chip(voteName(record.verdict)), chip(item.priority)),
          item.route ? el('a', { href: item.route, textContent: 'بازکردن ' + item.destination, className: 'acc-btn acc-btn--ghost' }) : null,
          facts, el('label', { className: 'acc-label', htmlFor: feedback.id, textContent: 'بازخورد مالک' }), feedback,
          el('div', { className: 'acc-actions' }, ...actions, button('ذخیرهٔ بازخورد', () => save(record.verdict), 'solid')),
          el('div', { className: 'acc-nav' }, button('بند قبلی', () => next(-1)), button('بند بعدی', () => next(1)))
        );
      }
      search.oninput = () => draw();
      panel.onchange = priority.onchange = filter.onchange = () => draw();
      list.onkeydown = event => {
        const direction = { ArrowDown: 1, ArrowUp: -1, Enter: 1 }[event.key];
        const rows = filtered();
        if (!direction || !rows.length) return;
        event.preventDefault();
        current = rows[(rows.findIndex(item => item.id === current) + direction + rows.length) % rows.length].id;
        draw(true);
      };
      draw();
    }
    await load();
  };
})();
