(() => {
  'use strict';
  const base = '/api/v1/production-outputs';
  const types = { subtitle:'زیرنویس', music:'موسیقی', film:'فیلم', animation:'انیمیشن', dubbing:'دوبله و صدا', image:'تصویر', cover:'کاور', stem:'استم' };
  const sources = { music:'استودیوی موسیقی', film:'استودیوی فیلم', google:'مرکز گوگل', barbod:'باربد', manual:'ورود دستی' };
  const statuses = { archived:'آماده در آرشیو', rendering:'در حال رندر', rendered:'رندر محلی آماده', failed:'ناموفق', interrupted:'متوقف‌شده', cancelled:'لغوشده', selected:'انتخاب در مسترینگ', superseded:'انتخاب قبلی' };
  const icons = { subtitle:'subtitles', music:'music-notes', film:'film-strip', animation:'play-circle', dubbing:'microphone', image:'image', cover:'vinyl-record', stem:'waveform' };
  const mime = { wav:'audio/wav', mp3:'audio/mpeg', flac:'audio/flac', ogg:'audio/ogg', m4a:'audio/mp4', jpg:'image/jpeg', jpeg:'image/jpeg', png:'image/png', webp:'image/webp', mp4:'video/mp4', webm:'video/webm' };
  const escape = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' })[c]);
  const format = value => Number(value).toLocaleString('fa-IR');
  const route = (name, fields = {}) => {
    const params = new URLSearchParams(Object.entries(fields).filter(([, value]) => value));
    return '#/' + name + (params.size ? '?' + params : '');
  };
  const projectLink = (id, fields = {}) => route('project/' + encodeURIComponent(id), { folder:'1', ...fields });
  const options = (pairs, selected) => pairs.map(([key, label]) =>
    `<option value="${escape(key)}"${key === selected ? ' selected' : ''}>${escape(label)}</option>`).join('');
  const link = (href, title, solid = false) => `<a class="btn btn--small btn--${solid ? 'solid' : 'ghost'}" href="${escape(href)}">${escape(title)}</a>`;
  const icon = name => `<i class="ph ph-${name}" aria-hidden="true"></i>`;
  function errorText(error) {
    return ({
      invalid_output_media:'نوع، اندازه، صحت فایل یا ابزار بررسی رسانه را بررسی کنید.',
      invalid_output_metadata:'نوع فایل با دستهٔ انتخابی یا اطلاعات مبدأ سازگار نیست.',
      invalid_output_parent:'نسخهٔ قبلی متعلق به همین پروژه، نوع و پنل نیست.',
      invalid_output_prompt:'نسخهٔ پرامپت برای این پروژه تأیید نشده است.',
      output_metadata_conflict:'فایل قبلاً با اطلاعات دیگری ثبت شده است. رسید قبلی را در گالری بررسی کنید.',
      output_file_missing:'فایل روی دیسک پیدا نشد.',
      output_checksum_mismatch:'فایل با شناسهٔ ثبت‌شده مطابقت ندارد.',
      emergency_stop:'توقف اضطراری فعال است.'
    })[error.data?.error] || (error.status === 403 || error.message === 'auth_unavailable'
      ? 'ابتدا با حساب مالک وارد شوید.'
      : 'ارتباط با پرتال برقرار نشد. اتصال را بررسی و دوباره تلاش کنید.');
  }

  function filters(params) {
    return Object.fromEntries(['project','type','source','status','q','id','metric','month','week','page'].map(key => [key, params.get(key) || '']));
  }

  const metricFilter = {
    drafts: item => item.variant==='draft',
    files: item => item.available,
    stems: item => item.type === 'stem' && item.available,
    finalWorks: item => item.final
  };
  function gallery(root, data, params, fetcher) {
    const query = filters(params);
    const projectNames = new Map(data.projects.map(p => [p.id, p.title]));
    const visible = data.items.filter(item =>
      (!query.project || item.projectId === query.project) && (!query.type || item.type === query.type) &&
      (!query.source || item.sourcePanel === query.source) && (!query.status || item.status === query.status) &&
      (!query.id || item.id === query.id) && (!query.month || item.month===query.month) && (!query.week || item.week===query.week) &&
      (!Object.hasOwn(metricFilter,query.metric) || metricFilter[query.metric](item)) &&
      (!query.q || [item.title,item.filename,item.id,item.receiptId,projectNames.get(item.projectId)]
        .some(value => String(value || '').toLocaleLowerCase('fa-IR').includes(query.q.toLocaleLowerCase('fa-IR')))));
    const size = 24, pages = Math.max(1, Math.ceil(visible.length / size));
    const page = Math.min(pages, Number.isSafeInteger(+query.page) ? Math.max(1, +query.page) : 1);
    const filmProjects = data.projects.filter(project => project.kind === 'film');
    const cell = item => {
      const target = item.sourcePanel === 'google' ? route('google-studios', { project:item.projectId })
        : ['music','film'].includes(item.sourcePanel) ? route(item.sourcePanel) : null;
      const versions = data.items.filter(entry => entry.workId === item.workId).sort((a,b) => b.version-a.version);
      return `<article class="out-card">
        <div class="out-art out-art--${item.type}"${item.thumbnailAvailable ? ' data-output-thumbnail' : ''}>${icon(icons[item.type])}<span>${escape(types[item.type])}</span></div>
        <div class="out-card-body"><h3 dir="auto">${escape(item.title)}</h3>
        <div class="out-meta"><span>${escape(statuses[item.status] || item.status)}</span><span>نسخهٔ ${format(item.version)}</span>${item.variant === 'preview' ? '<span>پیش‌نمایش</span>' : ''}</div>
        <div class="out-actions">${link(projectLink(item.projectId), projectNames.get(item.projectId) || 'پروژه')}
          ${target ? link(target,sources[item.sourcePanel]) : `<span>${escape(sources[item.sourcePanel])}</span>`}
          ${item.sourceProjectId ? link(projectLink(item.sourceProjectId),'موسیقی مبدأ') : ''}
          ${item.available ? '<button type="button" class="btn btn--small btn--solid" data-media="preview">پیش‌نمایش</button><button type="button" class="btn btn--small btn--ghost" data-media="download">دریافت فایل</button>'
            : item.checksum ? '<span>فایل موجود نیست</span>' : ''}</div>
        <div data-media-state role="status"></div>
        ${item.status === 'selected' && item.available && filmProjects.length ? `<details><summary>استفاده در تدوین فیلم</summary><nav class="out-actions" aria-label="پرونده‌های فیلم">
          ${filmProjects.map(project => link(projectLink(project.id,{soundtrack:item.id}),project.title)).join('')}</nav></details>` : ''}
        <details><summary>اطلاعات و رسید</summary>
          <dl><dt>تاریخ ثبت</dt><dd>${escape(item.createdAt ? new Date(item.createdAt).toLocaleString('fa-IR') : '—')}</dd>
          <dt>شناسهٔ اثر</dt><dd dir="ltr">${escape(item.workId)}</dd><dt>شناسهٔ فایل</dt><dd dir="ltr">${escape(item.id)}</dd><dt>رسید</dt><dd dir="ltr">${escape(item.receiptId || '—')}</dd>
          <dt>نوع فایل</dt><dd dir="ltr">${escape(item.mimeType)}</dd>
          ${item.checksum ? `<dt>SHA-256</dt><dd dir="ltr">${escape(item.checksum)}</dd>` : ''}
          ${item.duration ? `<dt>زمان</dt><dd>${format(item.duration)} ثانیه</dd>` : ''}
          ${item.width && item.height ? `<dt>ابعاد</dt><dd dir="ltr">${item.width} × ${item.height}</dd>` : ''}
          ${item.promptVersionId ? `<dt>پرامپت</dt><dd dir="ltr">${escape(item.promptVersionId)}</dd>` : ''}
          ${item.externalJobId ? `<dt>شناسهٔ اجرای بیرونی</dt><dd dir="ltr">${escape(item.externalJobId)}</dd>` : ''}</dl>
          ${versions.length > 1 ? `<nav class="out-actions" aria-label="نسخه‌ها">${versions.filter(entry => entry.id !== item.id).map(entry =>
            link(route('gallery', { ...query, id:entry.id, page:'' }), 'نسخهٔ ' + format(entry.version) + (entry.variant === 'preview' ? ' · پیش‌نمایش' : ''))).join('')}</nav>` : ''}
          ${item.status === 'archived' ? link(route(item.sourcePanel === 'google' ? 'google-studios' : 'output-import',
             { project:item.projectId, type:item.type, source:item.sourcePanel, parent:item.id }), 'ثبت نسخهٔ بعد') : ''}
        </details></div></article>`;
    };
    root.innerHTML = `<div class="out-links">${link(route('output-import', {project:query.project,type:query.type,source:query.source}), 'ورود خروجی', true)}
      ${link('#/production-analytics','تحلیل تولید')}${link(route('google-studios',{project:query.project}),'مرکز گوگل')}</div>
      <form class="out-filters">
      <label>جست‌وجو<input class="input" name="q" value="${escape(query.q)}" placeholder="عنوان، پروژه یا رسید"></label>
      <label>پروژه<select class="select" name="project">${options([['','همهٔ پروژه‌ها'], ...projectNames],query.project)}</select></label>
      <label>نوع<select class="select" name="type">${options([['','همهٔ نوع‌ها'], ...Object.entries(types)],query.type)}</select></label>
      <label>مبدأ<select class="select" name="source">${options([['','همهٔ مبدأها'], ...Object.entries(sources)],query.source)}</select></label>
      <label>وضعیت<select class="select" name="status">${options([['','همهٔ وضعیت‌ها'], ...Object.entries(statuses)],query.status)}</select></label>
      <button type="submit" class="btn btn--solid">نمایش</button>
      </form>
      ${query.id || query.metric || query.week || query.month ? link(route('gallery',{...query,id:'',metric:'',month:'',week:'',page:''}),'نمایش همهٔ نتایج این فیلتر') : ''}
      <p class="out-count">${format(visible.length)} خروجی · ${format(new Set(visible.map(x=>x.workId)).size)} اثر · ${format(new Set(visible.map(x=>x.projectId)).size)} پروژه</p>
      <div class="out-grid">${visible.slice((page-1)*size, page*size).map(cell).join('') || '<p class="v7-empty">خروجی مطابق این فیلتر ثبت نشده است.</p>'}</div>
      ${pages > 1 ? `<nav class="out-links" aria-label="صفحه‌بندی">${page > 1 ? link(route('gallery',{...query,page:page-1}),'قبلی') : ''}
       <span>صفحهٔ ${format(page)} از ${format(pages)}</span>${page < pages ? link(route('gallery',{...query,page:page+1}),'بعدی') : ''}</nav>` : ''}`;
    root.querySelector('form').onsubmit = event => {
      event.preventDefault();
      location.hash = route('gallery',Object.fromEntries(new FormData(event.target)));
    };
    const urls = [];
    const thumbnailIds = new Map();
    function loadThumbnail(target) {
      fetcher(base + '/' + thumbnailIds.get(target) + '/thumbnail')
        .then(response => response.blob()).then(blob => {
          if (!root.isConnected) return;
          const url = URL.createObjectURL(blob);
          urls.push(url);
          const image = document.createElement('img');
          image.alt = '';
          image.src = url;
          target.prepend(image);
          target.classList.add('out-art--thumbnail');
        }).catch(() => {});
    }
    const thumbnails = new IntersectionObserver(entries => {
      for (const { target, isIntersecting } of entries) {
        if (!isIntersecting) continue;
        thumbnails.unobserve(target);
        loadThumbnail(target);
      }
    });
    window.addEventListener('hashchange', () => {
      thumbnails.disconnect();
      urls.forEach(url => URL.revokeObjectURL(url));
    }, { once:true });
    root.querySelectorAll('.out-card').forEach((card, index) => {
      const item = visible[(page-1) * size + index];
      const state = card.querySelector('[data-media-state]');
      const thumbnail = card.querySelector('[data-output-thumbnail]');
      if (thumbnail) {
        thumbnailIds.set(thumbnail,item.id);
        // Prime the first row even when the nested scroller restores a previous offset.
        if (index < 4) loadThumbnail(thumbnail);
        else thumbnails.observe(thumbnail);
      }
      card.querySelectorAll('[data-media]').forEach(button => {
        button.onclick = async () => {
          const action = button.dataset.media;
          button.disabled = true;
          state.textContent = 'در حال بررسی فایل…';
          try {
            const response = await fetcher(base + '/' + item.id + '/' + action);
            const blob = await response.blob();
            if (!root.isConnected) return;
            const url = URL.createObjectURL(blob);
            urls.push(url);
            if (action === 'download') {
              const anchor = document.createElement('a');
              anchor.href = url;
              anchor.download = item.filename || 'output';
              anchor.click();
              state.textContent = 'دریافت فایل آغاز شد.';
            } else {
              if(item.type==='subtitle'){state.textContent=await blob.text();return;}
              const tag = item.mimeType.startsWith('image/') ? 'img' : item.mimeType.startsWith('video/') ? 'video' : 'audio';
              if(tag==='audio'&&blob.size<=8000000&&item.duration>0&&item.duration<=300){
                // Only decode after a user requests a preview. Never fabricate a waveform.
                const art=card.querySelector('.out-art');
                if(!art.querySelector('canvas')&&window.OfflineAudioContext){
                  const ctx=new OfflineAudioContext(1,1,12000);
                  blob.arrayBuffer().then(bytes=>ctx.decodeAudioData(bytes)).then(audio=>{
                    if(!art.isConnected||art.querySelector('canvas'))return;
                    const samples=audio.getChannelData(0);
                    const canvas=document.createElement('canvas');canvas.width=600;canvas.height=120;
                    canvas.setAttribute('aria-label','شکل موج فایل پخش‌شده');
                    const pen=canvas.getContext('2d');pen.fillStyle='#64efd5';
                    for(let n=0;n<150;n++){
                      let peak=0;
                      for(let j=Math.floor(n*samples.length/150);j<(n+1)*samples.length/150;j++)peak=Math.max(peak,Math.abs(samples[j]));
                      pen.fillRect(n*4,60-peak*59,3,Math.max(1,peak*118));
                    }
                    art.prepend(canvas);
                  }).catch(()=>{});
                }
              }
              const media = document.createElement(tag);
              media.src = url;
              if (tag === 'img') media.alt = item.title;
              else {
                media.controls = true;
                media.setAttribute('aria-label', item.title);
              }
              media.onerror = () => { state.textContent = 'مرورگر نتوانست این پیش‌نمایش را باز کند. دریافت فایل در دسترس است.'; };
              state.replaceChildren(media);
            }
          } catch (error) { state.textContent = errorText(error); }
          finally { button.disabled = false; }
        };
      });
    });
  }

  function connect(root, data, params, fetcher, google) {
    const query = filters(params);
    const projects = data.projects.map(p => [p.id, p.title]);
    const allowedBarbod = new Set(data.projects.filter(p => /باربد|barbod/i.test(p.title)).map(p => p.id));
    const from = google ? 'google' : (Object.hasOwn(sources, query.source) ? query.source : 'manual');
    const onHost=['localhost','127.0.0.1','[::1]'].includes(location.hostname);
    const studioPanels = Object.entries(data.googlePanels).map(([type, configured]) => {
      const url=configured && (onHost || !['localhost','127.0.0.1','[::1]'].includes(new URL(configured).hostname)) ? configured : null;
      return `<li>${icon(icons[type])}<div><b>${types[type]}</b><small>${url ? 'نشانی اختصاصی ثبت شده' : 'نشانی اختصاصی ثبت نشده'}</small></div>
      ${url ? `<a class="btn btn--small btn--solid" href="${escape(url)}" rel="noopener noreferrer" target="_blank">ورود</a>` : ''}
      ${link(route('gallery',{source:'google',type,project:query.project}),'گالری')}</li>`}).join('');
    root.innerHTML = `${google ? `<section class="out-box"><div class="out-hub-top"><div><h3><span dir="ltr">Google AI Studio</span> مستقل</h3><p>نشست مستقل است. روی رایانهٔ میزبان، Start-Studio.cmd را اجرا کنید.</p></div>
      ${onHost?'<a class="btn btn--small btn--solid" href="http://localhost:3971/" target="_blank" rel="noopener noreferrer">باز کردن استودیو</a>':'<span>استودیوی محلی را روی میزبان باز کنید.</span>'}</div>
      <p>اگر نشانی در دسترس نیست یا 403 برمی‌گرداند، دسترسی همان استودیو را بررسی کنید. خروجی ذخیره‌شده را می‌توانید از فرم پایین وارد کنید.</p></section>
      <section class="out-box"><h3>پنل‌های تولید</h3><ul class="out-rows">${studioPanels}</ul></section>` : ''}
      <div class="out-links">${link(route('gallery', {project:query.project,source:google?'google':query.source}),'گالری خروجی‌ها')}
      ${query.project ? link(projectLink(query.project),'بازگشت به پروژه') : link('#/dashboard','بازگشت به داشبورد')}</div>
      <section class="out-box"><h3>ورود خروجی و ثبت رسید</h3>
      ${projects.length ? `<form class="out-form">
        <label>پروژه<select class="select" required name="project">${options([['','انتخاب پروژه'], ...projects],query.project)}</select></label>
        <label>نوع خروجی<select class="select" required name="type">${options([['','انتخاب نوع'], ...Object.entries(types).filter(([type])=>type!=='subtitle')],query.type)}</select></label>
        ${google ? '' : `<label>پنل مبدأ<select class="select" name="source">${options(Object.entries(sources).filter(([source])=> source !== 'barbod' || allowedBarbod.size),from)}</select></label>`}
        <label>فایل خروجی یا بسته ZIP<input class="input" name="file" type="file" accept=".zip,audio/*,video/*,image/png,image/jpeg,image/webp" required></label>
        <details><summary>پیوندها و شناسه‌های اختیاری</summary>
         <label>شناسهٔ اجرای بیرونی<input class="input" name="job" maxlength="120" pattern="[a-zA-Z0-9_\\-]+" dir="ltr"></label>
         <label>شناسهٔ نسخهٔ پرامپت تأییدشده<input class="input" name="prompt" maxlength="80" dir="ltr"></label>
         <label>شناسهٔ نسخهٔ قبلی<input class="input" name="parent" maxlength="80" dir="ltr" value="${escape(params.get('parent'))}"></label></details>
        <label class="out-consent"><input name="rights" type="checkbox" required> اجازهٔ ذخیرهٔ این فایل در پرتال خصوصی را دارم.</label>
        <button class="btn btn--solid" type="submit">ثبت فایل و رسید</button>
        <p role="status" data-output-result></p>
      </form>` : `<p>برای ثبت فایل، ابتدا پروژهٔ مربوطه را ثبت کنید.</p>${link('#/registry','اطلس پروژه‌ها')}`}</section>`;
    const form = root.querySelector('form');
    if (!form) return;
    form.elements.project.onchange = () => {
      const name = google ? 'google-studios' : 'output-import';
      location.hash = route(name,{ ...query, project:form.elements.project.value, type:form.elements.type.value,
        source:form.elements.source?.value });
    };
    form.onsubmit = async event => {
      event.preventDefault();
      const fields = new FormData(form);
      const file = fields.get('file');
      const report = form.querySelector('[data-output-result]');
      const button = form.querySelector('button[type="submit"]');
      button.disabled = true;
      report.textContent = 'در حال بررسی و ثبت فایل…';
      try {
        const type = fields.get('type');
        const source = google ? 'google' : fields.get('source');
        if (source === 'barbod' && !allowedBarbod.has(fields.get('project'))) {
          report.textContent = 'پرونده‌ای از باربد برای این پروژه پیدا نشد.';
          return;
        }
        if (/\.zip$/i.test(file.name)) {
          const headers={'content-type':'application/zip','x-project-id':fields.get('project'),'x-library-rights':'confirmed'};
          const send = async suffix => (await fetcher(base+'/batch'+suffix,{method:'POST',headers,body:file})).json();
          const preview=await send('/preview');
          if(preview.sourcePanel!==source){report.textContent='پنل انتخابی با بسته متفاوت است.';return;}
          if(!confirm('ثبت گروهی در '+preview.projectId+'؟\n'+preview.items.map(x=>x.filename+' · '+x.variant+' · '+x.qa).join('\n'))){
            report.textContent='ثبت نشد.';return;
          }
          headers['x-batch-hash']=preview.hash;
          const saved=await send('');
          report.innerHTML=escape(saved.receiptId)+' '+link(route('gallery',{project:preview.projectId}),'دیدن فایل‌های پروژه',true);
          return;
        }
        const fileMime = mime[file.name.split('.').at(-1).toLowerCase()] || file.type;
        const normalizedMime = type === 'dubbing' && fileMime === 'video/webm' ? 'audio/webm' : fileMime;
        if (!file.size || file.size > (normalizedMime.startsWith('image/') ? 12 : 64) * 1024 * 1024) {
          report.textContent = 'فایل خالی است یا از سقف مجاز بزرگ‌تر است.';
          return;
        }
        const hash = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', await file.arrayBuffer())), b => b.toString(16).padStart(2,'0')).join('');
        const headers = {
          'content-type':'application/octet-stream','x-project-id':fields.get('project'),
          'x-output-source':source,'x-output-type':type,'x-library-rights':'confirmed',
          'x-library-mime':normalizedMime,'x-library-name':encodeURIComponent(file.name),'x-library-sha256':hash
        };
        for (const name of ['job','prompt','parent']) if (fields.get(name)?.trim()) headers['x-output-'+name] = fields.get(name).trim();
        const response = await fetcher(base,{method:'POST',headers,body:file});
        const { item, replayed } = await response.json();
        report.innerHTML = `${replayed ? 'رسید ثبت قبلی بازیابی شد.' : 'فایل در گالری ثبت شد.'} <b dir="ltr">${escape(item.receiptId)}</b>
          ${link(route('gallery',{project:item.projectId,source:item.sourcePanel,type:item.type,id:item.id}),'باز کردن خروجی',true)}`;
      } catch (error) { report.textContent = errorText(error); }
      finally { button.disabled = false; }
    };
  }

  function analytics(root, data) {
    const totals = data.analytics;
    const metrics = [['projects','پروژه‌ها'],['drafts','آثار پیش‌نویس'],['finalWorks','آثار آماده'],['works','کل آثار'],['versions','نسخه‌ها'],['files','فایل‌ها'],['stems','استم‌ها']];
    const lists = [
      ['تولید بر اساس نوع','type',types,totals.byType],
      ['وضعیت تولید در هر پنل','source',sources,totals.bySource],
      ['وضعیت خروجی‌ها','status',statuses,totals.byStatus]
    ];
    const months = [...new Set(data.items.map(item => item.month).filter(Boolean))].sort().reverse().slice(0,12);
    const chart = (title,key,entries) => `<section class="out-box"><h3>${title}</h3><ul class="out-rows out-bars">${entries.map(([value,label,count]) => `<li><a href="${escape(route('gallery',{[key]:value}))}">
        <span>${escape(label)}</span><meter min="0" max="${Math.max(1,...entries.map(row => row[2]))}" value="${count}" aria-label="${escape(label)}"></meter>
        <b>${format(count)}</b></a></li>`).join('') || '<li>داده‌ای ثبت نشده است.</li>'}</ul></section>`;
    root.innerHTML = `<div class="out-kpis">${metrics.map(([key,label]) => `<a href="${route('gallery',{metric:Object.hasOwn(metricFilter,key)?key:''})}"><span>${label}</span><b>${format(totals[key])}</b></a>`).join('')}</div>
      ${lists.map(([title,key,labels,values]) => chart(title,key,Object.entries(labels).map(([value,label])=>[value,label,values[value]?.works || 0]))).join('')}
      ${chart('آثار یکتا در ماه · تهران','month',months.map(month => [month,new Date(month+'-01T12:00:00Z').toLocaleDateString('fa-IR-u-ca-gregory',{year:'numeric',month:'long'}),totals.byMonth[month].works]))}
      <details class="out-box"><summary>آثار هفتگی · از جمعه به وقت تهران</summary>${chart('تاریخ شروع هفته','week',Object.entries(totals.byWeek).sort().reverse().map(([date,t])=>[date,date,t.works]))}</details>
      <div class="out-links">${link('#/gallery','گالری همهٔ تولیدها',true)}${link('#/acceptance','پنل پذیرش مالک')}</div>`;
  }

  window.renderProductionOutputs = async function render(root, key, params, fetcher) {
    const current = location.hash;
    root.innerHTML = '<p role="status">در حال خواندن رجیستری تولید…</p>';
    try {
      const data = await (await fetcher(base)).json();
      if (!root.isConnected || location.hash !== current) return;
      if (key === 'gallery') gallery(root,data,params,fetcher);
      else if (key === 'production-analytics') analytics(root,data);
      else connect(root,data,params,fetcher,key === 'google-studios');
    } catch (error) {
      if (!root.isConnected || location.hash !== current) return;
      root.innerHTML = '<p role="alert"></p><button type="button" class="btn btn--solid">تلاش دوباره</button>';
      root.querySelector('p').textContent = errorText(error);
      root.querySelector('button').onclick = () => render(root,key,params,fetcher);
    }
  };
})();
