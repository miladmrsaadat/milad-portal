'use strict';
window.createFolders = function({state,api,request,esc,rail,fa,download,toast,save,show,modalHead,close,render,agents,sync,safeUrl,verified}){
  const demo=window.__PORTAL_PUBLIC_DEMO__===true;
  const $=(key,root=document)=>root.querySelector(key);
  const all=(key,root=document)=>[...root.querySelectorAll(key)];
  const icon=id=>`<i class="ph ph-${id}" aria-hidden="true"></i>`;
  const button=(act,text,kind='ghost')=>`<button type="button" class="btn btn--small btn--${kind}" data-action="${act}">${text}</button>`;
  const options=items=>items.map(([id,label])=>`<option value="${esc(id)}">${esc(label)}</option>`).join('');
  const time=t=>Number.isFinite(Date.parse(t))?new Date(t).toLocaleString('fa-IR'):'بدون تاریخ';
  const clock=t=>!Number.isFinite(t)?'--:--':Math.floor(t/60)+':'+String(Math.floor(t%60)).padStart(2,'0');
  const hash=async b=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',b)),x=>x.toString(16).padStart(2,'0')).join('');
  const project=id=>state().projects.find(p=>p.id===id);
  const routeLabels={film:'استودیوی فیلم',music:'موسیقی',analysis:'تحلیل نرم‌افزار',prompt:'کتابخانهٔ پرامپت',sara:'گفتگو با سارا',toop:'توپ',command:'میلاد کامند',project:'پروژه',news:'خبر'};
  const titles={brief:'شرح پروژه',lyrics:'ترانه',style:'سبک و تنظیم',reference:'تحلیل مرجع',master:'میکس و مستر',suno:'بستهٔ Suno',storyboard:'استوری‌بورد',scenes:'صحنه‌ها',edit:'تدوین',subtitles:'زیرنویس',fa_dubbing:'دوبلهٔ فارسی','idea-lab':'Idea Lab','idea-studio':'Idea Studio',evidence:'شواهد',engineering:'مستندات فنی',visual:'طرح بصری',codex:'تحویل به Codex',qa:'ارزیابی مستقل',conversation:'گفتگو',prompt:'پرامپت',handoff:'تحویل',report:'گزارش'};
  const fields={music:['brief','lyrics','style','reference','master','suno'],film:['brief','storyboard','scenes','edit','subtitles','fa_dubbing','handoff'],analysis:['idea-lab','evidence','idea-studio','engineering','visual','codex','qa'],sara:['conversation','report'],prompt:['prompt'],toop:['brief','handoff'],command:['brief','handoff','report'],news:['evidence','report']};
  let db={projects:[],audio:[],tasks:[],entries:[],providers:{}};
  const items=p=>db.entries.filter(x=>x.projectId===p.id);
  const assets=p=>db.audio.filter(x=>x.projectId===p.id).reverse();
  const listening=demo?null:window.createListening({api,request,esc,hash,toast,items,assets,commit,guard,icon,clock,fa,options,open,art:(p,a)=>safeUrl(p.versions?.find(v=>v.audioAssetId===a.id||v.id===a.audioVersionId)?.coverUrl)||p.folderCover||safeUrl(p.coverUrl)});
  function merge(x){
    if(x.revision<db.revision)return;
    db=x;
    for(const remote of x.projects){
      const p=project(remote.id);
      if(remote.kind==='music'){
        const last=db.entries.findLast(e=>e.projectId===remote.id&&e.type==='version'&&e.provider==='local'&&e.panel==='brief');
        if(last&&!p?.musicIntake)try{
          const intake=JSON.parse(last.text);
          if(['production_only','full_songcraft'].includes(intake.workflow)&&typeof intake.lyricsV0==='string'){
            remote.musicIntake=intake;remote.workflow=intake.workflow;
            if(p&&!p.sample){p.musicIntake=intake;p.workflow=intake.workflow}
          }
        }catch{}
      }
      if(!p)state().projects.unshift({versions:[],links:[],sample:false,registryRecord:true,priority:'normal',...remote});
      else if(!p.sample){
        if(remote.selectedLocalAudioId){p.selectedLocalAudioId=remote.selectedLocalAudioId;p.selectedLocalAt=remote.selectedLocalAt}
        if(remote.catalogId)Object.assign(p,remote);
        if(remote.folderCover)p.folderCover=remote.folderCover;
        if(Number.isInteger(remote.manualProgress))p.manualProgress=remote.manualProgress;
      }
    }
  }
  async function refresh(){if(!demo)merge(await api('/api/v1/studio'))}
  function accessibleError(e){
    return ({duplicate_revision:'این نسخه از منبع قبلاً ثبت شده است.',stale_prompt:'نسخهٔ جدیدتری وجود دارد. از نسخهٔ آخر شروع کنید.',invalid_prompt:'منبع معتبر وارد کنید و اطلاعات محرمانه را حذف کنید.',stale_revision:'اطلاعات تغییر کرده، دوباره ذخیره کنید.',emergency_stop:'توقف اضطراری فعال است.',authorization_required:'مجوز بررسی لازم است.',dispatch_blocked:'ارسال به سرویس فعال نیست.',invalid_return:'مشخصات یا هش خروجی تطابق ندارد.',stale_approval:'نسخهٔ جدیدتری وجود دارد.'})[e.data?.error]||e.data?.error||e.message;
  }
  async function commit(p,action,values={}){
    if(demo)throw Error('این نسخه فقط برای نمایش است.');
    if(db.revision==null||action==='create')await refresh();
    const payload={projectId:p.id,project:{title:p.title,kind:routeLabels[p.kind]?p.kind:'project',specialtyId:p.specialtyId||'tech'},action,...values,expectedRevision:db.revision};
    try{
      const data=await api('/api/v1/studio',{method:'POST',headers:{'Idempotency-Key':'studio-'+crypto.randomUUID()},body:JSON.stringify(payload)});
      merge(data);return data;
    }catch(e){if(e.status===409)await refresh();throw e}
  }
  function guard(handler){
    return async function(e){
      if(this.dataset.busy)return;
      this.dataset.busy='1';
      try{await handler.call(this,e)}catch(err){toast(accessibleError(err),'warn')}
      finally{delete this.dataset.busy}
    };
  }
  function folderSummary(p) {
    const entries = items(p);
    const latestEntry = entries.at(-1);
    const latestTask = db.tasks.filter(task => task.projectId === p.id)
      .sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt))[0];
    const latestAudio = assets(p)[0];
    const actions = [
      latestEntry && { at: latestEntry.at, label: titles[latestEntry.panel] || ({ note: 'یادداشت تازه', render: 'رندر فیلم', approval: 'بازبینی', progress: 'ثبت پیشرفت' }[latestEntry.type]) },
      latestTask && { at: latestTask.updatedAt, label: latestTask.title },
      latestAudio && { at: latestAudio.createdAt, label: latestAudio.filename },
    ].filter(action => action?.label && Number.isFinite(Date.parse(action.at)));
    actions.sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
    return actions[0]?.label || fa(entries.filter(entry => entry.type === 'note').length) + ' یادداشت';
  }
  function cover(p){
    const src=/^data:image\/webp;base64,/.test(p.folderCover||'')?p.folderCover:safeUrl(p.coverUrl||p.versions?.find(v=>v.coverUrl)?.coverUrl);
    const music=p.kind==='music';
    const hue=[...String(p.id)].reduce((a,c)=>a*31+c.charCodeAt(0)|0,0)%360;
    return `<button type="button" class="folder${src||p.screenshot?'':' fallback-art'}" title="${esc(p.title)}" data-folder="${esc(p.id)}">
      <img class="folder-back" ${p.screenshot&&!src?'data-shotimg="'+esc(p.id)+'"':''} loading="lazy" referrerpolicy="no-referrer" alt="" src="${esc(src||('assets/public-demo/'+(music?'vinyl':'folder-insert')+'.webp'))}" style="${src||p.screenshot?'':'filter:hue-rotate('+hue+'deg)'}">
      <span class="folder-front"><svg class="glass-lip" viewBox="0 0 300 180" preserveAspectRatio="none" aria-hidden="true"><path d="M1 22Q1 1 22 1H97Q106 1 113 7L139 28Q145 33 154 33H278Q299 33 299 55V158Q299 179 278 179H22Q1 179 1 158Z"/></svg><strong dir="auto">${esc(p.title)}</strong><small>${esc(folderSummary(p))}</small>${icon('arrow-up-left')}</span></button>`;
  }
  function noteForm(){return `<form class="folder-note"><input class="input" name="text" required maxlength="2000" aria-label="نظر و توضیح" placeholder="نظر یا توضیح…"><button class="btn btn--small btn--ghost">ثبت</button></form>`}
  function noteRecord(v){
    return `<article data-entry="${esc(v.id)}"><small>${time(v.at)}</small><b>یادداشت</b>
      ${v.assetId&&v.second!=null?`<button type="button" class="btn btn--ghost btn--small" data-cue="${esc(v.assetId)}" data-second="${Number(v.second)}">پخش از ${clock(v.second)}</button>`:''}
      <p dir="auto">${esc(v.text)}</p></article>`;
  }
  function noteBind(el,p){
    const form=$('.folder-note',el);
    if(!form)return;
    form.onsubmit=guard(async e=>{
      e.preventDefault();
      const f=e.currentTarget, t=f.elements.text.value.trim();if(!t)return;
      const player=assets(p).some(x=>x.id===listening?.audio.dataset.assetId)?listening.audio:$('.deck audio',el);
      const mark=player?.dataset.assetId?{assetId:player.dataset.assetId,second:player.currentTime}:{};
      const saved=await commit(p,'note',{text:t,...mark});f.reset();toast('یادداشت در پوشه ثبت شد.');
      if(el.classList.contains('modal')){
        const log=$('.folder-log',el);
        if(!log.querySelector('article'))log.textContent='';
        log.insertAdjacentHTML('afterbegin',noteRecord(saved.entries.find(v=>v.id===saved.ids[0])));
        const query=$('.log-search',el);query.value='';query.oninput();
      }
      else if(!$('.has-take',el)) $('.folder-front small',el).textContent=folderSummary(p);
    });
  }
  function controls(el,p,linksOnly=false){
    const panel=$('.deck',el);if(!panel)return;
    const source=linksOnly?[]:assets(p).sort((a,b)=>Number(b.id===p.selectedLocalAudioId)-Number(a.id===p.selectedLocalAudioId));
    const external=(p.versions||[]).filter(verified);
    if(listening&&source.length){
      listening.mount(el,p,panel);
      if(!external.length)return;
      const more=document.createElement('details');
      more.innerHTML='<summary>نسخه‌های پیوندی تأییدشده</summary><div class="deck"></div>';
      panel.after(more);controls(more,p,true);return;
    }
    const list=[...source,...external];
    if(!list.length&&!demo){
      panel.innerHTML='<div class="missing-track"><span>بدون فایل صوتی</span>'+(el.classList.contains('folder-modal')?'<small>از بخش ضبط و مسترینگ، فایل مجاز را انتخاب کنید.</small>':'<button type="button" class="btn btn--ghost btn--small">افزودن صدا</button>')+'</div>';
      const add=$('button',panel);
      if(add)add.onclick=()=>{open(p);const f=$('#soundFile');if(f){f.scrollIntoView({block:'center'});f.focus()}};
      return;
    }

    panel.innerHTML=`<div class="deck-readout"><span dir="ltr">0:00 / ${clock(list[0]?.durationSec)}</span><b>${list.length?fa(list.length)+' نسخه':'بدون فایل صوتی'}</b></div>
      <audio preload="none"></audio>
      <input type="range" min="0" max="1000" value="0" class="seek" aria-label="موقعیت پخش">
      <div class="transport"><button type="button" data-prev aria-label="نسخهٔ قبلی">${icon('arrow-up-left')}</button><button type="button" data-play aria-label="پخش">${icon('play')}</button><button type="button" data-next aria-label="نسخهٔ بعدی">${icon('arrow-up-left')}</button>
      <select aria-label="سرعت پخش" dir="ltr">${[1,.75,1.25,1.5,2].map(n=>`<option value="${n}">${n}×</option>`).join('')}</select><input type="range" min="0" max="1" value=".85" step=".01" aria-label="بلندی صدا"></div>
      ${list.length?`<select class="select track-list" aria-label="انتخاب نسخه">${options(list.map((v,i)=>[String(i),v.filename||v.title||v.id]))}</select>`:''}`;
    const audio=$('audio',panel),seek=$('.seek',panel),play=$('[data-play]',panel),track=$('.track-list',panel),label=$('.deck-readout span',panel);
    if(!list.length){all('input,button,select',panel).forEach(n=>n.disabled=true);return}
    const speed=$('.transport select',panel),volume=$('.transport input',panel);
    const loop=document.createElement('button');
    loop.type='button';loop.className='loop-track';loop.textContent='تکرار';
    loop.setAttribute('aria-pressed','false');
    loop.onclick=()=>{audio.loop=!audio.loop;loop.setAttribute('aria-pressed',String(audio.loop))};
    $('.deck-readout',panel).append(loop);
    let cue=null;
    const history=$('.folder-log',el);
    if(history)history.onclick=e=>{
      const b=e.target.closest('[data-cue]');if(!b||play.dataset.busy)return;
      const index=list.findIndex(v=>v.id===b.dataset.cue);
      if(index<0){toast('فایل این یادداشت در دسترس نیست.','warn');return}
      if(track.selectedIndex!==index){track.selectedIndex=index;reset()}
      const second=Number(b.dataset.second);
      if(audio.readyState){audio.currentTime=second;if(audio.paused)play.click()}
      else{cue=second;play.click()}
      panel.scrollIntoView({block:'center'});
    };
    audio.onloadedmetadata=()=>{if(cue!==null){audio.currentTime=cue;cue=null}};
    audio.volume=.85;
    function reset(){
      cue=null;seek.style.setProperty('--pos','0%');audio.pause();if(audio.src.startsWith('blob:'))URL.revokeObjectURL(audio.src);
      audio.removeAttribute('src');delete audio.dataset.assetId;audio.load();seek.value=0;
      label.textContent='0:00 / '+clock(list[track.selectedIndex].durationSec);
    }
    const start=guard(async()=>{
      if(!audio.paused){audio.pause();return}
      if(!audio.getAttribute('src')){
        const v=list[track.selectedIndex];
        if(v.sourceSha256){
          const res=await request('/api/v1/music/audio/assets/'+encodeURIComponent(v.id)+'/content');
          const bytes=await res.arrayBuffer();
          if(await hash(bytes)!==v.sourceSha256)throw Error('هش فایل صوتی تطابق ندارد');
          if(!el.isConnected||v!==list[track.selectedIndex])return;
          audio.src=URL.createObjectURL(new Blob([bytes],{type:v.mimeType}));audio.dataset.assetId=v.id;
        }else audio.src=safeUrl(v.url);
      }
      all('audio').forEach(n=>{if(n!==audio)n.pause()});
      audio.playbackRate=Number(speed.value);await audio.play();
    });
    play.onclick=start;track.onchange=reset;
    for(const [selector,step] of [['[data-prev]',-1],['[data-next]',1]]){
      const b=$(selector,panel);b.disabled=list.length<2;
      b.onclick=()=>{track.selectedIndex=(track.selectedIndex+step+list.length)%list.length;reset();play.click()};
    }
    speed.onchange=()=>audio.playbackRate=Number(speed.value);
    volume.oninput=()=>audio.volume=Number(volume.value);
    seek.oninput=()=>{if(Number.isFinite(audio.duration))audio.currentTime=audio.duration*seek.value/1000};
    audio.ontimeupdate=()=>{if(!audio.duration)return;seek.value=audio.currentTime/audio.duration*1000;seek.style.setProperty('--pos',seek.value/10+'%');label.textContent=clock(audio.currentTime)+' / '+clock(audio.duration)};
    audio.onplay=()=>{play.innerHTML=icon('pause');play.setAttribute('aria-label','مکث')};
    audio.onpause=()=>{play.innerHTML=icon('play');play.setAttribute('aria-label','پخش')};
  }
  const clean=new MutationObserver(changes=>{
    for(const change of changes)for(const old of change.removedNodes)if(old.nodeType===1&&!old.isConnected)
      for(const a of old.querySelectorAll('audio,video')){a.pause();if(a.src.startsWith('blob:'))URL.revokeObjectURL(a.src)}
  });
  clean.observe(document.body,{childList:true,subtree:true});
  async function loadPoster(job,img){
    try{
      const data=await (await request('/api/v1/studio/film/'+encodeURIComponent(job.id)+'/cover.png')).arrayBuffer();
      if(await hash(data)!==job.output.files['cover.png'])throw Error('invalid_poster');
      if(!img.isConnected)return;
      const url=URL.createObjectURL(new Blob([data],{type:'image/png'}));
      img.onload=img.onerror=()=>URL.revokeObjectURL(url);
      img.style.filter='none';img.src=url;
    }catch{img.alt='پوستر رندر در دسترس نیست'}
  }
  function mount(el,p){
    if(!p||el.querySelector('.folder'))return;
    if(el.classList.contains('music-card')){
      $('.music-card__art',el).outerHTML=cover(p);
      const body=$('.music-card__body',el),extra=$('.music-card__details',el);
      for(const node of all('.music-card__head,.music-card__player,.music-progress,.music-progress__unknown,.music-card__actions,.v7-actions',body))extra.append(node);
      const slider=$('.music-progress',extra);
      if(slider){
        el.prepend(slider);
        const range=$('input',slider),n=document.createElement('input');
        n.type='number';n.min=0;n.max=100;n.value=range.value;n.setAttribute('aria-label','درصد دستی '+p.title);
        n.onchange=()=>{range.value=n.value;range.dispatchEvent(new Event('input'));range.dispatchEvent(new Event('change'))};
        range.addEventListener('input',()=>{
          n.value=range.value;
          const bar=$('.rail.meter',body);
          if(bar)bar.outerHTML=rail(+range.value);
        });slider.append(n);
      }
      body.insertAdjacentHTML('afterbegin',`<div class="deck"></div>${rail(p.manualProgress??p.progress)}${demo?'':noteForm()}`);
    }else{
      const original=document.createElement('details');
      original.innerHTML='<summary>اطلاعات و پیوندها</summary>';
      original.append(...el.children);el.replaceChildren(...(original.children.length>1?[original]:[]));
      el.insertAdjacentHTML('afterbegin',cover(p)+ (p.kind==='music'?'<div class="deck"></div>':'')+rail(p.manualProgress??p.progress)+(demo?'':noteForm()));
    }
    const sleeve=$('.folder',el);
    sleeve.onpointermove=e=>{
      if(e.pointerType!=='mouse'||document.body.classList.contains('reduced')||matchMedia('(prefers-reduced-motion: reduce)').matches)return;
      const rect=sleeve.getBoundingClientRect(),x=(e.clientX-rect.left)/rect.width;
      sleeve.style.setProperty('--lamp',x*100+'%');
      sleeve.style.setProperty('--turn',((x-.5)*12)+'deg');
    };
    sleeve.onpointerleave=()=>{sleeve.style.removeProperty('--lamp');sleeve.style.removeProperty('--turn')};
    if(!demo&&p.kind==='film'&&!p.folderCover&&!p.coverUrl&&!p.screenshot){
      const job=items(p).findLast(v=>v.type==='render'&&v.status==='rendered'&&v.output?.files?.['cover.png']);
      if(job)loadPoster(job,$('.folder-back',el));
    }
    controls(el,p);noteBind(el,p);
  }
  document.addEventListener('click',e=>{
    const f=e.target.closest('[data-folder]');if(!f)return;
    const p=project(f.dataset.folder);if(p)open(p);
  });


  const statusNames={draft:'پیش‌نویس',approved:'تأیید داخلی',dispatching:'ارسال ثبت شده',interrupted:'رندر ناتمام، امکان ساخت دوباره',needs_review:'نتیجه نامعلوم، پیش از ارسال مجدد رسید را بررسی کنید',returned:'پاسخ سرویس',imported:'ورود دستی',manual_unverified:'دستی، تأیید نشده'};
  const destinations={
    film:{video:'scenes',storyboard:'storyboard',timeline:'edit',subtitles:'subtitles',fa_dubbing:'fa_dubbing'},
    music:{suno_music:'suno'},command:{handoff:'handoff'}
  };
  function routeChoice(kind){
    const [base,q]=location.hash.split('?');
    if(base!=='#/'+kind)return;
    const params=new URLSearchParams(q),lane=params.get('lane'),key=params.get('module');
    const map=destinations[kind];
    if(!map||!Object.hasOwn(map,key)||!['gpt','gemini'].includes(lane))return;
    return {lane,panel:map[key],key};
  }
  function routeBanner(host){
    const kind=location.hash.slice(2).split('?')[0],choice=routeChoice(kind);
    if(!choice||!host)return;
    const {lane,panel,key}=choice;
    host.insertAdjacentHTML('afterbegin',`<section class="lane-route"><div><b>${esc(titles[panel])}</b><small>پوشه را انتخاب کنید تا نسخهٔ جدید را آماده کنید. ارسال جداگانه است.</small></div>
    ${['gpt','gemini'].map(k=>`<a href="#/${kind}?lane=${k}&module=${key}" aria-current="${k===lane?'page':'false'}">${k==='gpt'?'GPT':'Gemini'}</a>`).join('')}
    <a href="#/${kind}" aria-label="پاک کردن انتخاب مسیر">×</a></section>`);
  }
  function open(p){
    const music=p.kind==='music';
    const history=items(p);
    const tasks=[...new Map([...state().tasks,...db.tasks].filter(t=>t.projectId===p.id||t.sourceProjectId===p.id).map(t=>[t.id,t])).values()];
    const panels=fields[p.kind]||['brief','report','handoff','qa'];
    const versions=history.filter(v=>v.type==='version').reverse();
    const records=history.slice().reverse().map(v=>{
      if(v.catalogId||v.type==='catalogMedia')return '';
      if(v.type==='note')return noteRecord(v);
      const current=versions.find(x=>x.panel===v.panel&&x.provider===v.provider&&x.catalogId===v.catalogId&&x.stage===v.stage)===v;
      const title=({measure:'تحلیل محلی سیگنال',chooseAudio:'انتخاب نسخهٔ محلی',lyricApproval:'تأیید هنری متن',directionApproval:'انتخاب جهت موسیقی',songLink:'اتصال نسخه',original:'ترانهٔ اصلی',lane:'مسیر تولید',songApproval:'تأیید نسخه',songExport:'بستهٔ سونو',review:'ارزیابی دستی مستر',reviewTasks:'در صف ارزیابی مستر',created:'شروع',cover:'طرح پوشه',assigned:'تسک برای '+v.agent,note:'یادداشت',approval:'تأیید',import:'نتیجهٔ واردشده',version:titles[v.panel],progress:'پیشرفت دستی'})[v.type];
      const active=v.type==='version'&&current;
      const route=db.providers[v.provider];
      const canSend=active&&route?.enabled&&v.model===route.model&&route.policy?.policyHash===v.policyHash&&route.policy.panels.includes(v.panel);
      return `<article data-entry="${esc(v.id)}"><small>${time(v.at)}</small><b>${esc(title||v.type)} ${esc(v.provider||'')} ${v.version?'· '+fa(v.version):''} ${statusNames[v.status]||''}</b>
       ${v.second!=null?' <span dir="ltr">'+clock(v.second)+'</span>':''}<p dir="auto">${esc(v.text??(v.type==='progress'?fa(v.value)+'٪':''))}</p>
       ${v.assetId?esc(assets(p).find(x=>x.id===v.assetId)?.filename||''):''}
       ${v.type==='review'?v.data.map((r,i)=>`<p>${criteria[i]} · ${fa(r.score)} / ۱۰ · ${esc(r.evidence)}</p>`).join(''):''}
       ${v.report?`<pre>${esc(v.report)}</pre><small>${esc(v.actualModel)} · ${esc(v.remoteId)}</small>`:''}
       ${active&&v.status==='draft'?button('approve','تأیید همین نسخه')+(canSend?button('send','تأیید و ارسال به '+v.provider+' · '+esc(v.model)+' · سقف '+(route.policy.estimate/1000000).toFixed(6)+' USD'): ''):''}
       ${active&&v.status==='approved'?button('export','دریافت بستهٔ تحویل')+`<label class="btn btn--ghost btn--small">ورود خروجی JSON<input type="file" accept=".json" data-return hidden></label>`:''}
       ${v.type==='version'?button('reuse','ویرایش در نسخهٔ تازه'):''}</article>`;
    }).join('');
    const disabled=demo||p.sample;
    const percent=p.manualProgress??p.progress;
    show(modalHead(esc(p.title))+`<div class="folder-content">
      <small>${time(p.createdAt)}</small>
      <p dir="auto">${esc(p.notes||p.nextAction||'')}</p>
      ${music?'<div class="deck"></div>':''}
      ${disabled?'<p>این پوشه نمایشی است.</p>':`
      ${['toop','sara','command','news','prompt'].includes(p.kind)?'<section class="adapters"></section>':''}
      ${p.kind==='analysis'?'<section class="analysis-editor"></section>':''}
      ${p.kind==='film'?'<section class="film-editor"></section>':''}
      ${['film','music'].includes(p.kind)?'<details><summary>قرارداد ورودی Google AI Studio</summary><label>ثبت مشخصات خروجی برای بررسی، بدون اجرا<input type="file" id="studioManifest" accept=".json"></label></details>':''}
      <nav class="out-links out-portal-links" aria-label="خروجی‌های پروژه">
        <a class="btn btn--small btn--ghost" href="#/gallery?project=${encodeURIComponent(p.id)}">گالری پروژه</a>
        <a class="btn btn--small btn--ghost" href="#/output-import?project=${encodeURIComponent(p.id)}${['music','film'].includes(p.kind)?'&amp;source='+p.kind:''}">ثبت خروجی</a>
        <a class="btn btn--small btn--ghost" href="#/google-studios?project=${encodeURIComponent(p.id)}">مرکز گوگل</a>
        ${['film','music'].includes(p.kind)?`<a class="btn btn--small btn--ghost" href="#/atelier?project=${encodeURIComponent(p.id)}">Gemini Studio v2</a>`:''}
      </nav>
      ${noteForm()}
      ${p.catalogId?`<a class="btn btn--solid" href="#/prompt-hub?item=${encodeURIComponent(p.catalogId)}">پروندهٔ سارا و گزارش‌ها</a>`:''}
      <div class="folder-actions"><label>طرح پوشه<input type="file" accept="image/png,image/jpeg,image/webp" id="folderCover"></label>
      <form id="folderProgress"><label>پیشرفت دستی <output>${Number.isFinite(percent)?fa(percent)+'٪':'نامشخص'}</output><input name="percent" type="range" min="0" max="100" value="${Number(percent)||0}" dir="ltr"></label><button class="btn btn--ghost btn--small">ذخیره</button></form></div>
      <form class="folder-assign"><h3>تسک جدید</h3><input class="input" required maxlength="300" aria-label="شرح تسک" placeholder="شرح تسک" name="text">
      <label>مسئول<select class="select" name="agent">${options([...agents.map(a=>[a.id,a.name]),['codex','Codex'],['work','Work'],['sara','سارا']])}</select></label>
      <label>موعد<input name="dueDate" type="date" class="input"></label><button class="btn btn--solid">ثبت تسک و رونوشت برای سارا</button></form>
      ${music?`<details class="lanes" ${location.hash.includes('lane=')?'open':''}></details><details class="recording" open><summary>مسترینگ زنده، ضبط و ارزیابی</summary>
      <input type="file" accept="audio/*" aria-label="انتخاب فایل صوتی" id="soundFile">
      ${button('record','ضبط صدا')+button('stop','پایان ضبط')}<audio id="monitor" controls></audio><canvas width="600" height="90" aria-label="شکل موج"></canvas><output role="status"></output>
      ${button('pause','مکث یا ادامه')+button('discard','لغو ضبط')+mastering(p)}</details>`:''}
      <details class="studio-panel" ${['analysis','film','prompt','sara','command','toop'].includes(p.kind)?'open':''}><summary>تولید، نسخه‌ها و گزارش‌ها</summary>
      <form id="folderVersion">
      <label>بخش<select name="panel" class="select">${options(panels.map(id=>[id,titles[id]]))}</select></label>
      <textarea class="input" name="text" required maxlength="32000" rows="5" dir="auto" aria-label="متن نسخه" placeholder="شرح، متن یا دستور تولید…"></textarea>
      ${p.kind==='analysis'?'<label><input type="checkbox" required name="authorized">مجوز بررسی این نرم‌افزار و استفاده از شواهد را دارم.</label>':''}
      <fieldset><legend>مسیر تولید</legend>${['gpt','gemini'].map(k=>`<label><input type="checkbox" name="provider" value="${k}"> ${k==='gpt'?'GPT':'Gemini'} · ${esc(db.providers[k]?.model||'بدون مدل فعال')}</label>`).join('')}</fieldset>
      <button class="btn btn--solid">ذخیرهٔ نسخه</button><small>بدون انتخاب سرویس، نسخهٔ محلی ثبت می‌شود. هیچ داده‌ای با ذخیره ارسال نمی‌شود.</small>
      </form></details>`}
      <h3>تسک‌های پروژه · ${fa(tasks.length)}</h3>
      ${tasks.map(t=>`<a class="folder-task" href="#/tasks?focus=${encodeURIComponent(t.id)}">${esc(t.title)} · ${esc(t.responsibleAgent||t.assigneeId||'—')} · ${esc(t.status)}</a>`).join('')}
      <h3>تاریخچه و یادداشت‌ها</h3><input class="input log-search" type="search" placeholder="جست‌وجو در نسخه‌ها و یادداشت‌ها" aria-label="جست‌وجو در تاریخچه"><div class="folder-log">${records||'هنوز تغییری ثبت نشده است.'}</div>
      <details><summary>همهٔ اطلاعات، نسخه‌های قبلی و شواهد</summary><pre dir="auto">${esc(JSON.stringify({project:p,tasks,files:assets(p),history},(k,v)=>['folderCover','artwork'].includes(k)?undefined:v,2))}</pre></details>
    </div>`,'folder-modal');
    const el=$('.folder-modal');
    const query=$('.log-search',el);
    query.oninput=()=>{
      const q=query.value.trim().toLocaleLowerCase();
      for(const row of all('.folder-log article',el)){
        const entry=items(p).find(x=>x.id===row.dataset.entry);
        row.hidden=!!q&&!(row.textContent+' '+JSON.stringify(entry?.data||{})).toLocaleLowerCase().includes(q);
      }
    };
    if(music)controls(el,p);
    if(disabled)return;
    noteBind(el,p);
    function repaint(){close();render();open(project(p.id)||p)}
    $('#folderCover').onchange=guard(async e=>{
      const file=e.target.files[0];if(!file)return;
      if(file.size>10000000||!['image/png','image/jpeg','image/webp'].includes(file.type))throw Error('PNG، JPEG یا WebP تا ۱۰ مگابایت');
      const img=await createImageBitmap(file),c=document.createElement('canvas');
      const scale=Math.min(1,768/Math.max(img.width,img.height));
      c.width=Math.max(1,img.width*scale);c.height=Math.max(1,img.height*scale);c.getContext('2d').drawImage(img,0,0,c.width,c.height);img.close();
      await commit(p,'cover',{data:c.toDataURL('image/webp',.87)});repaint();
    });
    const slider=$('#folderProgress input');
    slider.oninput=()=>$('#folderProgress output').textContent=fa(slider.value)+'٪';
    $('#folderProgress').onsubmit=guard(async e=>{e.preventDefault();await commit(p,'progress',{value:+slider.value});repaint()});
    $('.folder-assign').onsubmit=guard(async e=>{
      e.preventDefault();await commit(p,'task',Object.fromEntries(new FormData(e.target)));await sync();repaint();toast('در صف مسئول و سارا ثبت شد.');
    });
    if(p.kind==='sara'&&library){
      const version=$('#folderVersion',el);
      version.querySelector('textarea').placeholder='متن گفتگو یا درخواست برای این پروژه…';
      version.querySelector('textarea').insertAdjacentHTML('afterend','<button type="button" class="btn btn--ghost" hidden data-local-speech>دیکتهٔ فارسی روی دستگاه</button><small class="voice-check">بررسی دیکتهٔ محلی…</small>');
      const mic=$('[data-local-speech]',version);
      library.dictation(mic,version.elements.text).catch(()=>{}).finally(()=>{
        $('.voice-check',version).textContent=mic.hidden?'مدل محلی دیکتهٔ فارسی در این مرورگر در دسترس نیست.':'گفتار پیش از ذخیره قابل ویرایش است.';
      });
    }
    $('#folderVersion').onsubmit=guard(async e=>{
      e.preventDefault();const f=new FormData(e.target),providers=f.getAll('provider');
      await commit(p,'draft',{panel:f.get('panel'),providers:providers.length?providers:['local'],text:f.get('text'),authorized:f.has('authorized')});repaint();
    });
    for(const node of all('[data-entry]',el)){
      const v=history.find(x=>x.id===node.dataset.entry);
      const binding={entryId:v.id,hash:v.hash};
      for(const b of all('[data-action]',node))b.onclick=guard(async()=>{
        const act=b.dataset.action;
        if(act==='export')return download('handoff-'+v.id+'.json',JSON.stringify({schema:'milad-handoff/1',projectId:p.id,entryId:v.id,provider:v.provider,panel:v.panel,inputHash:v.hash,text:v.text,model:v.model},null,2),'application/json');
        if(act==='reuse'){
          $('.studio-panel').open=true;const f=$('#folderVersion');f.elements.panel.value=v.panel;f.elements.text.value=v.text;
          all('[name=provider]',f).forEach(n=>n.checked=n.value===v.provider);f.elements.text.focus();return;
        }
        const send=act==='send';
        const policy=db.providers[v.provider]?.policy;
        await commit(p,'approve',{...binding,dispatch:send,consent:send,...(send?{policyHash:v.policyHash,maxMicroUSD:policy.estimate}:{})});repaint();
      });
      const file=$('[data-return]',node);
      if(file)file.onchange=guard(async()=>{
        if(!file.files[0]||file.files[0].size>500000)throw Error('فایل JSON کوچک‌تر از ۵۰۰ کیلوبایت لازم است.');
        await commit(p,'import',{...binding,packet:JSON.parse(await file.files[0].text())});repaint();
      });
    }
    if($('.adapters',el))adapters(p,$('.adapters',el));
    if(p.kind==='analysis')engineering(p,$('.analysis-editor',el));
    if($('#studioManifest'))$('#studioManifest').onchange=guard(async e=>{
      const file=e.target.files[0];if(!file||file.size>80000)throw Error('قرارداد JSON زیر ۸۰ کیلوبایت لازم است.');
      await commit(p,'registerManifest',{manifest:JSON.parse(await file.text())});toast('مشخصات ثبت شد. اجرای افزونه غیرفعال است.');
    });
    if(p.kind==='film')filmEditor(p,$('.film-editor',el));
    if(music){recording(p,repaint);lanes(p,$('.lanes',el))}
    const choice=routeChoice(p.kind);
    if(choice){
      const form=$('#folderVersion',el);
      form.elements.panel.value=choice.panel;
      for(const box of all('[name=provider]',form))box.checked=box.value===choice.lane;
      const panel=$(music?'.lanes':'.studio-panel',el);
      panel.open=true;
      requestAnimationFrame(()=>{if(panel.isConnected)panel.scrollIntoView({block:'start'})});
    }
  }


  const catalogKinds=[['prompts','پرامپت'],['references','ایده و مرجع'],['skills','مهارت'],['workflows','گردش کار'],['bots','ربات و دستیار'],['teams','تیم']];
  const topics=[['suno','Suno'],['image','تصویر'],['video','ویدئو'],['software','نرم‌افزار'],['writing','نوشتن'],['other','سایر']];
  const reviewed=v=>db.entries.findLast(e=>e.type==='catalogReview'&&e.entryId===v.id&&e.hash===v.hash&&e.projectId===v.projectId)?.status==='reviewed';
  const library=demo?null:window.createLibrary({api,request,merge,store:()=>db,commit,guard,esc,hash,toast,options,reviewed,open,project,download,fa,sync,topics,rail});
  function catalogReceipt(){
    return {schema:'milad-private-catalog/1',generatedAt:new Date().toISOString(),revision:db.revision,
      items:db.entries.filter(v=>v.type==='catalog').map(v=>({id:v.id,projectId:v.projectId,kind:v.kind,topic:v.topic,
        title:v.title,source:v.source,license:v.license,revision:v.revision,priority:v.priority,tags:v.tags,mediaIds:v.mediaIds,hash:v.hash,textHash:v.textHash,parent:v.parent,reviewed:reviewed(v)}))};
  }
  function catalogView(root){
    const rows=db.entries.filter(e=>e.type==='catalog'&&project(e.projectId)?.kind==='prompt').reverse();
    const query=new URLSearchParams(location.hash.split('?')[1]);let kind='';
    root.innerHTML=`<div class="catalog-kinds"><button type="button" data-kind="">همه</button>${catalogKinds.map(([key,title])=>`<button data-kind="${key}" type="button">${title}<b>${fa(rows.filter(x=>x.kind===key).length)}</b></button>`).join('')}</div>
      <div class="catalog-filters"><input class="input" type="search" aria-label="جست‌وجوی کتابخانه" placeholder="عنوان، متن، تگ یا منبع">
      <select class="select" name="topic" aria-label="موضوع">${options([['','همهٔ موضوع‌ها'],...topics])}</select>
      <select class="select" name="priority" aria-label="اولویت">${options([['','همهٔ اولویت‌ها'],...library.priorities])}</select>
      <select class="select" name="state"  aria-label="وضعیت بررسی">${options([['','همهٔ نسخه‌ها'],['yes','بازبینی‌شده'],['no','در انتظار بررسی']])}</select></div><div class="catalog-matches"></div>`;
    function draw(){
      for(const btn of all('[data-kind]',root))btn.setAttribute('aria-pressed',String(btn.dataset.kind===kind));
      const q=$('input',root).value.trim().toLowerCase(),topic=$('[name=topic]',root).value,filter=$('[name=state]',root).value;
      const priority=$('[name=priority]',root).value;
      const results=rows.filter(x=>(!kind||x.kind===kind)&&(!priority||(x.priority||'normal')===priority)&&(!topic||(x.topic||'other')===topic)&&(!filter||reviewed(x)===(filter==='yes'))&&
        [x.title,x.source,x.text,x.description,...(x.tags||[]),x.license,x.revision,project(x.projectId)?.title].some(t=>t?.toLowerCase().includes(q)));
      const cards=$('.catalog-matches',root);
      cards.innerHTML=results.map(v=>`<article>
       <small>${esc(topics.find(t=>t[0]===v.topic)?.[1]||'سایر')} · ${esc(v.revision)}</small>
       <h3 dir="auto">${esc(v.title||project(v.projectId).title)}</h3>
       <span>${reviewed(v)?'بازبینی‌شده':'در انتظار بررسی'}</span>
       ${library.preview(v)}
       <button class="btn btn--ghost" data-item="${v.id}" type="button">بررسی نسخه</button>
       <button class="btn btn--solid" data-item="${v.id}" data-manager type="button">ارجاع به مدیر</button></article>`).join('')||'<p>نسخه‌ای با این مشخصات ثبت نشده است.</p>';
      all('[data-item]',cards).forEach(b=>b.onclick=()=>library.focus(results.find(v=>v.id===b.dataset.item),b.hasAttribute('data-manager')));
    }
    all('[data-kind]',root).forEach(b=>b.onclick=()=>{kind=b.dataset.kind;draw()});
    $('[name=priority]',root).value=query.get('priority')||'';
    root.oninput=draw;draw();
  }
  // One fixed UTF-8 JSON entry, stored without compression. No paths or extraction.
  function captureZip(bytes){
    const name=new TextEncoder().encode('capture.json');
    let crc=0xffffffff;
    for(const byte of bytes){
      crc^=byte;
      for(let bit=0;bit<8;bit++)crc=(crc>>>1)^((crc&1)?0xedb88320:0);
    }
    const offset=30+name.length+bytes.length, end=offset+46+name.length;
    const out=new Uint8Array(end+22),view=new DataView(out.buffer);
    const word=(i,v)=>view.setUint16(i,v,true),long=(i,v)=>view.setUint32(i,v,true);
    long(0,0x04034b50);word(4,20);word(12,33);long(14,~crc);
    long(18,bytes.length);long(22,bytes.length);word(26,name.length);
    out.set(name,30);out.set(bytes,30+name.length);
    long(offset,0x02014b50);word(offset+4,20);out.set(out.subarray(4,30),offset+6);
    out.set(name,offset+46);long(end,0x06054b50);word(end+8,1);word(end+10,1);
    long(end+12,end-offset);long(end+16,offset);
    return out;
  }
  async function captureFile(file){
    if(!/\.zip$/i.test(file.name))return JSON.parse(await file.text());
    const raw=new Uint8Array(await file.arrayBuffer());
    const payload=raw.slice(42,raw.length-80),expected=captureZip(payload);
    if(raw.length!==expected.length||raw.some((byte,i)=>expected[i]!==byte))throw Error('بستهٔ توپ معتبر نیست یا آسیب دیده است.');
    return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(payload));
  }
  function toopCapture(p,host){
    const key='milad-capture/1:toop:'+p.id;
    const read=()=>JSON.parse(localStorage.getItem(key)||'[]');
    const batch=()=>({schema:'milad-capture/1',projectId:p.id,client:'toop',items:read()});
    const zip=()=>captureZip(new TextEncoder().encode(JSON.stringify(batch())));
    const dialog=host.closest('.modal');
    dialog.insertAdjacentHTML('beforeend',`
      <button type="button" class="toop-ball" aria-label="ثبت سریع توپ" aria-expanded="false"><i class="ph ph-plus"></i></button>
      <form class="toop-sheet" hidden>
        <header>توپ · ${esc(p.title)} ${button('fold','جمع کردن')} ${button('dismiss','پنهان کردن')}</header>
        <label>عنوان<input class="input" name="title" maxlength="180" required></label>
        <details><summary>جزئیات، پیوست و زمان‌بندی</summary><label>لینک<input class="input" name="link" dir="ltr" type="url" pattern="https?://.+" maxlength="1000"></label>
        <label>یادداشت<textarea class="input" name="memo" rows="2" maxlength="900"></textarea></label>
        <label>موعد<input class="input" type="date" name="due"></label><small data-shamsi></small>
        <label>دسته<input class="input" name="category" maxlength="80" required value="general"></label>
        <label>اولویت<select name="priority" class="select">${options([['normal','عادی'],['low','کم'],['high','مهم'],['urgent','خیلی مهم']])}</select></label>
        <label>مسئول<select name="agent" class="select">${options([['','بدون مسئول'],['sara','سارا'],['gpt','GPT'],['gemini','Gemini']])}</select></label>
        <label>سقف پیوست‌ها به کیلوبایت<input class="input" type="number" min="1" max="1024" name="budget" value="1024" required></label>
        <label>تصویر یا فایل<input type="file" name="files" multiple></label></details>
        <button class="btn btn--solid">ثبت روی همین مرورگر</button>
        <output role="status"></output>
        <section>${button('zip','خروجی ZIP')} ${button('send','ثبت در تسک‌ها')} ${navigator.share?button('share','اشتراک‌گذاری'):''}</section>
        <small>خروجی شامل پیوست‌هاست و رمزگذاری نشده است. ارسال به برنامه‌های دیگر فقط با انتخاب خودتان است.</small>
      </form>`);
    host.insertAdjacentHTML('afterbegin',button('orb','نمایش توپ'));
    const ball=$('.toop-ball',dialog),sheet=$('.toop-sheet',dialog),msg=$('output',sheet);
    const act=k=>$('[data-action='+k+']',sheet);
    const date=sheet.elements.due,limit=sheet.elements.budget;
    limit.value=localStorage.getItem('toopKiB')||'1024';
    limit.onchange=()=>{if(limit.checkValidity())localStorage.setItem('toopKiB',limit.value)};
    date.oninput=()=>{$('[data-shamsi]',sheet).textContent=date.valueAsDate?
      date.valueAsDate.toLocaleDateString('fa-IR-u-ca-persian',{dateStyle:'full',timeZone:'UTC'}):''};
    function summary(){
      const items=read();
      msg.textContent=fa(items.length)+' در صف · '+items.map(t=>t.title).join(' · ');
      for(const id of ['zip','send','share'])if(act(id))act(id).disabled=!items.length;
    }
    function expand(open){
      sheet.hidden=!open;ball.hidden=open;
      ball.setAttribute('aria-expanded',String(open));
      if(open){summary();sheet.elements.title.focus()}else ball.focus();
    }
    let drag,moved=false;
    ball.onpointerdown=e=>{
      const r=ball.getBoundingClientRect();
      drag={x:e.clientX,y:e.clientY,left:r.left,top:r.top};
      moved=false;ball.setPointerCapture(e.pointerId);
    };
    ball.onpointermove=e=>{
      if(!drag)return;
      const x=e.clientX-drag.x,y=e.clientY-drag.y;
      if(Math.hypot(x,y)<5&&!moved)return;
      moved=true;
      ball.style.left=Math.max(0,Math.min(innerWidth-60,drag.left+x))+'px';
      ball.style.top=Math.max(0,Math.min(innerHeight-60,drag.top+y))+'px';
    };
    ball.onlostpointercapture=()=>{
      if(moved)ball.style.left=ball.getBoundingClientRect().left+30>innerWidth/2?Math.max(0,innerWidth-68)+'px':'8px';
      drag=null;
    };
    ball.onclick=e=>{if(!moved||!e.detail)expand(true)};
    $('[data-action=orb]',host).onclick=()=>{ball.style.cssText='';expand(true)};
    act('fold').onclick=()=>expand(false);
    act('dismiss').onclick=()=>{expand(false);ball.hidden=true;$('[data-action=orb]',host).focus()};
    sheet.onkeydown=e=>{if(e.key==='Escape'){e.stopPropagation();expand(false)}};
    sheet.onsubmit=async e=>{
      e.preventDefault();if(sheet.dataset.busy)return;
      sheet.dataset.busy='1';
      const f=sheet.elements;
      const item={id:crypto.randomUUID(),title:f.title.value.trim(),category:f.category.value.trim(),priority:f.priority.value,agent:f.agent.value,kind:'task',notes:[f.memo.value.trim(),f.link.value].filter(Boolean).join('\n'),dueDate:f.due.value||null,attachments:[]};
      const files=[...f.files.files];
      try{
        if(!item.title||!item.category||files.length>20)throw Error('عنوان، دسته و تعداد فایل‌ها را بررسی کنید.');
        let size=0;
        for(const file of files){
          size+=file.size;
          if(size>Number(limit.value)*1024||/[\x00-\x1f/:\\]/.test(file.name)||file.name.length>255)throw Error('اندازه یا نام پیوست معتبر نیست.');
          const bytes=new Uint8Array(await file.arrayBuffer());
          let bin='';
          for(let i=0;i<bytes.length;i+=8192)bin+=String.fromCharCode(...bytes.subarray(i,i+8192));
          item.attachments.push({name:file.name,size:file.size,sha256:await hash(bytes),content:btoa(bin)});
        }
        const items=read();
        for(const row of items)for(const a of row.attachments)size+=a.size;
        if(size>Number(limit.value)*1024||items.length>=50)throw Error('ابتدا صف را به تسک‌ها منتقل کنید.');
        localStorage.setItem(key,JSON.stringify([...items,item]));
        sheet.reset();limit.value=localStorage.getItem('toopKiB')||'1024';date.oninput();summary();
      }catch(err){msg.textContent='ذخیره نشد · '+err.message}
      finally{delete sheet.dataset.busy}
    };
    act('zip').onclick=()=>download('toop.zip',zip(),'application/zip');
    if(act('share'))act('share').onclick=async()=>{
      try{await navigator.share({files:[new File([zip()],'toop.zip',{type:'application/zip'})]})}
      catch{msg.textContent='اشتراک انجام نشد. خروجی ZIP در دسترس است.'}
    };
    act('send').onclick=async()=>{
      const work=batch();
      act('send').disabled=true;let confirmed=false;
      try{
        await refresh();
        await commit(p,'captureBatch',{batch:work});
        confirmed=true;
        const sent=new Set(work.items.map(t=>t.id));
        localStorage.setItem(key,JSON.stringify(read().filter(t=>!sent.has(t.id))));
        await sync();summary();msg.textContent+=' · ثبت تأیید شد';
      }catch{summary();msg.textContent+=confirmed?' · ثبت قطعی، تازه‌سازی ناموفق':' · رسید نامشخص، دریافت تأیید نشد. دوباره تلاش کنید.'}
    };
  }
  function adapters(p,host){
    const labels={toop:'ورود گروهی توپ',sara:'ثبت برای سارا',command:'ورود از کامند',news:'منابع خبر',prompt:'کتابخانهٔ پرامپت'};
    const client=['toop','command','sara'].includes(p.kind);
    const entries=items(p).filter(v=>v.type==='catalog');
    host.innerHTML=`<h3>${labels[p.kind]}</h3>
    ${client?`<details><summary>اتصال محدود · فقط ثبت در این پروژه</summary>
      <p>کلید تصادفی دستگاه را فقط در کلاینت مورد اعتماد وارد کنید. اعتبار یک روز است.</p>
      ${button('pair','ایجاد کلید یک‌بارنمایش')}<output dir="ltr"></output>
      <label>کلید برای لغو<input class="input" type="password" autocomplete="off"></label>${button('revoke','لغو مجوز')}</details>
      <label>فایل milad-capture/1 · JSON یا ZIP توپ<input class="input" type="file" accept=".json,.zip"></label><p class="batch-summary"></p>
      ${button('apply','ثبت موارد جدید','solid')}`:p.kind==='news'?`<label>فهرست خبرهای مجاز<input type="file" accept=".json"></label>
      <label><input type="checkbox">مجوز منبع و خلاصه‌ها را دارم</label>${button('apply','ثبت ورودی خبری')}`:`
      <form class="catalog-form">
      <select class="select" name="kind" aria-label="نوع ورودی">${options(catalogKinds)}</select>
      <input class="input" name="title" placeholder="عنوان" aria-label="عنوان ورودی" required maxlength="120">
      ${library.fields()}
      <label>منبع · برای نوشتهٔ شخصی local را نگه دارید<input class="input" name="source" value="local" required></label>
      <input class="input" name="revision" value="1" aria-label="نسخه" placeholder="نسخه" required>
      <input class="input" name="license" value="استفادهٔ شخصی" aria-label="مجوز" placeholder="مجوز" required>
      <textarea class="input" name="text" aria-label="متن برای بازبینی" placeholder="متن نهایی پرامپت · اختیاری"></textarea>
      <label><input type="checkbox" required>مجوز ثبت دارم</label>
      <button class="btn btn--solid">ثبت بدون اجرا</button></form>
      <input type="search" class="input" aria-label="جستجو در متن‌ها" placeholder="جست‌وجو در متن‌ها">
      ${entries.map(v=>`<details data-revision="${esc(v.id)}"><summary>${esc(v.title||v.kind)} · ${esc(v.revision)} · ${reviewed(v)?'بازبینی‌شده':'نیازمند بررسی'}</summary>
      <p>${esc(v.license)} · ${esc(v.source)}</p><code dir="ltr">${esc(v.hash)}</code>
      <pre dir="auto">${esc(v.text)}</pre><div class="library-flow"></div>
      ${button('revise','نسخهٔ جدید')}${reviewed(v)?button('copy','کپی متن')+button('review','لغو بازبینی'):button('review','متن و مجوز را بررسی کردم')}</details>`).join('')}`}`;
    const act=k=>$('[data-action='+k+']',host);
    if(p.kind==='prompt'){
      $('form',host).onsubmit=guard(async e=>{
        e.preventDefault();await library.save(p,e.target);adapters(p,host);
        if($('.catalog-browser'))catalogView($('.catalog-browser'));
      });
      $('input[type=search]',host).oninput=e=>all('[data-revision]',host).forEach(n=>n.hidden=!n.textContent.toLowerCase().includes(e.target.value.toLowerCase()));
      all('[data-revision]',host).forEach((row,i)=>{
        const v=entries[i],copy=$('[data-action=copy]',row);
        library.bind(row,p,v);
        if(copy)copy.onclick=guard(async()=>{await navigator.clipboard.writeText(v.text);toast('متن کپی شد.')});
        $('[data-action=revise]',row).onclick=()=>{
          const f=$('form',host);
          for(const k of ['kind','source','text','license','topic','title'])f.elements[k].value=v[k]||(k==='topic'?'other':'');
          library.restore(f,v);f.dataset.parent=v.id;f.elements.revision.value='';f.elements.revision.focus();
        };
        $('[data-action=review]',row).onclick=guard(async()=>{
          await commit(p,'catalogReview',{entryId:v.id,hash:v.hash,status:reviewed(v)?'quarantined':'reviewed',confirmed:true});
          adapters(p,host);
          if(row.dataset.manager&&reviewed(v)){
            const next=$('[data-revision="'+v.id+'"]',host);
            next.open=true;$('[data-lib=refer]',next)?.focus();
          }
          if($('.catalog-browser'))catalogView($('.catalog-browser'));
        });
      });return;
    }
    const file=$('input[type=file]',host);
    let loaded=null;
    act('apply').disabled=true;
    file.onchange=guard(async()=>{
      act('apply').disabled=true;
      const f=file.files[0];if(!f||f.size>1900000)throw Error('فایل JSON کوچک‌تر از ۱٫۹ مگابایت لازم است.');
      loaded=client?await captureFile(f):JSON.parse(await f.text());
      if(client){
        if(loaded.client!==p.kind)throw Error('برنامهٔ مبدأ تطابق ندارد.');
        const {preview}=await api('/api/v1/studio',{method:'POST',headers:{'Idempotency-Key':'preview-'+crypto.randomUUID()},body:JSON.stringify({action:'previewBatch',batch:loaded,projectId:p.id,expectedRevision:db.revision})});
        $('.batch-summary',host).textContent=fa(preview.accepted)+' مورد تازه · '+fa(preview.duplicates)+' تکراری · '+fa(preview.unassigned)+' بدون مسئول';
      }
      act('apply').disabled=false;
    });
    act('apply').onclick=guard(async()=>{
      if(client)await commit(p,'captureBatch',{batch:loaded});
      else await commit(p,'newsImport',{rows:loaded,rights:$('[type=checkbox]',host).checked});
      toast('ثبت شد.');open(p);
    });
    if(!client)return;
    if(p.kind==='toop'&&!demo)toopCapture(p,host);
    for(const action of ['pair','revoke'])act(action).onclick=guard(async()=>{
      const inp=$('[type=password]',host),out=$('output',host);
      const token=action==='pair'?'device_'+Array.from(crypto.getRandomValues(new Uint8Array(32)),x=>x.toString(16).padStart(2,'0')).join(''):inp.value;
      if(!/^device_[0-9a-f]{64}$/.test(token))throw Error('کلید نامعتبر است.');
      const deviceHash=await hash(new TextEncoder().encode(token));
      await commit(p,action,{deviceHash,client:p.kind});inp.value='';out.textContent=action==='pair'?token:'مجوز لغو شد';
    });
  }

  function engineering(p,host){
    const record=items(p).findLast(v=>v.type==='engineering'),data=record?.data;
    const fields={product:'نوع محصول',goal:'ایده و هدف',sources:'لینک و مدرک مجاز',scope:'حقوق و محدوده',excluded:'موارد خارج از محدوده',deliverables:'خروجی‌های مورد انتظار'};
    host.innerHTML=`<h3>مهندسی معکوس نرم‌افزار · ${esc(p.title)}</h3>
      <div class="evidence-line" aria-label="مسیر بررسی"></div>
      <small class="stage-notes">${fa(new Set(db.stages.map(x=>x[1])).size)} نقش تخصصی · ثبت دستی شواهد · اجرای خودکار نقش‌ها تأیید نشده است</small>
      <form class="re-form"><section>${Object.entries(fields).map(([k,label])=>`<label>${label}<textarea name="${k}" maxlength="6000">${esc(data?.fields[k]||'')}</textarea></label>`).join('')}
      <label>مسیر تحلیل<select name="provider" class="select"><option value="gemini">Gemini</option><option value="gpt">GPT</option></select></label>
      <label>دامنهٔ تحویل<select name="mode" class="select"><option value="analysis">فقط بررسی</option><option value="build">اجازهٔ ساخت مستقل</option></select></label>
      <label><input type="checkbox" name="authorized" ${data?.authorized?'checked':''}>مجوز استفاده از منابع در این محدوده را دارم</label>
      <button class="btn btn--ghost">ذخیرهٔ پیش‌نویس</button><button type="submit" class="btn btn--solid" value="package">ثبت و آماده‌سازی تحویل</button>
      <small>ثبت شواهد دستی است. هیچ ابزاری با ثبت فرم اجرا نمی‌شود.</small></section>
      <section><b>شواهد ثبت‌شده · ${fa(data?.stages.filter(x=>x.evidence).length||0)} / ۱۴</b>
      ${(db.stages||[]).map(([label,role],i)=>`<details><summary>${fa(i+1)} · ${esc(label)} · ${esc(role)}</summary><textarea maxlength="6000" aria-label="${esc(label)}" name="stage${i}">${esc(data?.stages[i].evidence||'')}</textarea></details>`).join('')}</section></form>
      ${record?.packageHash?button('deliver','دانلود ZIP برای تحویل دستی به Codex'):''}`;
    const f=$('form',host);if(data){f.elements.mode.value=data.mode;f.elements.provider.value=data.provider}
    const line=$('.evidence-line',host);
    line.innerHTML=db.stages.map(([label,role],i)=>`<button type="button" title="${esc(label)} · ${esc(role)}">${fa(i+1)}</button>`).join('');
    f.elements.mode.onchange=()=>all('button',line).forEach((btn,i)=>{
      const field=f.elements['stage'+i],details=field.closest('details');
      btn.disabled=details.hidden=f.elements.mode.value==='analysis'&&[11,12].includes(i);
      field.oninput=()=>{
        btn.classList.toggle('documented',Boolean(field.value.trim())&&!btn.disabled);
        btn.setAttribute('aria-label',btn.title+' · '+(btn.disabled?'خارج از محدوده':field.value.trim()?'دارای مدرک':'بدون مدرک'));
      };
      field.oninput();
      btn.onclick=()=>{details.open=true;field.focus()};
    });
    f.elements.mode.onchange();
    f.onsubmit=guard(async e=>{
      e.preventDefault();const mode=f.elements.mode.value;
      await commit(p,'engineering',{mode,provider:f.elements.provider.value,hash:record?.hash||null,authorized:f.elements.authorized.checked,package:e.submitter?.value==='package',fields:Object.fromEntries(Object.keys(fields).map(k=>[k,f.elements[k].value])),evidence:db.stages.map((_,i)=>mode==='analysis'&&[11,12].includes(i)?'':f.elements['stage'+i].value)});
      engineering(p,host);toast('نسخهٔ بررسی ثبت شد.');
    });
    const dl=$('[data-action=deliver]',host);
    if(dl)dl.onclick=guard(async()=>{
      const bytes=await (await request('/api/v1/studio/package/'+record.id)).arrayBuffer();
      if(await hash(bytes)!==record.packageHash)throw Error('بسته نامعتبر است.');
      download('review-'+record.id+'.zip',bytes,'application/zip');
    });
  }

  async function storePrivateAudio(p,file,versionId){
    const name=encodeURIComponent(file.name);
    const digest=await hash(await file.arrayBuffer());
    await refresh();
    const res=await request('/api/v1/music/audio/assets',{method:'POST',headers:{'content-type':'application/octet-stream',
      'X-Audio-Storage-Consent-Sha256':digest,...(p.kind==='film'?{'X-Audio-Purpose':'film_voice'}:{}),'Idempotency-Key':'store-'+versionId,'X-Project-ID':p.id,'X-Audio-Version-ID':versionId,
      'X-Expected-Revision':String(db.revision),'X-Audio-Local-Consent':'yes','X-Audio-Storage-Consent-At':new Date().toISOString(),
      'X-Audio-Storage-Consent-Project-ID':p.id,'X-Audio-Storage-Consent-Version-ID':versionId,
      'X-Audio-Storage-Consent-Filename':name,'X-Audio-Storage-Consent-Size-Bytes':String(file.size),
      'X-Audio-Filename':name,'X-Audio-Mime-Type':file.type||'application/octet-stream'},body:file});
    const { asset, revision } = await res.json();
    if (!asset || !Number.isSafeInteger(revision)) throw Error('رسید ذخیرهٔ صدا نامعتبر است.');
    db.revision = Math.max(db.revision, revision);
    if (!db.audio.some(row => row.id === asset.id)) db.audio.push(asset);
    return asset;
  }
  function filmEditor(p,host){
    const log=items(p),version=log.findLast(v=>v.type==='timeline'),outputs=log.filter(v=>v.type==='render').reverse();
    let scenes=structuredClone(version?.timeline.scenes||[]);
    const music=db.audio.filter(a=>db.projects.some(x=>x.kind==='music'&&x.id===a.projectId&&x.selectedLocalAudioId===a.id));
    const selected=version?.timeline.soundtrack;
    const handoffId=new URLSearchParams(location.hash.split('?')[1]).get('soundtrack');
    const handoff=music.find(asset=>asset.id===handoffId);
    const voiceAssets=assets(p);
    const voiceOptions=()=>options([['','انتخاب فایل'],...voiceAssets.map(asset=>[asset.id,asset.filename])]);
    const sources=log.filter(x=>x.type==='filmSource');
    const clipList=()=>options([['','رنگ یکدست'],...sources.filter(x=>x.role==='production').map(x=>[x.id,x.hash.slice(0,8)+' · '+x.start+' – '+x.end+' s'])]);
    const jobs=outputs.map(v=>`<article>${v.preview?'پیش‌نمایش':'رندر نهایی'} · ${time(v.at)} · ${v.status==='rendered'?fa(v.output.height)+'p':esc(statusNames[v.status]||v.status)} ${v.output?`<button type="button" class="btn btn--ghost" data-film="${v.id}">پخش / دریافت</button><button type="button" class="btn btn--ghost" data-poster="${v.id}">کاور</button><button type="button" class="btn btn--ghost" data-manifest="${v.id}">گزارش فنی</button>`:''}</article>`).join('');
    host.innerHTML=`<h3>تایم‌لاین · ویدئوی عمودی</h3><p>تدوین محلی · ۳۰ فریم در ثانیه · صدای اصلی کلیپ حذف می‌شود</p>
      <details class="rushes"><summary>ورود و بررسی ویدئو · ${fa(sources.length)} منبع</summary>
      <form class="film-upload">
        <label>ویدئوی محلی تا ۶۴ مگابایت<input type="file" name="movie" required accept="video/mp4,video/webm,video/quicktime"></label>
        <label>نوع استفاده<select name="role" class="select"><option value="reference">فقط بررسی مرجع</option><option value="production">استفاده در تدوین</option></select></label>
        <label>شروع به ثانیه<input class="input" type="number" step=".001" min="0" name="start" required value="0"></label>
        <label>پایان به ثانیه<input class="input" type="number" step=".001" min=".5" name="end" required value="7"></label>
        <label><input type="checkbox" name="rights" required>مجوز ذخیرهٔ کل فایل روی سرور خصوصی و استفادهٔ انتخاب‌شده را دارم.</label>
        <button class="btn btn--solid">ذخیره و استخراج قاب‌ها</button><small role="status"></small>
      </form><div class="rush-list"></div></details>
      <div class="edit-strip" aria-label="خط زمان فیلم"></div>
      <label class="cue-file">ورود زیرنویس SRT یا VTT · زمان آزاد در محدودهٔ فیلم، بدون هم‌پوشانی
      <input type="file" accept=".srt,.vtt"><output role="status"></output></label><section class="free-cues"></section>
      <details class="film-voices" ${version?.timeline.voices?.length?'open':''}>
        <summary>دوبله و صدای گویندگان</summary>
        <form class="voice-upload">
          <label>فایل گوینده<input name="voiceFile" type="file" accept="audio/*" required></label>
          <label><input name="storageRights" type="checkbox" required>مجوز ذخیرهٔ این صدا در پروژه را دارم.</label>
          <button class="btn btn--solid">ثبت فایل گوینده</button><output role="status"></output>
        </form>
        <div class="voice-track-list"></div>${button('voice','افزودن خط صدا')}
      </details>
      <form class="scene-form"><div></div>
      <section class="film-track">${handoffId?'<p role="status">'+(handoff?'صدا از پروندهٔ موسیقی انتخاب شده است. برای ذخیرهٔ تدوین، مجوز استفاده را تأیید کنید.':'نسخهٔ موسیقی دیگر انتخاب فعال مسترینگ نیست.')+'</p>':''}<label>موسیقی انتخاب‌شده در مسترینگ<select class="select" name="soundtrack"><option value="">بدون صدا</option>${options(music.map(a=>[a.id,db.projects.find(x=>x.id===a.projectId).title+' · '+a.filename]))}</select></label>
      <label>شروع صدا به ثانیه<input type="number" step=".1" min="0" name="offset" value="${selected?.offset??0}" class="input"></label>
      <label>بلندی صدا ٪<input type="number" min="1" max="100" step="1" name="volume" value="${Math.round(100*(selected?.volume??.8))}" class="input"></label>
      <label><input name="useRights" type="checkbox" ${selected?.rights?'checked':''}>مجوز استفاده از این نسخهٔ موسیقی در این فیلم را دارم.</label></section>${button('scene','افزودن صحنه')}<button class="btn btn--solid">ثبت نسخهٔ تایم‌لاین</button></form>
      <div class="film-actions">${version?button('srt','SRT')+button('vtt','VTT')+button('json','دریافت طرح')+button('preview','پیش‌نمایش تا ۷ ثانیه')+'<button type="button" class="stellar" data-action="render">ساخت ویدئو · 1080 × 1920</button>'+button('cancelFilm','توقف رندر'):''}</div><output></output>
      <section>${jobs}</section><video controls playsinline hidden></video>`;
    const form=$('.scene-form',host),act=a=>$('[data-action='+a+']',host);
    const upload=$('.film-upload',host);
    const voiceUpload=$('.voice-upload',host),voiceList=$('.voice-track-list',host);
    function voiceRow(original={}){
      if(voiceList.children.length>=12)throw Error('حداکثر ۱۲ خط صدا ممکن است.');
      const row=document.createElement('fieldset');
      row.innerHTML=`<label>گوینده<input class="input" name="speaker" maxlength="60" value="${esc(original.speaker||'')}"></label>
        <label>فایل<select class="select" name="asset">${voiceOptions()}</select></label>
        <label>شروع در فیلم<input type="number" step=".001" min="0" name="start" value="${original.start??0}" class="input"></label>
        <label>پایان در فیلم<input type="number" step=".001" min=".02" name="end" value="${original.end??1}" class="input"></label>
        <label>شروع از فایل<input type="number" step=".001" min="0" name="offset" value="${original.offset??0}" class="input"></label>
        <label>بلندی ٪<input type="number" min="1" max="100" name="volume" value="${Math.round((original.volume??.8)*100)}" class="input"></label>
        <label><input type="checkbox" name="rights" ${original.rights?'checked':''}>مجوز استفاده در این فیلم</label>${button('remove-voice','حذف خط')}`;
      row.elements.asset.value=original.assetId||'';
      row.oninput=e=>{
        if(e.target===row.elements.asset)row.elements.rights.checked=false;
        dirty();
      };
      $('[data-action=remove-voice]',row).onclick=()=>{row.remove();dirty()};
      voiceList.append(row);
    }
    for(const voice of version?.timeline.voices||[])voiceRow(voice);
    act('voice').onclick=guard(async()=>{voiceRow();dirty()});
    const voiceKeys=new WeakMap();
    voiceUpload.elements.voiceFile.onchange=()=>{voiceUpload.elements.storageRights.checked=false};
    voiceUpload.onsubmit=guard(async e=>{
      e.preventDefault();
      const f=voiceUpload.elements,file=f.voiceFile.files[0],notice=$('output',voiceUpload);
      if(!file?.size||!f.storageRights.checked)throw Error('فایل و مجوز ذخیره را بررسی کنید.');
      const versionId=voiceKeys.get(file)||'voice_'+crypto.randomUUID();
      voiceKeys.set(file,versionId);
      f.voiceFile.disabled=f.storageRights.disabled=true;
      try{
        const asset=await storePrivateAudio(p,file,versionId);
        if(!voiceAssets.some(row=>row.id===asset.id))voiceAssets.unshift(asset);
        for(const select of all('select[name=asset]',voiceList)){
          const id=select.value;select.innerHTML=voiceOptions();select.value=id;
        }
        notice.textContent='فایل مجاز ثبت شد. آن را در خط صدا انتخاب کنید.';
        voiceUpload.reset();
      }finally{f.voiceFile.disabled=f.storageRights.disabled=false}
    });

    function showSources(){
      $('.rush-list',host).innerHTML=sources.map(x=>`<article>
        <b>${x.role==='production'?'تدوین':'مرجع'} · ${x.hash.slice(0,8)}</b>
        <p dir="ltr">${x.width}×${x.height} · ${x.fps.toFixed(2)} fps · ${x.rotation}° · ${x.duration.toFixed(2)} s · ${x.audio?'Audio':'Silent'}</p>
        <div>${x.frames.map(frame=>`<figure><img alt="قاب در ${frame.second.toFixed(2)} ثانیه" src="data:image/jpeg;base64,${frame.image}"><figcaption dir="ltr">${frame.second.toFixed(2)} s</figcaption></figure>`).join('')}</div>
        </article>`).join('');
    }
    showSources();
    upload.onchange=e=>{if(e.target!==upload.elements.rights)upload.elements.rights.checked=false};
    upload.onsubmit=guard(async e=>{
      e.preventDefault();
      const f=upload.elements,file=f.movie.files[0],status=$('small',upload);
      if(!file?.size||file.size>64*1024*1024||!f.rights.checked)throw Error('فایل و مجوز را بررسی کنید.');
      const role=f.role.value,start=f.start.value,end=f.end.value;
      const digest=await hash(await file.arrayBuffer());
      if(f.movie.files[0]!==file||!f.rights.checked||role!==f.role.value||start!==f.start.value||end!==f.end.value)
        throw Error('انتخاب تغییر کرد. مجوز و محدوده را دوباره بررسی کنید.');
      status.textContent='در حال بررسی ویدئو…';
      try{
        const result=await api('/api/v1/studio',{method:'POST',headers:{'content-type':'application/octet-stream',
          'Idempotency-Key':'video-'+crypto.randomUUID(),'X-Project-ID':p.id,'X-Expected-Revision':String(db.revision),
          'X-Film-SHA256':digest,'X-Film-In':f.start.value,'X-Film-Out':f.end.value,'X-Film-Role':f.role.value,
          'X-Film-Rights':'confirmed'},body:file});
        merge(result);sources.push(result.entries.find(x=>x.id===result.ids[0]));
        showSources();
        for(const node of all('[name=clip]',form)){
          const value=node.value;node.innerHTML=clipList();node.value=value;
        }
        upload.reset();status.textContent='قاب‌های بازهٔ انتخابی آماده‌اند.';
      }catch(err){
        if(err.status===409)await refresh();
        status.textContent='ثبت نشد. بازه، قالب، تکراری بودن و مجوز فایل را بررسی کنید.';
        throw err;
      }
    });
    form.elements.soundtrack.onchange=()=>{form.elements.useRights.checked=false};
    if(selected){
      const select=form.elements.soundtrack;
      if(!music.some(a=>a.id===selected.assetId))select.add(new Option('نسخهٔ قبلی تغییر کرده، دوباره انتخاب کنید',selected.assetId));
      select.value=selected.assetId;
    }
    if(handoff)form.elements.soundtrack.value=handoff.id;
    function scene(s){
      const row=document.createElement('fieldset');
      row.dataset.id=s.id;
      row.innerHTML=`<label>عنوان<input name="title" class="input" value="${esc(s.title)}" maxlength="52" required></label>
       <label>زیرنویس<input name="caption" dir="auto" class="input" value="${esc(s.caption)}" maxlength="160"></label>
       <label>ثانیه<input name="seconds" class="input" type="number" step=".1" value="${s.seconds}" min=".5" max="90" required></label>
       <label>کلیپ مجاز<select name="clip" class="select">${clipList()}</select></label>
       <label>فاصله از شروع بازه (ثانیه)<input type="number" step=".001" min="0" name="offset" value="${s.clip?.offset??0}" class="input"></label>
       <label>پس‌زمینه<input type="color"  name="color" value="${esc(s.color)}"></label><label><input type="checkbox" name="locked" ${s.locked?'checked':''}>قفل دائمی این صحنه</label>${button('delete','حذف')}`;
      row.elements.clip.value=s.clip?.sourceId||'';
      row.disabled=s.locked;$('[data-action=delete]',row).onclick=()=>{row.remove();dirty()};
      $('div',form).append(row);
    }
    const strip=$('.edit-strip',host);
    function cuts(){
      let ms=0;
      return all('fieldset',form).map(row=>{
        const start=ms;
        ms+=Math.round(row.elements.seconds.valueAsNumber*1000);
        return {row,start,end:ms};
      });
    }
    function drawCuts(){
      strip.replaceChildren();
      cuts().forEach(({row,start,end},i)=>{
        const btn=document.createElement('button');
        btn.type='button';
        btn.style.flexGrow=String(Math.max(1,end-start));
        btn.style.setProperty('--ink-edge',row.elements.color.value);
        btn.innerHTML=`${fa(i+1)} · ${esc(row.elements.title.value||'صحنه')}<small dir="ltr">${Number.isFinite(end)?(start/1000).toFixed(1)+' – '+(end/1000).toFixed(1)+' s':'—'}</small>`;
        btn.onclick=()=>{
          row.scrollIntoView({block:'center'});
          row.elements.caption.focus({preventScroll:true});
        };
        strip.append(btn);
      });
    }
    const picker=$('.cue-file input',host),notice=$('.cue-file output',host);
    const cueBox=$('.free-cues',host);
    function writeTrack(track){
      cueBox.innerHTML=track?.length?'<p>زیرنویس مستقل جایگزین متن صحنه‌ها در خروجی خواهد شد.</p>'+track.map(c=>`<div>
        <input class="input" type="number" aria-label="شروع به ثانیه" step=".001" value="${c.start}">
        <input class="input" type="number" aria-label="پایان به ثانیه" step=".001" value="${c.end}">
        <input class="input" aria-label="متن مستقل" maxlength="160" dir="auto" value="${esc(c.caption)}"></div>`).join('')+button('clearTrack','استفاده از متن صحنه‌ها'):'';
      if(act('clearTrack'))act('clearTrack').onclick=()=>{writeTrack([]);dirty()};
    }
    writeTrack(version?.timeline.cues);
    cueBox.oninput=dirty;
    picker.onchange=async()=>{
      const file=picker.files[0];if(!file)return;
      picker.disabled=true;
      try{
        if(file.size>128*1024)throw Error('حداکثر حجم ۱۲۸ کیلوبایت است.');
        const blocks=(await file.text()).replace(/\r\n?/g,'\n').trim().split(/\n[ \t]*\n+/);
        if(/^WEBVTT(?:\s|$)/.test(blocks[0]))blocks.shift();
        if(!blocks.length)throw Error('متنی یافت نشد.');
        const stamp=x=>{
          const m=/^(?:(\d{2}):)?([0-5]\d):([0-5]\d)[.,](\d{3})$/.exec(x);
          if(!m)throw Error('زمان نامعتبر است.');
          return (+(m[1]||0)*3600 + +m[2]*60 + +m[3])*1000 + +m[4];
        };
        const updates=new Map(),timeline=cuts(),track=[];
        for(const block of blocks){
          const lines=block.trim().split('\n');
          if(!lines[0].includes('-->'))lines.shift();
          const times=lines.shift()?.trim().split(/\s+-->\s+/);
          if(times?.length!==2)throw Error('ساختار زیرنویس معتبر نیست.');
          const from=stamp(times[0]),to=stamp(times[1]);
          const cut=timeline.find(x=>x.start===from&&x.end===to);
          const text=lines.join(' ').trim().replaceAll('&lt;','<').replaceAll('&gt;','>').replaceAll('&amp;','&');
          if(track.length>=100||from<(track.at(-1)?.end||0)*1000-.0001||to<=from||to>(timeline.at(-1)?.end||0)||!text||text.length>160||/[\0\ufffd]/.test(text))throw Error('زمان، تکرار یا طول متن را بررسی کنید.');
          track.push({start:from/1000,end:to/1000,caption:text});
          if(!cut)continue;
          if(cut.row.disabled&&text!==cut.row.elements.caption.value)throw Error('صحنه قفل است.');
          updates.set(cut,text);
        }
        const separate=track.length!==updates.size||track.length!==timeline.length;
        writeTrack(separate?track:[]);
        if(!separate)for(const [cut,text] of updates)cut.row.elements.caption.value=text;
        dirty();notice.textContent=fa(track.length)+' متن وارد شد. برای ذخیره تایم‌لاین را ثبت کنید.';
      }catch(err){notice.textContent='تغییری اعمال نشد. '+err.message}
      finally{picker.value='';picker.disabled=false}
    };
    function dirty(){drawCuts();for(const k of ['preview','render'])if(act(k))act(k).disabled=true}
    form.oninput=dirty;act('scene').onclick=()=>{scene({id:'s_'+crypto.randomUUID(),seconds:7,title:'',caption:'',color:'#073344'});dirty()};
    scenes.forEach(scene);if(!scenes.length)act('scene').click();else drawCuts();
    form.onsubmit=guard(async e=>{
      e.preventDefault();
      const scenes=all('fieldset',form).map(r=>({id:r.dataset.id,sourceId:r.elements.clip.value,offset:+r.elements.offset.value,seconds:+r.elements.seconds.value,title:r.elements.title.value,caption:r.elements.caption.value,locked:r.elements.locked.checked,color:r.elements.color.value}));
      const f=form.elements,asset=music.find(a=>a.id===f.soundtrack.value);
      if(f.soundtrack.value&&(!asset||!f.useRights.checked))throw Error('انتخاب نسخه و تأیید مجوز صدا لازم است.');
      const soundtrack=asset?{assetId:asset.id,projectId:asset.projectId,hash:asset.sourceSha256,offset:+f.offset.value,volume:+f.volume.value/100,rights:true}:null;
      if(asset&&soundtrack.offset+scenes.reduce((n,s)=>n+s.seconds,0)>asset.durationSec)throw Error('صدای انتخاب‌شده برای طول فیلم کافی نیست.');
      const cues=all('div',cueBox).map(row=>({start:row.children[0].valueAsNumber,end:row.children[1].valueAsNumber,caption:row.children[2].value}));
      const voices=all('fieldset',voiceList).map(row=>{
        const f=row.elements,asset=voiceAssets.find(candidate=>candidate.id===f.asset.value);
        if(!asset||!f.rights.checked||!f.speaker.value.trim())throw Error('برای هر خط صدا، گوینده، فایل و مجوز را وارد کنید.');
        return {assetId:asset.id,hash:asset.sourceSha256,speaker:f.speaker.value,start:f.start.valueAsNumber,end:f.end.valueAsNumber,
          offset:f.offset.valueAsNumber,volume:f.volume.valueAsNumber/100,rights:true};
      });
      await commit(p,'timeline',{hash:version?.hash??null,scenes,soundtrack,voices,cues:cues.length?cues:null});filmEditor(p,host);
    });
    if(!version)return;
    for(const k of ['srt','vtt','json'])act(k).onclick=()=>download('timeline.'+k,k==='json'?JSON.stringify(version.timeline,null,2):version[k],'text/plain;charset=utf-8');
    for(const k of ['preview','render','cancelFilm'])act(k).onclick=guard(async()=>{
      if(k==='cancelFilm')await refresh();
      $('output',host).textContent='در حال پردازش محلی…';
      try{
        await commit(p,k==='cancelFilm'?k:'render',{hash:version.hash,preview:k==='preview',confirmed:true});
        filmEditor(p,host);
      }finally{$('output',host).textContent=''}
    });
    all('[data-manifest]',host).forEach(b=>b.onclick=()=>{
      const job=outputs.find(x=>x.id===b.dataset.manifest);
      download('qc-'+job.id+'.json',JSON.stringify({job,timeline:log.find(x=>x.id===job.entryId)?.timeline},null,2),'application/json');
    });
    all('[data-poster]',host).forEach(b=>b.onclick=guard(async()=>{
      const job=outputs.find(x=>x.id===b.dataset.poster);
      const bytes=await (await request('/api/v1/studio/film/'+job.id+'/cover.png')).arrayBuffer();
      if(await hash(bytes)!==job.output.files['cover.png'])throw Error('کاور معتبر نیست');
      download('poster-'+job.id+'.png',bytes,'image/png');
    }));
    all('[data-film]',host).forEach(b=>b.onclick=guard(async()=>{
      const v=$('video',host);
      if(v.src.startsWith('blob:'))URL.revokeObjectURL(v.src);
      const path='/api/v1/studio/film/'+b.dataset.film+'/';
      const response=await request(path+'movie.mp4');
      const bytes=await response.arrayBuffer();
      if(await hash(bytes)!==outputs.find(x=>x.id===b.dataset.film).output.files['movie.mp4'])throw Error('نسخهٔ ویدئو نامعتبر است.');
      v.src=URL.createObjectURL(new Blob([bytes],{type:'video/mp4'}));v.hidden=false;
      let link=$('a[download]',host);
      if(!link){link=document.createElement('a');link.textContent='دریافت ویدئو';link.className='btn btn--ghost';v.after(link)}
      link.href=v.src;link.download=p.id+'-'+b.dataset.film+'.mp4';
      await v.play();
      v.scrollIntoView({block:'center'});
    }));
  }

  function lanes(p,root){
    const history=items(p),original=history.find(v=>v.type==='original');
    const chosen=new URLSearchParams(location.hash.split('?')[1]).get('lane')||'gemini';
    const lyrics=original?.text??p.musicIntake?.lyricsV0??p.lyrics??'';
    const workflow=original?.workflow||p.musicIntake?.workflow||p.workflow||'full_songcraft';
    const providers=['gpt','gemini'];
    root.innerHTML=`<summary>تولید با Gemini و GPT</summary>
      <form class="song-start"><label>ترانهٔ اصلی<textarea required name="lyrics" ${original?'readonly':''} dir="auto">${esc(lyrics)}</textarea></label>
      <select aria-label="گردش کار" name="workflow" class="select" ${original?'disabled':''}>${options([['full_songcraft','ترانه‌پردازی و تولید'],['production_only','فقط تولید']])}</select>
      <select class="select" name="selection" aria-label="انتخاب مسیر تولید">${options([['gemini','Gemini'],['gpt','GPT'],['both','هر دو']])}</select>
      <button class="btn btn--solid">آماده‌سازی مسیرهای انتخاب‌شده</button></form>
      <small>هزینهٔ سرویس نامشخص است. ارسال خودکار غیرفعال است. برای بررسی هر مسیر، گزارش را دستی وارد کنید.</small>
      <div class="lane-tabs">${providers.map(k=>`<button type="button" class="btn btn--ghost" data-tab="${k}">${k==='gpt'?'GPT':'Gemini'}</button>`).join('')}</div>
      <div class="lane-grid">${providers.map(k=>`<section data-lane="${k}"></section>`).join('')}</div>`;
    const start=$('.song-start',root);
    start.elements.workflow.value=workflow;
    if(providers.includes(chosen))start.elements.selection.value=chosen;
    const selectTab=k=>{
      all('[data-tab]',root).forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.tab===k)));
      all('[data-lane]',root).forEach(b=>b.classList.toggle('inactive',b.dataset.lane!==k));
    };
    all('[data-tab]',root).forEach(b=>b.onclick=()=>selectTab(b.dataset.tab));selectTab(chosen);
    start.onsubmit=guard(async e=>{
      e.preventDefault();
      const choice=start.elements.selection.value;
      await commit(p,'songStart',{lyrics:start.elements.lyrics.value,workflow:start.elements.workflow.value,providers:choice==='both'?providers:[choice]});
      start.elements.lyrics.readOnly=true;start.elements.workflow.disabled=true;
      for(const k of providers)if(!$('[data-lane='+k+'] form',root))paint(k);
      selectTab(choice==='both'?'gemini':choice);
    });
    function paint(provider){
      const host=$('[data-lane='+provider+']',root);
      const log=items(p),versions=log.filter(v=>v.type==='lane'&&v.provider===provider).reverse();
      const v=versions[0],source=log.find(x=>x.type==='original');
      host.innerHTML=`<h3>${provider==='gpt'?'GPT':'Gemini'}</h3>`;
      if(!v){host.innerHTML+='<small>این مسیر هنوز شروع نشده است.</small>';return}
      const approved=log.some(x=>x.type==='songApproval'&&x.hash===v.hash);
      const full=source.workflow==='full_songcraft';
      const artistic=log.find(x=>x.type==='lyricApproval'&&x.entryId===v.id);
      const direction=log.find(x=>x.type==='directionApproval'&&x.entryId===v.id);
      const proposals=[
        'بالاد آکوستیک · ۷۲ BPM · ۶/۸ · ر مینور — پیانو و ویولنسل، آغاز خلوت، اوج تدریجی در ترجیع، وکال نزدیک و آرام',
        'پاپ الکترونیک · ۱۱۲ BPM · ۴/۴ · لا مینور — سینت و باس ضربی، بند کوتاه و پیش‌کورس، وکال ریتمیک و چندلایه',
        'والس ایرانی · ۹۰ BPM · ۳/۴ · سل مینور — سه‌تار و تنبک، جواب‌سازی میان بندها و پایان آزاد با تحریر نرم'
      ];
      const gateUI=full&&!approved?`<section class="song-gates">
        <h4>۱ · تأیید هنری متن</h4>
        ${artistic?'<small>متن این نسخه تأیید شد.</small>':`<label><input class="lyric-check" type="checkbox">کل متن و تفاوت‌ها را خواندم و تأیید می‌کنم</label>${button('songLyrics','ثبت تأیید متن')}`}
        ${!artistic?'':direction?`<h4>۲ · مسیر منتخب</h4><p>${esc(direction.text)}</p>`:`<h4>۲ · انتخاب جهت موسیقی</h4><small>پیشنهادهای قابل ویرایش محلی‌اند. تمپو، میزان و گام تخمینی‌اند.</small>
          ${proposals.map((text,i)=>`<label>طرح ${fa(i+1)}<textarea class="proposal" maxlength="1200" rows="3">${text}</textarea></label>`).join('')}
          <select class="select proposal-choice" aria-label="انتخاب طرح"><option value="">انتخاب طرح</option>${options(proposals.map((x,i)=>[String(i),'طرح '+fa(i+1)]))}</select>
          ${button('songDirection','ثبت انتخاب')}`}
        <h4>۳ · بستهٔ تولید</h4><small>ذخیرهٔ نسخهٔ جدید به تأیید تازه نیاز دارد.</small>
      </section>`:'';
      const input=p.musicIntake||{};
      const labels={lyrics:'متن پیشنهادی',diction:'تحلیل وزن و تلفظ',direction:'ملاحظات جهت موسیقی',arrangement:'ساختار، سازبندی و اجرا',style:'سبک انگلیسی، زیر ۱۰۰۰ نویسه',exclude:'موارد حذفی',voice:'صدای مجاز',notes:'گزارش، اصلاح و توضیحات'};
      const defaults={style:input.stylePrompt,exclude:input.negativePrompt,arrangement:input.objective,voice:input.voice?.personaId};
      host.insertAdjacentHTML('beforeend',`<small>نسخهٔ ${fa(v.version)} · ${approved?'تأیید داخلی':'پیش‌نویس'}</small>
        <form>${Object.entries(labels).map(([k,l])=>`<label>${l}<textarea dir="auto" name="${k}" rows="${k==='lyrics'?5:2}">${esc(v.version===1?(v.data[k]||defaults[k]||''):(v.data[k]??''))}</textarea></label>`).join('')}
        <label>مرجع صوتی<select class="select" name="reference">${options([['','بدون مرجع'],...assets(p).map(a=>[a.id,a.filename])])}</select></label>
        <label>مدل انتخابی<select class="select" name="model">${options(['v6.1 Standard','v6.1 Wild','v6 Standard'].map(x=>[x,x]))}</select></label>
        <label>Max Mode<select class="select" name="max"><option>ON</option><option>OFF</option></select></label>
        <details><summary>تفاوت با متن اصلی</summary><pre class="lyric-diff"></pre></details>
        <button class="btn btn--solid">ذخیرهٔ نسخه</button>
        ${gateUI}
        <label><input type="checkbox" class="rights">متن، تنظیم و مجوز منابع این نسخه را تأیید می‌کنم</label>
        ${button('songApprove','تأیید همین نسخه')}
        <button type="button" class="stellar" data-action="songExport">دریافت بستهٔ ساخت در Suno</button>
        <label>اتصال خروجی دستی<select class="select" aria-label="فایل تولیدشده">${options([['','انتخاب نسخه'],...assets(p).map(a=>[a.id,a.filename])])}</select></label>
        ${button('songLink','ثبت فایل برای بررسی')}
        <details><summary>تاریخچه و تحویل</summary>${versions.map(x=>`<details><summary>${fa(x.version)}</summary><pre>${esc(JSON.stringify(x.data,null,2))}</pre></details>`).join('')}</details></form>`);
      const f=$('form',host);
      for(const key of ['max','model','reference'])f.elements[key].value=v.data[key]||'';
      const act=k=>$('[data-action='+k+']',host);
      function diff(){
        const before=source.text.split('\n'),after=f.elements.lyrics.value.split('\n');
        $('.lyric-diff',host).textContent=Array.from({length:Math.max(before.length,after.length)},(_,i)=>before[i]===after[i]?'':(i+1)+' · '+(before[i]||'')+' ← '+(after[i]||'')).filter(Boolean).join('\n')||'بدون تغییر';
      }
      diff();act('songApprove').disabled=approved||v.version===1||(full&&!direction);
      if(act('songLyrics')){
        act('songLyrics').disabled=v.version===1;
        act('songLyrics').onclick=guard(async()=>{
          if(!$('.lyric-check',host).checked)throw Error('متن کامل این نسخه را تأیید کنید.');
          await commit(p,'songLyrics',{provider,hash:v.hash,confirmed:true,lyricsHash:await hash(new TextEncoder().encode(v.data.lyrics))});
          paint(provider);
        });
      }
      if(act('songDirection'))act('songDirection').onclick=guard(async()=>{
        const choice=$('.proposal-choice',host).value;
        if(!choice)throw Error('یک طرح انتخاب کنید.');
        const choices=all('.proposal',host).map(n=>n.value);
        await commit(p,'songDirection',{provider,hash:v.hash,choices,choice:+choice});
        paint(provider);
      });
      act('songExport').disabled=act('songLink').disabled=!approved;
      f.oninput=e=>{
        if(!e.target.name)return;diff();
        for(const k of ['songLyrics','songDirection','songApprove','songExport','songLink'])if(act(k))act(k).disabled=true;
      };
      f.onsubmit=guard(async e=>{
        e.preventDefault();const data=Object.fromEntries(new FormData(f));
        if([...data.style].length>=1000)throw Error('متن سبک باید کمتر از ۱۰۰۰ نویسه باشد.');
        await commit(p,'songEdit',{provider,hash:v.hash,data});paint(provider);
      });
      act('songApprove').onclick=guard(async()=>{
        if(!$('.rights',f).checked)throw Error('مجوز و متن نسخه را بررسی کنید.');
        await commit(p,'songApprove',{provider,hash:v.hash,lyricsHash:await hash(new TextEncoder().encode(v.data.lyrics)),rights:true});paint(provider);
      });
      act('songExport').onclick=guard(async()=>{
        const result=await commit(p,'songExport',{provider,hash:v.hash});
        const entry=result.entries.find(x=>x.id===result.ids[0]);
        download(entry.filename,entry.text,'text/markdown;charset=utf-8');
      });
      act('songLink').onclick=guard(async()=>{
        const a=assets(p).find(x=>x.id===$('select:not([name])',f).value);if(!a)throw Error('ابتدا فایل را انتخاب کنید.');
        await commit(p,'songLink',{provider,hash:v.hash,assetId:a.id,sourceSha256:a.sourceSha256});toast('فایل برای بررسی ثبت شد.');
      });
    }
    providers.forEach(paint);
  }

  const criteria=['وضوح و تعادل وکال','تفکیک سازها و باس','دامنهٔ دینامیک و ضربه‌ها','پهنای استریو و سازگاری مونو','بلندی، اعوجاج و انسجام نهایی'];
  function mastering(p){
    return `<div class="mastering">
      <label>نسخهٔ ذخیره‌شده<select id="masterSource" class="select"><option value="">انتخاب نسخه برای مقایسه</option>${options(assets(p).map(v=>[v.id,v.filename]))}</select></label>
      <div>${button('measure','تحلیل سیگنال')+button('chooseAudio','انتخاب نسخهٔ محلی برای پخش اصلی')}</div>
      <section id="metrics"></section>
      <div class="ab-line" dir="ltr"><b>قبل</b><button type="button" class="ab" role="switch" aria-label="شنیدن مستر" aria-checked="false" disabled><i></i></button><b>مستر</b></div>
      <div class="stereo" dir="ltr">
        <div><b>OUT</b><small id="livePeak">— dBFS</small><span>PEAK / RMS · dBFS</span></div>
        <meter id="level" aria-label="اوج سیگنال خروجی" min="-60" max="0" low="-36" high="-3" optimum="-12" value="-60" hidden></meter>
        ${['L','R'].map(side=>`<div class="channel"><b>${side}</b><span><i></i></span><output>— / —</output></div>`).join('')}
        <div class="dbticks"><span>−60</span><span>−48</span><span>−36</span><span>−24</span><span>−12</span><span>0</span></div>
      </div>
      <div class="eq">${[['gain','ورودی',-12,12,0],['bass','باس',-6,6,0],['high','شفافیت',-6,6,1],['threshold','آستانه',-36,0,-12],['out','خروجی',-12,6,0]].map(([k,label,min,max,v])=>`<label>${label}<input type="range" min="${min}" max="${max}" step=".5" value="${v}" name="${k}" dir="ltr"><span dir="ltr">${v} dB</span></label>`).join('')}</div>
      <small>برای شنیدن بدون وقفه روی کلید بزنید. پردازش محلی است. پیش از ثبت مستر، خروجی WAV را بسازید.</small>
      ${button('master','ساخت مستر WAV')+button('saveAudio','ثبت نسخهٔ خام در فضای خصوصی','solid')}
      <form class="review">
        <h3>ارزیابی مسترینگ</h3>
        <label>نسخهٔ ارزیابی<select class="select" name="assetId" required><option value="">نسخهٔ ذخیره‌شده را انتخاب کنید</option>${options(assets(p).map(v=>[v.id,v.filename]))}</select></label>
        <label>مسیر بررسی<select name="provider" class="select"><option value="gemini">Gemini</option><option value="gpt">GPT</option></select></label>
        <table><thead><tr><th>معیار</th><th>از ۱۰</th><th>زمان و شاهد شنیداری</th></tr></thead><tbody>${criteria.map((c,i)=>`<tr><th scope="row">${c}</th><td><input aria-label="نمرهٔ ${c}" name="score${i}" type="number" step=".1" min="0" max="10" required></td><td><input aria-label="شاهد ${c}" name="evidence${i}" required maxlength="500"></td></tr>`).join('')}</tbody></table>
        <textarea name="verdict" aria-label="نظر نهایی" maxlength="4000" placeholder="نظر نهایی و اصلاحات لازم" required></textarea>
        <button class="btn btn--solid">ثبت ارزیابی دستی</button>${button('reviewTasks','ثبت ۵ تسک برای بررسی')}
        <small>صف داخلی است. نمره‌های دستی نتیجهٔ شنیدن مدل نیستند.</small>
      </form>
    </div>`;
  }
  function recording(p,repaint){
    const box=$('.recording'),monitor=$('#monitor'),info=$('output',box),canvas=$('canvas',box);
    let source,buffer,original,rec,stream,url,live,graph,frame,discard,timer,seq=0;
    const act=name=>$('[data-action="'+name+'"]',box);
    const toggle=$('.ab',box),review=$('.review',box),selector=$('#masterSource');
    for(const action of ['measure','chooseAudio'])act(action).onclick=guard(async()=>{
      const v=assets(p).find(x=>x.id===selector.value);if(!v)throw Error('نسخهٔ ذخیره‌شده را انتخاب کنید.');
      const r=await commit(p,action,{assetId:v.id,hash:v.sourceSha256,confirmed:true});
      if(action==='chooseAudio'){repaint();return}
      const m=r.entries.find(x=>x.id===r.ids[0]).measurement;
      $('#metrics',box).innerHTML=`<h4>اندازه‌گیری محلی · ${m.channels} کانال · ${m.sampleRate} Hz</h4>
        ${m.acoustics?`<div class="cue-values" dir="ltr"><span>${m.acoustics.integratedLUFS??'—'} LUFS</span><span>${m.acoustics.truePeakDbTP??'—'} dBTP</span></div>
        <small>تخمین محلی · ${m.acoustics.estimates.bpm??'—'} BPM · ${esc(m.acoustics.estimates.key||'گام نامشخص')}</small>`:''}
        <small>سکوت زیر منفی ۶۰ دسی‌بل، حداقل ۳۰۰ میلی‌ثانیه</small>
        ${m.silence.map(([t,end])=>`<button type="button" class="btn btn--ghost" data-sec="${t}">${clock(t)} – ${clock(end)}</button>`).join('')}
        ${m.segments.map(seg=>`<p dir="ltr">${clock(seg.start)} · RMS ${seg.rmsDbfs??'−∞'} dBFS · Peak ${seg.peakDbfs??'−∞'} dBFS · ${seg.clippedSamples} clipped samples</p>`).join('')}`;
      all('[data-sec]',box).forEach(b=>b.onclick=()=>{monitor.currentTime=+b.dataset.sec;monitor.play()});
    });
    const settings=()=>Object.fromEntries(all('.eq input',box).map(n=>[n.name,+n.value]));
    const stop=()=>{clearInterval(timer);stream?.getTracks().forEach(t=>t.stop())};
    const watcher=new MutationObserver(()=>{
      if(!box.isConnected){watcher.disconnect();stop();cancelAnimationFrame(frame);live?.close();if(url)URL.revokeObjectURL(url)}
    });
    watcher.observe($('#modalRoot'),{childList:true});
    function processing(ctx,input){
      const gain=ctx.createGain(),low=ctx.createBiquadFilter(),high=ctx.createBiquadFilter(),comp=ctx.createDynamicsCompressor(),out=ctx.createGain(),hp=ctx.createBiquadFilter();
      hp.type='highpass';hp.frequency.value=35;low.type='lowshelf';low.frequency.value=135;high.type='highshelf';high.frequency.value=6200;
      comp.knee.value=6;comp.ratio.value=3;comp.attack.value=.012;comp.release.value=.18;
      input.connect(hp).connect(gain).connect(low).connect(high).connect(comp).connect(out);
      function update(initial=false){
        const s=settings();
        for(const [param,value] of [[gain.gain,10**(s.gain/20)],[low.gain,s.bass],[high.gain,s.high],[comp.threshold,s.threshold],[out.gain,10**(s.out/20)]]){
          if(initial)param.value=value;else param.setTargetAtTime(value,ctx.currentTime,.009);
        }
      }
      update(true);return {out,update};
    }
    function connect(){
      if(live)return;
      live=new AudioContext();
      const input=live.createMediaElementSource(monitor),delay=live.createDelay(.1),dry=live.createGain(),wet=live.createGain(),bus=live.createGain();
      delay.delayTime.value=.006; // Web Audio compressor look-ahead
      graph={...processing(live,input),wet,dry};
      bus.channelCount=2;bus.channelCountMode='explicit';
      wet.gain.value=0;input.connect(delay).connect(dry).connect(bus);
      graph.out.connect(wet).connect(bus);bus.connect(live.destination);
      const splitter=bus.connect(live.createChannelSplitter(2));
      const meters=all('.stereo .channel',box).map((row,idx)=>{
        const analyser=live.createAnalyser();
        splitter.connect(analyser,idx);
        const samples=new Float32Array(analyser.fftSize);
        const bar=$('i',row),readout=$('output',row);
        const decibel=x=>20*Math.log10(Math.max(.0000001,x));
        const display=x=>x<-99?'−∞':x.toFixed(1);
        return ()=>{
          analyser.getFloatTimeDomainData(samples);
          let peak=0,sum=0;
          for(const x of samples){peak=Math.max(peak,Math.abs(x));sum+=x*x}
          const db=decibel(peak),rms=decibel(Math.sqrt(sum/samples.length));
          bar.style.setProperty('--quiet',Math.min(100,Math.max(0,-db*100/60))+'%');
          readout.textContent=display(db)+' / '+display(rms);
          row.classList.toggle('over',db>=0);
          return db;
        };
      });
      const peakValue=$('#level',box),peakText=$('#livePeak',box);
      function tick(){
        const value=Math.max(...meters.map(read=>read()));
        peakValue.value=value;peakText.textContent=(value<-99?'−∞':value.toFixed(1))+' dBFS';
        if(!monitor.paused)frame=requestAnimationFrame(tick);
      }
      monitor.onplaying=()=>{cancelAnimationFrame(frame);tick()};
    }
    function bypass(master){
      toggle.setAttribute('aria-checked',String(master));
      if(!graph)return;
      for(const [node,value] of [[graph.dry,master?0:1],[graph.wet,master?1:0]]){
        node.gain.setTargetAtTime(value,live.currentTime,.008);
      }
    }
    toggle.onclick=guard(async()=>{
      connect();await live.resume();
      bypass(toggle.getAttribute('aria-checked')!=='true');
      if(monitor.paused)await monitor.play();
    });
    monitor.onplay=()=>{connect();all('audio').forEach(n=>{if(n!==monitor)n.pause()});live?.resume()};
    function resetOutput(){
      source=original;act('saveAudio').textContent='ثبت نسخهٔ خام در فضای خصوصی';
    }
    all('.eq input',box).forEach(n=>n.oninput=()=>{
      n.nextElementSibling.textContent=n.value+' dB';graph?.update();resetOutput();
    });
    const target=()=>assets(p).find(a=>a.id===review.elements.assetId.value);
    const binding=()=>({assetId:target()?.id,hash:target()?.sourceSha256,provider:review.elements.provider.value});
    act('reviewTasks').onclick=guard(async()=>{
      if(!target())throw Error('نسخهٔ ارزیابی را انتخاب کنید.');
      await commit(p,'reviewTasks',binding());toast('پنج تسک ثبت شد. رونوشت در صف سارا قرار گرفت.');await sync();
    });
    review.onsubmit=guard(async e=>{
      e.preventDefault();
      const data=criteria.map((_,i)=>({score:+review.elements['score'+i].value,evidence:review.elements['evidence'+i].value}));
      await commit(p,'review',{...binding(),data,text:review.elements.verdict.value});
      toast('ارزیابی نسخه در پروژه ثبت شد.');repaint();
    });
    function preview(file){
      resetOutput();$('#metrics',box).replaceChildren();review.reset();if(url)URL.revokeObjectURL(url);url=URL.createObjectURL(file);monitor.src=url;
      toggle.disabled=false;bypass(false);
    }

    function draw(data){
      const ctx=canvas.getContext('2d'),samples=data.getChannelData(0);
      let peak=0,sum=0;
      ctx.clearRect(0,0,600,90);ctx.fillStyle='#ff883a';
      for(let x=0;x<600;x++){
        let height=0;
        for(let i=Math.floor(x*samples.length/600);i<Math.floor((x+1)*samples.length/600);i++){
          height=Math.max(height,Math.abs(samples[i]));sum+=samples[i]**2;
        }
        peak=Math.max(peak,height);ctx.fillRect(x,45-height*42,1,Math.max(1,height*84));
      }
      const db=v=>v?20*Math.log10(v): -Infinity;
      info.textContent=`${clock(data.duration)} · ${data.sampleRate} Hz · Peak ${db(peak).toFixed(1)} dBFS · RMS ${db(Math.sqrt(sum/samples.length)).toFixed(1)} dBFS (L)`;
    }
    async function load(file){
      if(!file||file.size>100*1024*1024)throw Error('حداکثر ۱۰۰ مگابایت');
      const ticket=++seq;toggle.disabled=true;monitor.pause();monitor.removeAttribute('src');buffer=null;original=null;source=null;info.textContent='در حال تحلیل…';
      const ctx=new AudioContext();
      try{
        const decoded=await ctx.decodeAudioData(await file.arrayBuffer());if(seq!==ticket||!box.isConnected)return;original=file;buffer=decoded;draw(buffer);preview(file);
      }finally{await ctx.close()}
    }
    $('#soundFile').onchange=guard(e=>{selector.value='';return load(e.target.files[0])});
    selector.onchange=guard(async()=>{
      const v=assets(p).find(x=>x.id===selector.value);if(!v)return;
      const response=await request('/api/v1/music/audio/assets/'+encodeURIComponent(v.id)+'/content');
      const bytes=await response.arrayBuffer();
      if(await hash(bytes)!==v.sourceSha256)throw Error('هش فایل صوتی تطابق ندارد');
      if(selector.value!==v.id)return;
      await load(new File([bytes],v.filename,{type:v.mimeType}));
      if(selector.value===v.id)review.elements.assetId.value=v.id;
    });
    review.elements.assetId.onchange=()=>{
      const selected=review.elements.assetId.value;
      review.reset();review.elements.assetId.value=selected;
    };
    act('record').onclick=guard(async()=>{
      if(rec&&rec.state!=='inactive')return;monitor.pause();discard=false;
      stream=await navigator.mediaDevices.getUserMedia({audio:true});
      if(!box.isConnected){stop();return}
      try{
        const chunks=[];
        rec=new MediaRecorder(stream);
        rec.ondataavailable=e=>chunks.push(e.data);
        rec.onstop=()=>{stop();if(discard){info.textContent="ضبط لغو شد.";return}selector.value="";if(box.isConnected)load(new File(chunks,['take-'+Date.now()+'.'+(rec.mimeType.includes('mp4')?'m4a':rec.mimeType.includes('ogg')?'ogg':'webm')],{type:rec.mimeType.split(';')[0]})).catch(e=>toast(e.message,'warn'))};
        rec.start();let t=0;info.textContent='در حال ضبط…';timer=setInterval(()=>{if(rec.state==='recording')info.textContent='در حال ضبط '+clock(++t);if(t>=600)act('stop').click()},1000);
      }catch(e){stop();throw e}
    });
    act('pause').onclick=()=>{if(rec?.state==='recording'){rec.pause();info.textContent='مکث'}else if(rec?.state==='paused')rec.resume()};
    act('discard').onclick=()=>{discard=true;act('stop').click()};
    act('stop').onclick=()=>{if(rec&&rec.state!=='inactive'){rec.stop();stop()}};
    act('master').onclick=guard(async()=>{
      if(!buffer)throw Error('ابتدا فایل را انتخاب کنید.');
      const channels=Math.min(2,buffer.numberOfChannels),size=buffer.length*channels*2;
      if(size>100*1024*1024-44)throw Error('خروجی WAV از سقف ۱۰۰ مگابایت عبور می‌کند.');
      const snapshot=JSON.stringify(settings()),ticket=seq,lead=Math.round(.006*buffer.sampleRate);
      const ctx=new OfflineAudioContext(channels,buffer.length+lead,buffer.sampleRate);
      const input=ctx.createBufferSource();
      input.buffer=buffer;processing(ctx,input).out.connect(ctx.destination);input.start();
      const mixed=await ctx.startRendering(),bytes=new ArrayBuffer(44+size),view=new DataView(bytes);
      if(ticket!==seq||snapshot!==JSON.stringify(settings()))throw Error('تنظیمات عوض شده است. دوباره خروجی بگیرید.');
      const str=(i,s)=>[...s].forEach((c,j)=>view.setUint8(i+j,c.charCodeAt(0)));
      const u16=(i,n)=>view.setUint16(i,n,true),u32=(i,n)=>view.setUint32(i,n,true);
      str(0,'RIFF');u32(4,size+36);str(8,'WAVEfmt ');u32(16,16);u16(20,1);u16(22,channels);u32(24,buffer.sampleRate);
      u32(28,buffer.sampleRate*channels*2);u16(32,channels*2);u16(34,16);str(36,'data');u32(40,size);
      for(let c=0;c<channels;c++){
        const data=mixed.getChannelData(c).subarray(lead);
        if(data.some(x=>Math.abs(x)>1))throw Error('مستر از صفر دسی‌بل عبور می‌کند. خروجی را کم کنید و دوباره بسازید.');
        for(let i=0;i<data.length;i++)view.setInt16(44+(i*channels+c)*2,Math.max(-1,Math.min(1,data[i]))*32767,true);
      }
      draw(mixed);source=new File([bytes],'master-'+original.name+'.wav',{type:'audio/wav'});
      act('saveAudio').textContent='ثبت مستر WAV در فضای خصوصی';
    });
    act('saveAudio').onclick=guard(async()=>{
      const f=source;if(!f)throw Error('فایل یا ضبطی انتخاب نشده است.');
      if(!db.projects.some(x=>x.id===p.id))await commit(p,'create');
      const v='take_'+crypto.randomUUID(),asset=await storePrivateAudio(p,f,v);
      p.versions??=[];p.versions.push({id:v,title:f.name,audioAssetId:asset.id,createdAt:asset.createdAt});save();
      await refresh();repaint();
    });
  }
  function queue(root){
    const tasks=db.tasks.filter(t=>t.watchers?.includes('sara')||t.responsibleAgent==='sara'||t.status==='referred');
    const projects=db.projects.filter(p=>tasks.some(t=>t.projectId===p.id));
    root.innerHTML=`<h3>صف سارا · ${fa(tasks.length)}</h3>
      ${tasks.length?`<div class="v7-form"><select class="select" aria-label="پروژهٔ تسک‌ها">${options([['','همهٔ پروژه‌ها'],...projects.map(p=>[p.id,p.title])])}</select>
        <input type="search" class="input" placeholder="جست‌وجو در تسک‌ها" aria-label="جست‌وجو در تسک‌های سارا"></div>`:''}
      <div class="sara-results"></div>`;
    const projectFilter=$('select',root),search=$('input',root);
    function draw(){
      const query=search?.value.trim().toLowerCase();
      const matches=tasks.filter(t=>(!projectFilter.value||projectFilter.value===t.projectId)&&(!query||t.title.toLowerCase().includes(query)));
      $('.sara-results',root).innerHTML=matches.map(t=>`<a class="folder-task" href="#/tasks?focus=${encodeURIComponent(t.id)}">${esc(t.title)} · ${esc(t.responsibleAgent||'سارا')} · ${esc(t.status)}</a>`).join('')||'<small>تسکی برای نمایش نیست.</small>';
    }
    if(search)search.oninput=projectFilter.onchange=draw;
    draw();
  }
  function gallery(kind,root){
    const list=state().projects.filter(p=>p.kind===kind&&!p.sample);
    root.innerHTML=`<h2>${routeLabels[kind]}</h2>${kind==='sara'?'<section id="saraQueue"></section>':''}
    ${demo?'<p>ایجاد پوشه در نسخهٔ خصوصی فعال است.</p>':`<form class="new-folder"><input class="input" name="title" placeholder="عنوان پوشهٔ تازه" aria-label="عنوان پوشهٔ تازه" required maxlength="200"><select class="select" name="category" aria-label="دستهٔ پروژه">${options(window.PORTAL_DATA.SPECIALTIES.map(v=>[v.id,v.name]))}</select><button class="btn btn--solid">ایجاد پوشه</button></form>`}
    <div class="folder-grid">${list.map(p=>`<article class="registry-card panel" data-work="${esc(p.id)}"></article>`).join('')}</div>`;
    if(['analysis','film'].includes(kind)){
      root.classList.add('engineering-start');
      const title=$('h2',root),form=$('.new-folder',root)||$('p',root);
      const project=document.createElement('section');project.append(title,form);
      title.textContent='تعریف پروژه';
      const steps=kind==='film'?[['فیلمنامه','ایده و استوری‌بورد'],['رسانه','بررسی قاب‌های ویدئو'],['تدوین','زمان، قفل و زیرنویس'],['صدا','انتخاب نسخه از مسترینگ'],['خروجی','پیش‌نمایش و رندر عمودی']]:[['ایده و هدف','تعریف نیاز و محصول'],['بررسی منابع','مجوز، محدوده و شواهد'],['طراحی','مستندات فنی و بصری'],['تحویل','بستهٔ مستقل برای Codex'],['کنترل کیفیت','بازبینی و ثبت نتیجه']];
      root.prepend(project);
      project.insertAdjacentHTML('afterend',`<section><h2>مسیر اجرا و تحویل</h2><ol>${steps.map(([name,desc],i)=>`<li><span>${fa(i+1)}</span><b>${name}</b><small>${desc}</small></li>`).join('')}</ol></section>`);
      if(!demo){
        form.elements.title.placeholder=kind==='film'?'نام فیلم':'نام محصول یا ایده';
        form.elements.title.insertAdjacentHTML('beforebegin','<label for="analysisName">عنوان پروژه</label>');
        form.elements.title.id='analysisName';
        form.elements.category.insertAdjacentHTML('beforebegin','<label for="analysisCategory">دستهٔ تخصصی</label>');
        form.elements.category.id='analysisCategory';
      }
    }
    if(kind==='sara')queue($('#saraQueue'));
    if(kind==='prompt'&&!demo){
      const catalog=document.createElement('section');catalog.className='catalog-browser';
      $('.folder-grid',root).before(catalog);catalogView(catalog);
      const id=new URLSearchParams(location.hash.split('?')[1]).get('item');
      if(id)library.focus(db.entries.find(e=>e.id===id&&e.type==='catalog'));
    }
    all('[data-work]',root).forEach(c=>mount(c,project(c.dataset.work)));
    const form=$('.new-folder',root);
    if(form&&kind==='film')form.elements.category.value='graphic';
    if(form)form.onsubmit=guard(async e=>{
      e.preventDefault();
      const p={id:'prj_'+crypto.randomUUID(),kind,title:form.elements.title.value.trim(),specialtyId:form.elements.category.value};
      await commit(p,'create');gallery(kind,root);open(project(p.id));
    });
  }
  async function status(t,status){
    await refresh();
    const latest=db.tasks.find(x=>x.id===t.id);
    if(!latest||latest.revision!==t.serverRevision)throw Error('نسخهٔ تسک تغییر کرده است. صفحه را تازه کنید.');
    await api('/api/v1/tasks/'+encodeURIComponent(t.id),{method:'PATCH',headers:{'Idempotency-Key':'status-'+crypto.randomUUID()},body:JSON.stringify({expectedRevision:db.revision,status})});
    await sync();await refresh();
  }
  function feature(projects){
    if(listening&&projects.some(p=>assets(p).length))return listening.focus(projects);
    const p=projects.filter(x=>x.selectedLocalAudioId&&assets(x).some(a=>a.id===x.selectedLocalAudioId)).sort((a,b)=>Date.parse(b.selectedLocalAt)-Date.parse(a.selectedLocalAt))[0];
    const el=$('.music-feature');
    if(!p||!el||el.querySelector('audio'))return;
    el.innerHTML=`<small>انتخاب محلی · تأیید انتشار نیست</small><h3>${esc(p.title)}</h3><div class="deck"></div>`;
    controls(el,p);
  }
  return {dashboard:()=>listening?.dashboard(state().projects.filter(p=>p.kind==='music').sort((a,b)=>Date.parse(b.updatedAt)-Date.parse(a.updatedAt))),library,mount,feature,open,refresh,commit,gallery,status,queue,assets,routeBanner,catalogReceipt};
};
