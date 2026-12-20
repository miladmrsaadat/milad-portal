'use strict';
window.createLibrary=function({api,request,merge,store,commit,guard,esc,hash,toast,options,reviewed,open,project,download,fa,sync,topics,rail}){
  const priorities=[['low','کم'],['normal','عادی'],['high','مهم'],['urgent','خیلی مهم']];
  const labels=Object.fromEntries(priorities);
  const providers={gemini:'Gemini',gpt:'GPT'};
  const stages={analysis:'تحلیل اولیه',discussion:'مشورت با سارا',execution:'گزارش اجرا',supervision:'نقد مستقل مدیر'};
  const entry=id=>store().entries.find(e=>e.id===id);
  const link=v=>'#/prompt-hub?item='+encodeURIComponent(v.id);
  const btn=(k,label)=>`<button type="button" class="btn btn--small btn--solid" data-lib="${k}">${label}</button>`;
  function fields(){
    return `<details open><summary>دسته‌بندی</summary><select class="select" name="topic" aria-label="موضوع ورودی">${options(topics)}</select></details>
      <details open><summary>اولویت</summary><select class="select" name="priority" aria-label="اولویت ورودی">${options(priorities).replace('value="normal"','value="normal" selected')}</select></details>
      <label>تصویر یا ویدیو · تا ۶ فایل<input class="input" multiple type="file" accept="image/jpeg,image/png,image/webp,video/mp4,video/webm"></label>
      <small>عکس تا ۱۲ و ویدیو تا ۶۴ مگابایت</small><div class="kept-media"></div>
      <label>تگ‌ها با ویرگول<input class="input" name="tags" maxlength="600" placeholder="پوستر، نور، تایپوگرافی"></label>
      <label>توضیحات<textarea class="input" name="description" maxlength="4000"></textarea></label>`;
  }
  async function upload(p,file){
    if(file.size>(file.type.startsWith('image/')?12:64)*1048576)throw Error('حجم پیوست زیاد است.');
    const result=await api('/api/v1/studio',{method:'POST',body:file,headers:{
      'content-type':'application/octet-stream','X-Library-Mime':file.type.split(';')[0],
      'X-Library-Name':encodeURIComponent(file.name),'X-Library-Rights':'confirmed',
      'X-Library-Sha256':await hash(await file.arrayBuffer()),'X-Project-ID':p.id,
      'X-Expected-Revision':String(store().revision),'Idempotency-Key':'media-'+crypto.randomUUID()
    }});
    merge(result);return result.ids[0];
  }
  async function save(p,f){
    const files=f.querySelector('[type=file]').files;
    const ids=Array.from(f.querySelectorAll('[data-keep]:checked'),e=>e.dataset.keep);
    if(ids.length+files.length>6)throw Error('حداکثر شش پیوست انتخاب کنید.');
    for(const file of files)ids.push(await upload(p,file));
    await commit(p,'prompt',{...Object.fromEntries(new FormData(f)),rights:true,parent:f.dataset.parent,mediaIds:[...new Set(ids)]});
  }
  function restore(f,v){
    f.elements.tags.value=(v.tags||[]).join('، ');
    f.elements.priority.value=v.priority||'normal';f.elements.description.value=v.description||'';
    f.querySelector('[type=file]').value='';
    f.querySelector('.kept-media').innerHTML=(v.mediaIds||[]).map(id=>`<label><input type="checkbox" data-keep="${id}" checked>حفظ ${esc(entry(id).name)}</label>`).join('');
  }
  function preview(v){
    const img=entry(v.mediaIds?.[0])?.thumb;
    return `${img?`<img loading="lazy" class="lib-thumb" alt="" src="data:image/jpeg;base64,${img}">`:''}
      <div class="lib-tags"><b data-level="${v.priority||'normal'}">${labels[v.priority||'normal']}</b>${(v.tags||[]).map(t=>`<span>#${esc(t)}</span>`).join('')}</div>
      <div class="lib-copy" dir="auto">${esc(v.description||'')}</div>`;
  }
  function focus(v,manager=false){
    if(!v||!project(v.projectId))return;
    open(project(v.projectId));
    const row=document.querySelector('.adapters [data-revision="'+v.id+'"]');
    if(row){if(manager)row.dataset.manager='1';row.open=true;(manager?row.querySelector('.library-flow'):row).scrollIntoView({block:'start'})}
  }
  function cleanup(node,fn){
    const observer=new MutationObserver(()=>{if(!node.isConnected){observer.disconnect();fn()}});
    observer.observe(document.body,{childList:true,subtree:true});
  }
  async function play(button){
    const m=entry(button.dataset.media);
    const data=await (await request('/api/v1/studio/library/'+m.id)).arrayBuffer();
    if(await hash(data)!==m.hash)throw Error('پیوست تغییر کرده است.');
    if(!button.isConnected)return;
    const el=document.createElement(m.mime.startsWith('image/')?'img':m.mime.split('/')[0]);
    el.controls=true;el.alt=m.name;el.src=URL.createObjectURL(new Blob([data],{type:m.mime}));
    button.replaceWith(el);cleanup(el,()=>{el.pause?.();URL.revokeObjectURL(el.src)});
  }
  function record(button,callback){
    if(!window.MediaRecorder||!navigator.mediaDevices){button.disabled=true;return}
    let rec;
    button.onclick=guard(async()=>{
      if(rec){rec.stop();return}
      const stream=await navigator.mediaDevices.getUserMedia({audio:true});
      const stop=()=>stream.getTracks().forEach(t=>t.stop());
      if(!button.isConnected)return stop();
      try{
        rec=new MediaRecorder(stream);
        const chunks=[];
        rec.ondataavailable=e=>chunks.push(e.data);
        const timer=setTimeout(()=>{if(rec?.state==='recording')rec.stop()},180000);
        cleanup(button,()=>{clearTimeout(timer);stop()});
        rec.onstop=async()=>{
          clearTimeout(timer);stop();
          if(!button.isConnected)return;
          const type=rec.mimeType.split(';')[0];rec=null;button.disabled=true;
          try{await callback(new File(chunks,'voice.'+type.split('/')[1],{type}))}
          catch(e){button.textContent='ضبط مجدد';button.disabled=false;toast(e.message,'warn')}
        };
        rec.start();button.textContent='توقف و ثبت صدا';
      }catch(e){stop();throw e}
    });
  }
  async function dictation(button,field){
    const Speech=window.SpeechRecognition||window.webkitSpeechRecognition;
    if(!Speech?.available||!('processLocally' in Speech.prototype))return;
    const lang='fa-IR';
    if(await Speech.available({langs:[lang],processLocally:true})!=='available'||!button.isConnected)return;
    button.hidden=false;
    button.onclick=guard(async()=>{
      const speech=new Speech();
      speech.processLocally=true;speech.lang=lang;
      speech.onresult=e=>{field.value=(field.value+' '+e.results[0][0].transcript).trim();field.focus()};
      speech.onerror=()=>toast('دیکتهٔ آفلاین انجام نشد.','warn');
      speech.onend=()=>{button.disabled=false};
      speech.start();button.disabled=true;cleanup(button,()=>speech.abort());
    });
  }
  const attachment=id=>`<button class="btn btn--ghost" type="button" data-media="${id}">مشاهده · ${esc(entry(id)?.name)}</button>`;
  function stage(v){
    const route=store().providers[v.provider];
    const live=route?.enabled&&route.model===v.model&&route.policy?.policyHash===v.policyHash&&route.policy.panels.includes(v.panel);
    const symbol=v.provider==='gemini'?'<path fill="currentColor" d="M12 0Q13 11 24 12Q13 13 12 24Q11 13 0 12Q11 11 12 0"/>':Array.from({length:6},(_,i)=>`<path transform="rotate(${60*i} 12 12)" d="M7 13V7a5 5 0 0 1 9-3L8 9" stroke="currentColor" stroke-width="1.6" fill="none"/>`).join('');
    const imp=store().entries.find(e=>e.type==='import'&&e.entryId===v.id);
    return `<section data-stage="${v.stage}" data-version="${v.id}">
      <h4>${stages[v.stage]} · <b class="lib-provider" dir="ltr"><svg width="19" height="19" viewBox="0 0 24 24" aria-hidden="true">${symbol}</svg> ${providers[v.provider]}</b></h4>
      ${v.report?`<strong>شرح پاسخ ایجنت · ${v.status==='confirmed_manual'?'ورودی دستی تأییدشده توسط شما':'پاسخ سرویس'}</strong><div dir="auto" class="lib-copy">${esc(v.report)}</div>`:
      `<div class="lib-copy" dir="auto">${esc(v.text)}</div>
      ${v.status==='draft'?btn('approve','تأیید برای ورود دستی')+(live?btn('send','ارسال متن به '+providers[v.provider]+' · سقف '+route.policy.estimate/1e6+' دلار'):'<small>ارسال آنلاین در این مسیر فعال نیست.</small>'):
      v.status==='approved'?'<textarea class="input" aria-label="پاسخ دستی" maxlength="100000"></textarea>'+btn('import','ثبت پاسخ دستی'):
      v.status==='imported'?`<div class="lib-copy">${esc(imp.text)}</div>${btn('confirm','پاسخ دستی را بررسی و تأیید کردم')}`:
      esc(v.status)}`}</section>`;
  }
  function bind(row,p,v){
    const root=row.querySelector('.library-flow');
    const log=store().entries.filter(e=>e.catalogId===v.id);
    const md=log.find(e=>e.type==='managerReferral');
    const work=store().projects.find(e=>e.catalogId===v.id);
    const prior=log.findLast(e=>e.type==='version'&&e.stage!=='discussion');
    const ready=reviewed(v);
    root.innerHTML=`${preview(v)}
      ${v.source==='local'?'':`<a href="${esc(v.source)}" target="_blank" rel="noopener noreferrer">باز کردن منبع ↗</a>`}
      ${(v.mediaIds||[]).map(attachment).join('')}
      ${work?`<b>پروژه در حال اجرا · ${fa(work.manualProgress??work.progress)}٪</b>${rail(work.manualProgress??work.progress)}`:''}
      ${md?btn('file','دریافت پروندهٔ سارا · Markdown'):''}
      ${log.map(e=>e.type==='version'?stage(e):e.type==='consultation'?`<div class="lib-copy">شما · ${esc(e.text)}${e.voiceId?attachment(e.voiceId):''}</div>`:'').join('')}
      <label>مسیر تحلیل و اجرا<select class="select" data-provider>${options(Object.entries(providers))}</select></label>
      <small>فقط متن و نشانی‌ها با مجوز شما ارسال می‌شوند. پیوست خصوصی روی سرور می‌ماند.</small>
      ${!ready?'<strong>ابتدا متن و مجوز را در پایین همین نسخه بررسی کنید.</strong>':!md?btn('refer','ارجاع به مدیر'):''}
      ${work?`<textarea class="input" maxlength="4000" data-note aria-label="پیام به سارا" placeholder="پرسش یا دستور اجرا"></textarea>
       <button hidden type="button" data-dictate>دیکتهٔ فارسی روی دستگاه</button>${btn('note','ثبت یادداشت')}${btn('voice','ضبط یادداشت صوتی · ۳ دقیقه')}<small>صدا فقط ذخیره می‌شود. برای تحلیل، متن پرسش را بنویسید.</small>
       ${ready&&prior.report?btn('ask','مشورت با سارا')+(prior.stage==='execution'?btn('check','درخواست نقد مستقل'):
       `<select class="select" data-group aria-label="مسئول اجرا">${options(window.PORTAL_DATA.SPECIALTIES.map(s=>[s.id,s.name]))}</select>${btn('assign','ارجاع به مسئول اجرا')}`):''}`:''}`;
    const get=s=>root.querySelector(s);
    get('[data-provider]').value=prior?.provider||'gemini';
    if(get('[data-group]'))get('[data-group]').value=prior.stage==='supervision'?work.specialtyId:({image:'graphic',video:'graphic',suno:'music',writing:'content'}[v.topic]||'tech');
    const run=async(action,data={})=>{
      const pending=get('[data-note]')?.value;
      await commit(p,action,{catalogId:v.id,hash:v.hash,provider:get('[data-provider]').value,...data});
      bind(row,p,v);
      if(pending&&!data.text&&get('[data-note]'))get('[data-note]').value=pending;
      board();await sync();
    };
    for(const b of root.querySelectorAll('[data-media]'))b.onclick=guard(()=>play(b));
    if(get('[data-dictate]'))dictation(get('[data-dictate]'),get('[data-note]')).catch(()=>{});
    if(get('[data-lib=voice]'))record(get('[data-lib=voice]'),async file=>run('catalogConsult',{voiceId:await upload(p,file)}));
    for(const b of root.querySelectorAll('[data-lib]:not([data-lib=voice])'))b.onclick=guard(async()=>{
      const k=b.dataset.lib,box=b.closest('[data-version]'),x=entry(box?.dataset.version);
      const text=get('[data-note]')?.value.trim();
      if(k==='file')return download('sara-'+v.id+'.md',md.markdown,'text/markdown;charset=utf-8');
      if(['ask','note','assign'].includes(k)&&!text)throw Error('پیام یا دستور اجرا را بنویسید.');
      if(k==='refer')return run('catalogRefer');
      if(k==='note')return run('catalogConsult',{text});
      if(k==='ask')return run('catalogDiscuss',{text});
      if(k==='assign')return run('catalogAssign',{category:get('[data-group]').value,text});
      if(k==='check')return run('catalogSupervise');
      const binding={entryId:x.id,hash:x.hash};
      if(k==='confirm'){
        const imp=store().entries.find(e=>e.type==='import'&&e.entryId===x.id);
        return run('catalogConfirm',{entryId:x.id,responseId:imp.id,hash:imp.hash,confirmed:true});
      }
      if(k==='import'){
        const response=box.querySelector('textarea').value;
        return run('import',{...binding,packet:{schema:'milad-return/1',projectId:p.id,provider:x.provider,entryId:x.id,inputHash:x.hash,text:response,sha256:await hash(new TextEncoder().encode(response))}});
      }
      const dispatch=k==='send';
      return run('approve',{...binding,dispatch,consent:dispatch,...(dispatch?{policyHash:x.policyHash,maxMicroUSD:store().providers[x.provider].policy.estimate}:{})});
    });
  }
  function reports(task){
    if(!task.catalogId)return '';
    const records=store().entries.filter(e=>e.type==='version'&&e.taskId===task.id&&e.catalogId===task.catalogId&&e.report);
    if(!records.length)return '';
    return `<details class="library-reports" data-reports="${esc(task.id)}"><summary>گزارش‌های این تسک · ${fa(records.length)}</summary>${records.map(stage).join('')}</details>`;
  }
  function board(){
    document.querySelector('.library-board')?.remove();
    const path=location.hash.split('?')[0];
    const home=['','#/','#/dashboard'].includes(path),sara=path==='#/sara';
    if(!home&&!sara&&!path.startsWith('#/specialty/'))return;
    const db=store(),parents=new Set(db.entries.filter(e=>e.type==='catalog').map(v=>v.parent));
    const items=db.entries.filter(e=>e.type==='catalog'&&!parents.has(e.id)).reverse();
    if(!items.length)return;
    const urgent=items.filter(e=>e.priority==='urgent');
    const jobs=db.projects.filter(p=>p.catalogId&&(home||sara||p.specialtyId===path.split('/')[2]));
    const refs=db.entries.filter(e=>e.type==='managerReferral');
    if(!home&&!jobs.length&&!(sara&&refs.length))return;
    const inbox=db.tasks.filter(t=>t.catalogId&&(sara?t.markdownId:t.category===path.split('/')[2]&&!t.markdownId));
    const block=document.createElement('section');block.className='library-board';
    const list=rows=>rows.map(v=>`<a href="${link(v)}"><span>${esc(v.title||v.kind)}</span><small>${esc(topics.find(t=>t[0]===v.topic)?.[1]||'سایر')}</small></a>`).join('');
    const dial=(n,total)=>`<span class="lib-dial" style="--arc:${360*n/total}deg">${fa(n)}</span>`;
    block.innerHTML=`${home?`<div><h3>اولویت‌های کتابخانه</h3>${priorities.slice().reverse().map(([key,name])=>{
      const n=items.filter(v=>(v.priority||'normal')===key).length;
      return `<a href="#/prompt-hub?priority=${key}" data-level="${key}">${name}<i style="--fill:${100*n/items.length}%"></i>${fa(n)}</a>`;
    }).join('')}</div><div><h3>خیلی مهم ${dial(urgent.length,items.length)}</h3>${list(urgent)||'موردی ثبت نشده'}</div>`:sara?`<div><h3>ارجاع‌های سارا</h3>${list(refs.map(r=>entry(r.catalogId)))}</div>`:''}
      <div><h3>پروژه‌های شروع‌شده ${dial(jobs.length,Math.max(1,refs.length))}</h3>${jobs.map(p=>`<a href="${link(entry(p.catalogId))}"><span>${esc(p.title)}</span>${fa(p.manualProgress??p.progress)}٪ ${rail(p.manualProgress??p.progress)}</a>`).join('')||'در انتظار تحلیل'}</div>`;
    if(!home&&inbox.length)block.insertAdjacentHTML('beforeend',`<div><h3>گزارش‌های ${sara?'سارا':'اجرا'}</h3>${inbox.map(t=>`<article><a href="${link(entry(t.catalogId))}">${esc(t.title)}</a>${reports(t)||'در انتظار پاسخ'}</article>`).join('')}</div>`);
    const anchor=document.querySelector('#app .team-overview');
    if(anchor)anchor.after(block);else document.querySelector('#app')?.append(block);
  }
  return {dictation,reports,priorities,fields,save,restore,preview,focus,bind,board};
};
