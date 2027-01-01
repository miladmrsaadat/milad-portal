(function () {
  'use strict';

  const labels = {
    DRAFT: 'پیش‌نویس',
    LYRIC_LOCKED: 'ترانه قفل شده',
    WINNER_LOCKED: 'برداشت برنده قفل شده',
    READY_FOR_MIX_MASTER: 'آمادهٔ میکس و مستر',
    MIXED: 'میکس ثبت شده',
    MASTERED: 'مستر ثبت شده',
    FINAL_ARCHIVED: 'نسخهٔ نهایی آرشیو شده'
  };

  const esc = value => String(value).replace(/[&<>"']/g, char =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);

  function link(url, label, external = false) {
    const target = external ? ' target="_blank" rel="noopener noreferrer"' : '';
    return `<a class="btn btn--small btn--ghost" href="${esc(url)}"${target}>${esc(label)}</a>`;
  }

  function statusMarkup(data, project) {
    if (data.state === 'not_configured') {
      return '<p>اتصال محلی آتلیه روی سرور پورتال تنظیم نشده است.</p>';
    }
    if (data.state === 'unlinked') {
      return `<p>برای این پروژه پیوندی در آتلیه ثبت نشده است.</p>
        <p>شناسهٔ پروژه را در بخش اتصال پورتالِ همان پروژه در آتلیه وارد کن.</p>
        <p><code dir="ltr">${esc(project.id)}</code></p>
        <p>${link(data.launch, 'باز کردن آتلیهٔ محلی', true)}</p>`;
    }
    const mark = ready => ready ? 'ثبت شده' : 'در انتظار';
    return `<div class="out-box">
      <p><b>${esc(data.title)}</b> · ${esc(labels[data.stage] || data.stage)}</p>
      ${data.manifestStatus ? `<p>وضعیت مانیفست · ${esc(labels[data.manifestStatus] || data.manifestStatus)}</p>` : ''}
      <div class="out-grid">
        <section class="out-card">
          <div class="out-card-body"><h3>موسیقی</h3>
            <ul class="out-rows">
              <li>انتخاب برنده · ${mark(data.music.winnerLocked)}</li>
              <li>میکس · ${mark(data.music.mixCompleted)}</li>
              <li>آرشیو مستر نهایی · ${mark(data.music.finalArchived)}</li>
            </ul>
            <div class="out-actions">${link(data.links.music, 'موسیقی در آتلیه', true)}
              ${link(data.links.mix, 'میکس و مستر در آتلیه', true)}</div>
          </div>
        </section>
        <section class="out-card">
          <div class="out-card-body"><h3>موزیک‌ویدیو</h3>
            <ul class="out-rows">
              <li>بستهٔ تولید تیزر · ${mark(data.musicVideo.teaserReady)}</li>
              <li>${new Intl.NumberFormat('fa-IR').format(data.musicVideo.clips)} بخش استوری‌بورد</li>
            </ul>
            <div class="out-actions">${link(data.links.musicVideo, 'بستهٔ تیزر در آتلیه', true)}</div>
          </div>
        </section>
      </div>
      <p><small>پیوندهای آتلیه روی دستگاهی باز می‌شوند که آتلیهٔ محلی را اجرا می‌کند.</small></p>
    </div>`;
  }

  window.renderAtelierBridge = async function renderAtelierBridge(root, { api, projectId }) {
    root.innerHTML = '<p role="status">در حال خواندن رجیستری پروژه‌ها…</p>';
    let projects;
    try {
      ({ projects } = await api('/api/v1/projects'));
    } catch {
      if (root.isConnected) root.querySelector('p').textContent = 'رجیستری پروژه‌ها در دسترس نیست.';
      return;
    }
    if (!root.isConnected) return;
    const eligible = projects.filter(project => ['music', 'film'].includes(project.kind));
    const selected = eligible.find(project => project.id === projectId);
    if (!eligible.length) {
      root.innerHTML = '<p class="out-box" role="status">ابتدا یک پروژهٔ موسیقی یا فیلم در رجیستری ثبت کن.</p>';
      return;
    }
    root.innerHTML = `<div class="out-box">
        <label for="atelier-project">پروژهٔ پورتال مادر</label>
        <div class="out-actions">
          <select class="select" id="atelier-project">
            <option value="">انتخاب پروژه</option>
            ${eligible.map(p => `<option value="${esc(p.id)}"${selected === p ? ' selected' : ''}>${esc(p.title)}</option>`).join('')}
          </select>
          <button class="btn btn--small btn--solid" type="button"${selected ? '' : ' disabled'}>به‌روزرسانی وضعیت</button>
          ${selected ? link('#/project/' + encodeURIComponent(selected.id) + '?folder=1', 'پروندهٔ پورتال') : ''}
        </div>
      </div><div data-atelier-status role="status" aria-live="polite"></div>`;
    const result = root.querySelector('[data-atelier-status]');
    const button = root.querySelector('button');
    root.querySelector('select').onchange = event => {
      const id = event.target.value;
      location.hash = '#/atelier' + (id ? '?project=' + encodeURIComponent(id) : '');
    };
    if (!selected) {
      result.textContent = projectId ?
        'پروژه در رجیستری موسیقی و فیلم پیدا نشد.' : 'برای بررسی اتصال، پروژه را انتخاب کن.';
      return;
    }
    async function refresh() {
      button.disabled = true;
      result.textContent = 'در حال دریافت وضعیت آتلیه…';
      try {
        const data = await api('/api/v1/atelier/projects/' + encodeURIComponent(selected.id));
        if (root.isConnected) result.innerHTML = statusMarkup(data, selected);
      } catch (error) {
        if (!root.isConnected) return;
        result.textContent = error.data?.error === 'atelier_access_denied' ?
          'مجوز اتصال آتلیه پذیرفته نشد. توکن سرویس را روی دو سرور بررسی کن.' :
          'آتلیه در دسترس نیست. وضعیت اتصال را دوباره بررسی کن.';
      } finally {
        if (root.isConnected) button.disabled = false;
      }
    }
    button.onclick = refresh;
    await refresh();
  };
})();
