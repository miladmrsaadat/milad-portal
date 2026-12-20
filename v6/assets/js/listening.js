'use strict';
window.createListening=function({api,request,esc,hash,toast,items,assets,commit,guard,icon,clock,fa,options,open,art}){
  const $=(key,root=document)=>root.querySelector(key);
  const all=(key,root=document)=>[...root.querySelectorAll(key)];
  const maps=(p,a)=>items(p).findLast(v=>v.type==='takeMap'&&v.assetId===a.id&&v.hash===a.sourceSha256);
  const label=(p,a)=>maps(p,a)?.text||a.filename;
  const artwork=(p,a)=>maps(p,a)?.artwork||art(p,a);
  const cover=(p,a)=>artwork(p,a)||'assets/public-demo/vinyl.webp';
  const audio=document.createElement('audio');
  audio.id='libraryAudio';audio.volume=.85;document.body.append(audio);
  const dock=document.createElement('aside');
  dock.className='now-playing';dock.setAttribute('aria-label','پخش جاری');dock.hidden=true;document.body.append(dock);
  let current=null,currentProject=null,frame=0,serial=0;
  const cache=new Map();
  const skip=dir=>`<svg viewBox="0 0 24 24" fill="currentColor" width="17" height="17" aria-hidden="true" style="transform:scaleX(${dir})"><path d="M5 5v14l11-7zM17 5h2v14h-2z"/></svg>`;
  const buttons=()=>`<div class="cue-keys" dir="ltr">
    <button type="button" data-prev aria-label="خروجی قبلی">${skip(-1)}</button>
    <button type="button" data-play aria-label="پخش">${icon('play')}</button>
    <button type="button" data-next aria-label="خروجی بعدی">${skip(1)}</button></div>`;
  function peakData(a){
    if(!cache.has(a.id)){
      const job=api('/api/v1/studio/wave/'+encodeURIComponent(a.id)).then(d=>{
        if(d.hash!==a.sourceSha256||!d.peaks?.length)throw Error('wrong_wave');
        return d;
      }).catch(e=>{cache.delete(a.id);throw e});
      if(cache.size>=36)cache.delete(cache.keys().next().value);
      cache.set(a.id,job);
    }
    return cache.get(a.id);
  }
  function draw(canvas,data){
    const w=canvas.width=Math.max(1,Math.round(canvas.clientWidth*2)),h=canvas.height=120;
    const c=canvas.getContext('2d'),n=Math.min(data.length,Math.max(1,Math.floor(w/6)));
    const scale=1/canvas.maximum;
    c.fillStyle=getComputedStyle(canvas).color;
    for(let i=0;i<n;i++){
      let sample=0;
      for(let j=Math.floor(i*data.length/n);j<Math.floor((i+1)*data.length/n);j++)sample=Math.max(sample,data[j]);
      const size=Math.max(1,sample*scale*(h-5));
      c.fillRect(Math.floor(i*w/n),(h-size)/2,Math.max(2,Math.floor(w/n)-2),size);
    }
  }
  const resize=new ResizeObserver(entries=>{
    for(const {target} of entries)if(target.peaks&&target.clientWidth)draw(target,target.peaks);
  });
  const visibility=new IntersectionObserver(entries=>{
    for(const {target,isIntersecting} of entries)if(isIntersecting){
      visibility.unobserve(target);target.populate();
    }
  },{rootMargin:'160px'});
  new MutationObserver(list=>{
    for(const m of list)for(const node of m.removedNodes)if(node.nodeType===1&&!node.isConnected){
      for(const canvas of node.querySelectorAll('.wave-shape canvas,canvas.wave-bar'))resize.unobserve(canvas);
      if(node.matches('canvas.wave-bar'))resize.unobserve(node);
      if(node.matches('.wave-shape'))visibility.unobserve(node);
      for(const wave of node.querySelectorAll('.wave-shape'))visibility.unobserve(wave);
    }
  }).observe(document.body,{childList:true,subtree:true});
  function wave(p,a,host,compact=false){
    const sections=maps(p,a)?.sections||[];
    host.classList.add('wave-shape');host.classList.toggle('compact',compact);
    host.dataset.wave=a.id;host.dir='ltr';
    host.innerHTML=`<div class="wave-bed"><div class="peak-lines"><small>خواندن صدا…</small></div>
      <input type="range" min="0" max="${a.durationSec}" step=".01" value="0" aria-label="موقعیت پخش ${esc(label(p,a))}">
      <i class="playhead"></i>
      ${sections.map(section=>`<i class="cut" style="left:${section.second/a.durationSec*100}%"></i>`).join('')}
      </div><div class="song-parts">${sections.map(section=>`<button type="button" data-at="${section.second}" title="${clock(section.second)} · ${esc(section.label)}">${esc(section.label)}</button>`).join('')}</div>`;
    const parts=$('.song-parts',host);
    // Keep section labels aligned to the actual bars when there is room.
    if(!compact&&sections.length){
      parts.style.setProperty('--offset',100*sections[0].second/a.durationSec+'%');
      all('button',parts).forEach((b,i)=>{
        const end=sections[i+1]?.second??a.durationSec;
        b.style.setProperty('--span',end-sections[i].second);
      });
    }
    const seek=$('input',host);
    seek.oninput=()=>{if(current?.id===a.id&&audio.readyState)audio.currentTime=+seek.value};
    seek.onchange=()=>play(p,a,+seek.value);
    for(const b of all('[data-at]',host))b.onclick=()=>play(p,a,+b.dataset.at);
    host.populate=async()=>{
      const lines=$('.peak-lines',host);
      try{
        const {peaks}=await peakData(a);
        if(!lines.isConnected)return;
        lines.replaceChildren();
        for(const [i,row] of peaks.entries()){
          const canvas=document.createElement('canvas');
          canvas.className='wave-bar';canvas.peaks=row;canvas.maximum=Math.max(1,...peaks.flat());
          canvas.setAttribute('aria-label',peaks.length===1?'موج مونو':i?'کانال راست':'کانال چپ');
          lines.append(canvas);resize.observe(canvas);
        }
      }catch{lines.textContent='موج در دسترس نیست'}
    };
    visibility.observe(host);updateWave(host);
  }
  function updateWave(host){
    const active=current?.id===host.dataset.wave,t=active?audio.currentTime:0;
    const seek=$('input',host);
    if(!seek)return;
    const pct=Math.min(100,t/Number(seek.max)*100);
    host.style.setProperty('--pos',pct+'%');
    if(!seek.matches(':active'))seek.value=t;
    seek.setAttribute('aria-valuetext',clock(t));
    const parts=all('[data-at]',host);
    parts.forEach((b,i)=>{
      const playing=active&&t>=+b.dataset.at&&(!parts[i+1]||t<+parts[i+1].dataset.at);
      if(playing===b.classList.contains('here'))return;
      b.classList.toggle('here',playing);
      if(playing)b.setAttribute('aria-current','time');else b.removeAttribute('aria-current');
    });
  }
  function sync(){
    for(const el of all('[data-take]')){
      const active=el.dataset.take===current?.id;
      const stamp=$('.elapsed',el);
      if(stamp)stamp.textContent=clock(active?audio.currentTime:0);
      el.classList.toggle('playing',active&&!audio.paused);
      const b=$('[data-play]',el);
      if(b){
        const playing=active&&!audio.paused;
        b.innerHTML=icon(playing?'pause':'play');b.setAttribute('aria-label',playing?'مکث':'پخش');
      }
    }
    all('.wave-shape').forEach(updateWave);
    cancelAnimationFrame(frame);
    if(!audio.paused)frame=requestAnimationFrame(tick);
  }
  function tick(){
    if(!current)return;
    for(const host of all('[data-wave="'+current.id+'"]'))updateWave(host);
    for(const el of all('[data-take="'+current.id+'"] .elapsed')){
      const time=clock(audio.currentTime);
      if(el.textContent!==time)el.textContent=time;
    }
    if(!audio.paused)frame=requestAnimationFrame(tick);
  }
  audio.onplay=sync;audio.onpause=sync;audio.onseeked=sync;
  async function play(p,a,second){
    const ticket=++serial;
    const message=text=>all('[data-take="'+a.id+'"] .playback-status').forEach(e=>e.textContent=text);
    all('.playback-status').forEach(e=>e.textContent='');
    try{
      if(current?.id===a.id&&second==null&&!audio.paused){audio.pause();return}
      if(current?.id!==a.id){
        message('در حال بررسی فایل…');
        const res=await request('/api/v1/music/audio/assets/'+encodeURIComponent(a.id)+'/content');
        const bytes=await res.arrayBuffer();
        if(await hash(bytes)!==a.sourceSha256)throw Error('هش فایل صوتی تطابق ندارد');
        if(ticket!==serial)return;
        audio.pause();if(audio.src.startsWith('blob:'))URL.revokeObjectURL(audio.src);
        audio.src=URL.createObjectURL(new Blob([bytes],{type:a.mimeType}));
        audio.dataset.assetId=a.id;current=a;currentProject=p;
        paintDock(p,a);
        for(const panel of all('.cue-panel,.recent-song'))if(panel.dataset.project===p.id)panel.selectTake?.(a);
        const focus=$('.listen-focus');
        if(focus&&!all('.take-row',focus).some(x=>x.dataset.take===a.id))compare(p,focus,false);
      }
      if(second!=null)audio.currentTime=second;
      all('audio,video.film-monitor').forEach(x=>{if(x!==audio)x.pause()});
      await audio.play();if(ticket===serial){message('');sync()}
    }catch(e){if(ticket===serial){message('فایل در دسترس نیست یا پخش نشد. دوباره امتحان کنید.');toast('پخش انجام نشد. فایل و دسترسی را بررسی کنید.','warn');sync()}}
  }
  function bindKeys(root,p,a,list){
    root.dataset.take=a.id;
    if(!$('.playback-status',root))root.insertAdjacentHTML('beforeend','<small role="status" class="playback-status"></small>');
    $('[data-play]',root).onclick=()=>play(p,a);
    for(const [key,step] of [['prev',-1],['next',1]]){
      const b=$('[data-'+key+']',root);if(!b)continue;
      b.disabled=list.length<2;
      b.onclick=()=>play(p,list[(list.findIndex(x=>x.id===a.id)+step+list.length)%list.length]);
    }
  }
  function paintDock(p,a){
    dock.hidden=false;document.body.classList.add('has-player');
    dock.innerHTML=`<img src="${esc(cover(p,a))}" alt=""><button class="playing-name" type="button">${esc(label(p,a))}<small>${esc(p.title)}</small></button>${buttons()}
      <time dir="ltr"><span class="elapsed">0:00</span> / ${clock(a.durationSec)}</time><div class="dock-wave"></div>
      <input class="dock-volume" type="range" dir="ltr" aria-label="بلندی صدا" min="0" max="1" step=".01" value="${audio.volume}">
      <button class="stop-deck" type="button" aria-label="بستن پخش‌کننده">×</button>`;
    bindKeys(dock,p,a,assets(p));wave(p,a,$('.dock-wave',dock),true);
    $('.playing-name',dock).onclick=()=>open(p);
    $('.dock-volume',dock).oninput=e=>audio.volume=+e.target.value;
    $('.stop-deck',dock).onclick=()=>{
      ++serial;audio.pause();URL.revokeObjectURL(audio.src);audio.removeAttribute('src');audio.load();
      delete audio.dataset.assetId;current=null;currentProject=null;dock.hidden=true;dock.replaceChildren();
      document.body.classList.remove('has-player');sync();
    };
  }
  function compare(p,host,edit){
    const list=assets(p),selected=currentProject?.id===p.id?current.id:p.selectedLocalAudioId;
    const ordered=list.slice().reverse();
    const selectedIndex=ordered.findIndex(x=>x.id===selected);
    if(selectedIndex>1)ordered[1]=ordered[selectedIndex];
    host.dataset.project=p.id;
    host.innerHTML=`<header><div><small>SESSION · ${fa(list.length)} خروجی</small><h3>${esc(p.title)}</h3></div>
      <button type="button" class="loop-track" aria-pressed="${audio.loop}">تکرار</button>
      <select aria-label="سرعت پخش" class="cue-speed" dir="ltr">${[.75,1,1.25,1.5,2].map(n=>`<option value="${n}">${n}×</option>`).join('')}</select>
      ${edit?'':`<button class="edit-parts" type="button">کاور و بخش‌ها</button>`}</header><div class="compare-lines"></div>`;
    const speed=$('.cue-speed',host);speed.value=String(audio.playbackRate);
    speed.onchange=()=>{audio.defaultPlaybackRate=audio.playbackRate=+speed.value;all('.cue-speed').forEach(s=>s.value=speed.value)};
    $('.loop-track',host).onclick=()=>{audio.loop=!audio.loop;all('.cue-panel .loop-track,.listen-focus .loop-track').forEach(b=>b.setAttribute('aria-pressed',String(audio.loop)))};
    if(!edit)$('.edit-parts',host).onclick=()=>open(p);
    const lines=$('.compare-lines',host);
    for(const [i,take] of ordered.slice(0,2).entries()){
      const line=document.createElement('article');line.className='take-row';lines.append(line);
      function paint(a){
        line.dataset.take=a.id;
        line.innerHTML=`<div class="take-id"><img src="${esc(cover(p,a))}" alt="کاور ${esc(label(p,a))}"><button type="button" data-play aria-label="پخش">${icon('play')}</button></div>
          <div class="take-signal"><div class="take-head"><b>${i?'B':'A'}</b><select aria-label="خروجی ${i?'B':'A'}">${options(list.map(x=>[x.id,label(p,x)]))}</select>
          <time dir="ltr"><span class="elapsed">0:00</span> / ${clock(a.durationSec)}</time></div><div class="take-wave"></div></div>`;
        const select=$('select',line);select.value=a.id;
        select.onchange=()=>{
          if(all('.take-row',host).some(x=>x!==line&&x.dataset.take===select.value)){select.value=a.id;return}
          paint(list.find(x=>x.id===select.value));sync();
        };
        wave(p,a,$('.take-wave',line));bindKeys(line,p,a,list);
        if(edit)editor(p,a,line);
      }
      line.refresh=()=>paint(list.find(x=>x.id===line.dataset.take));paint(take);
    }
    sync();
  }
  function editor(p,a,line){
    const data=maps(p,a);
    const details=document.createElement('details');details.className='take-edit';line.append(details);
    details.innerHTML=`<summary>کاور و زمان‌بندی بخش‌ها</summary>
      <form><label>عنوان خروجی<input class="input" name="title" maxlength="120" required value="${esc(label(p,a))}"></label>
      <label>کاور همین نسخه<input type="file" name="artwork" accept="image/png,image/jpeg,image/webp"></label>
      <p>شروع هر بخش را به ثانیه وارد کنید یا در حال پخش روی «ثبت این لحظه» بزنید.</p>
      <datalist id="tags-${a.id}">${['Intro','Verse 1','Chorus','Verse 2','Bridge','Outro'].map(t=>`<option value="${t}"></option>`).join('')}</datalist>
      <div class="cue-assist"><button type="button" class="btn btn--ghost" data-detect>تحلیل و پیشنهاد بخش‌ها</button>
        <small>پردازش محلی · تشخیص تقریبی بر پایهٔ تکرار و تغییر صدا</small><div class="cue-preview" aria-live="polite"></div></div>
      <div class="cue-list"></div><button type="button" class="btn btn--ghost" data-add>ثبت این لحظه</button>
      <button class="btn btn--solid">ذخیره برای این خروجی</button></form>`;
    const form=$('form',details);
    function add(label,second){
      const row=document.createElement('div');row.dir='ltr';
      row.innerHTML=`<input type="number" step=".001" min="0" max="${a.durationSec-.001}" required class="input" aria-label="شروع به ثانیه" value="${second}">
        <input aria-label="نام بخش" class="input" required list="tags-${a.id}" placeholder="Chorus" maxlength="48" value="${esc(label)}"><button type="button" aria-label="پخش این بخش">${icon('play')}</button><button type="button" aria-label="حذف بخش">×</button>`;
      row.children[2].onclick=()=>{if(row.children[0].reportValidity())play(p,a,+row.children[0].value)};
      row.lastElementChild.onclick=()=>row.remove();$('.cue-list',details).append(row);
    }
    for(const x of data?.sections||[])add(x.label,x.second);
    $('[data-add]',details).onclick=()=>add('',current?.id===a.id?audio.currentTime.toFixed(3):0);
    const detect=$('[data-detect]',details),preview=$('.cue-preview',details);
    detect.onclick=guard(async()=>{
      detect.disabled=true;preview.textContent='در حال اندازه‌گیری…';
      try{
        const saved=await commit(p,'measure',{assetId:a.id,hash:a.sourceSha256});
        const analysis=saved.entries.find(x=>x.id===saved.ids[0]).measurement.acoustics;
        const {bpm,key,sections}=analysis.estimates;
        const cuts=sections.filter(x=>x.second<a.durationSec);
        preview.innerHTML=`<div class="cue-values" dir="ltr"><span>${analysis.integratedLUFS??'—'} LUFS</span><span>${analysis.truePeakDbTP??'—'} dBTP</span></div>
          <small>تخمین موسیقایی · ${bpm?bpm+' BPM':'تمپو نامشخص'} · ${esc(key||'گام نامشخص')}</small>
          ${cuts.length?'<p>برای شنیدن روی نام بخش بزنید. با «افزودن» زمان پیشنهادی وارد فرم می‌شود و تا ذخیره، موج اصلی تغییر نمی‌کند.</p>':'تغییر مشخصی پیدا نشد. زمان‌ها را با «ثبت این لحظه» وارد کنید.'}`;
        for(const part of cuts){
          const item=document.createElement('div');item.className='proposed-cue';
          item.innerHTML=`<button type="button" dir="ltr">${icon('play')} ${clock(part.second)} · ${esc(part.label)}</button><button type="button">افزودن</button>`;
          item.firstElementChild.onclick=()=>play(p,a,part.second);
          item.lastElementChild.onclick=()=>{
            const row=all('.cue-list input[type=number]',form).find(n=>n.value!==''&&Number(n.value)===part.second);
            if(row){row.focus();toast('این زمان قبلاً وارد شده است.','warn');return}
            add(part.label,part.second);item.lastElementChild.textContent='افزوده شد';
          };
          preview.append(item);
        }
      }catch(err){preview.textContent='تحلیل انجام نشد. فایل یا دسترسی به آن را بررسی کنید.';throw err}
      finally{detect.disabled=false}
    });
    form.onsubmit=guard(async e=>{
      e.preventDefault();
      const sections=all('.cue-list div',form).map(row=>({second:+row.children[0].value,label:row.children[1].value})).sort((x,y)=>x.second-y.second);
      if(sections.some((x,i)=>i&&sections[i-1].second===x.second))throw Error('زمان شروع تکراری است.');
      const file=form.elements.artwork.files[0];let artwork;
      if(file){
        if(!['image/png','image/webp','image/jpeg'].includes(file.type)||file.size>10000000)throw Error('کاور معتبر تا ۱۰ مگابایت انتخاب کنید.');
        const image=await createImageBitmap(file),canvas=document.createElement('canvas');
        const factor=Math.min(1,720/Math.max(image.width,image.height));
        canvas.width=Math.max(1,image.width*factor);canvas.height=Math.max(1,image.height*factor);
        canvas.getContext('2d').drawImage(image,0,0,canvas.width,canvas.height);image.close();
        artwork=canvas.toDataURL('image/webp',.86);
      }
      await commit(p,'takeMap',{assetId:a.id,hash:a.sourceSha256,parent:data?.id??null,sections,artwork,text:form.elements.title.value});
      for(const target of all('.cue-panel,.listen-focus'))if(target.dataset.project===p.id){
        if(target.selectTake){if(target.dataset.take===a.id)target.selectTake(a)}
        else for(const row of all('.take-row',target))if(row.dataset.take===a.id)row.refresh();
      }
      if(current?.id===a.id)paintDock(p,a);
      sync();toast('کاور و بخش‌های نسخه ثبت شدند.');
    });
  }
  function mount(el,p,panel){
    const list=assets(p);panel.classList.add('cue-panel');panel.dataset.project=p.id;
    if(el.classList.contains('folder-modal')){
      compare(p,panel,true);
      $('.folder-log',el).onclick=e=>{
        const b=e.target.closest('[data-cue]'),a=b&&list.find(x=>x.id===b.dataset.cue);
        if(a)play(p,a,+b.dataset.second);
      };
      return;
    }
    panel.selectTake=a=>{
      const image=$('.folder-back',el);
      if(image)image.src=cover(p,a);
      const folder=$('.folder',el);
      if(folder){
        folder.classList.add('has-take');
        image.style.filter='none';
        $('.folder-front strong',folder).textContent=p.title;
        $('.folder-front small',folder).textContent=label(p,a);
        folder.title=p.title+' — '+label(p,a);
        folder.setAttribute('aria-label','باز کردن '+folder.title);
        folder.classList.toggle('fallback-art',!artwork(p,a));
      }
      panel.innerHTML=`<div class="mini-wave"></div><div class="mini-transport">${buttons()}<time dir="ltr"><span class="elapsed">0:00</span> / ${clock(a.durationSec)}</time></div>`;
      wave(p,a,$('.mini-wave',panel),true);bindKeys(panel,p,a,list);sync();
    };
    panel.selectTake(list.find(a=>a.id===current?.id)||list.find(a=>a.id===p.selectedLocalAudioId)||list[0]);
  }
  function focus(projects){
    const p=projects.find(x=>x.id===currentProject?.id)||projects.find(x=>assets(x).length);
    if(!p||!$('.music-library'))return;
    const host=document.createElement('section');host.className='listen-focus';
    $('.music-library').before(host);compare(p,host,false);
  }
  function dashboard(projects){
    const host=$('#recentAudio');if(!host)return;
    const songs=projects.filter(p=>!p.sample&&assets(p).length).slice(0,3);
    if(!songs.length)return;
    host.innerHTML='<a href="#/music">آخرین آثار موسیقی</a>';
    for(const p of songs){
      const list=assets(p);
      const a=list.find(v=>v.id===current?.id)||list.find(v=>v.id===p.selectedLocalAudioId)||list[0];
      const row=document.createElement('div');row.className='recent-song';row.dataset.project=p.id;
      row.selectTake=v=>{
        row.innerHTML=`<img src="${esc(cover(p,v))}" alt=""><button type="button" class="song-name" data-folder="${esc(p.id)}" title="${esc(p.title)}">${esc(p.title)}<small>${esc(label(p,v))}${artwork(p,v)?'':' · طرح پیش‌فرض'}</small></button>
          <time dir="ltr"><span class="elapsed">0:00</span> / ${clock(v.durationSec)}</time>${buttons()}`;
        bindKeys(row,p,v,list);
      };
      row.selectTake(a);host.append(row);
    }
    sync();
  }
  return {mount,focus,audio,dashboard};
};
