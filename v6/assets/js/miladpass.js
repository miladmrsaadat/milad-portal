(() => {
'use strict';
const $ = s => document.querySelector(s);
const make = (tag, props={}, ...kids) => {
  const el = Object.assign(document.createElement(tag), props);
  el.append(...kids);
  return el;
};
const btn = (label, onclick, title=label, className='') =>
  make('button',{type:'button',textContent:label,onclick,title,className,ariaLabel:title});
const field = (value='',type='text',required=true) => make('input',{type,value,required,dir:'auto',autocomplete:'off'});
const label = (name,input) => make('label',{},name,input);
const select = (values,value) => {
  const el=make('select',{},...values.map(x=>new Option(x,x)));
  if(values.includes(value)) el.value=value;
  return el;
};
let toast;
function say(text){
  const out=$('output');
  if(!out)return;
  out.textContent=text;
  clearTimeout(toast);
  toast=setTimeout(()=>{out.textContent=''},5500);
}
const enc=new TextEncoder(), dec=new TextDecoder();
const random=n=>crypto.getRandomValues(new Uint8Array(n));
function b64(bytes){
  const data=new Uint8Array(bytes);
  let binary='';
  for(let i=0;i<data.length;i+=8192)binary+=String.fromCharCode(...data.subarray(i,i+8192));
  return btoa(binary);
}
const un64=s=>Uint8Array.from(atob(s),c=>c.charCodeAt(0));
const storeName='MiladPass';
let db, raw=null, key, vault, timer, deadline, busy=false, epoch=0;
const channel=new BroadcastChannel('miladpass-lock');
channel.onmessage=()=>lock();
function openDB(){
  return new Promise((resolve,reject)=>{
    const r=indexedDB.open(storeName,1);
    r.onupgradeneeded=()=>r.result.createObjectStore('private');
    r.onerror=()=>reject(r.error);
    r.onsuccess=()=>resolve(r.result);
  });
}
// Check the exact previous ciphertext within the same transaction.
function storage(next){
  return new Promise((resolve,reject)=>{
    const t=db.transaction('private',next?'readwrite':'readonly');
    const table=t.objectStore('private'), r=table.get('vault');
    r.onsuccess=()=>{
      if(!next)return;
      if((r.result??null)!==raw) return t.abort();
      table.put(next,'vault');
    };
    t.onabort=()=>reject(Error('storage'));
    t.oncomplete=()=>resolve(r.result??null);
  });
}
async function derive(pass,salt){
  const base=await crypto.subtle.importKey('raw',enc.encode(pass),'PBKDF2',false,['deriveKey']);
  return crypto.subtle.deriveKey({name:'PBKDF2',hash:'SHA-256',iterations:600000,salt:un64(salt)},base,
    {name:'AES-GCM',length:256},false,['encrypt','decrypt']);
}
async function decrypt(data,pass){
  const {v,salt,iv,body}=JSON.parse(data);
  if(v!==1||un64(salt).length!==16||un64(iv).length!==12)throw Error();
  const k=await derive(pass,salt);
  const clear=await crypto.subtle.decrypt({name:'AES-GCM',iv:un64(iv)},k,un64(body));
  const state=JSON.parse(dec.decode(clear));
  if(![1,3,5,10,15].includes(state.minutes)||!Array.isArray(state.items)||!state.items.every(i=>
    Array.isArray(i.fields)&&i.fields.length&&i.fields.every(f=>typeof f.type==='string'&&typeof f.value==='string')
    &&[i.name,i.account,i.url,i.group,i.expiry,i.renew,i.manage].every(v=>typeof v==='string')
    &&site(i.url)&&(!i.manage||site(i.manage))))throw Error();
  return [k,state];
}
async function commit(next,k=key,salt=JSON.parse(raw).salt){
  if(busy)throw Error();
  busy=true;
  const stamp=epoch;
  try{
    const iv=random(12);
    const body=await crypto.subtle.encrypt({name:'AES-GCM',iv},k,enc.encode(JSON.stringify(next)));
    const data=JSON.stringify({v:1,salt,iv:b64(iv),body:b64(body)});
    if(stamp!==epoch)throw Error();
    await storage(data);
    if(stamp!==epoch)throw Error();
    raw=data;key=k;vault=next;
    channel.postMessage('changed');
  }finally{busy=false}
}
function clearVault(){
  epoch++; key=vault=null;
  clearTimeout(timer);clearTimeout(toast);
  // A queued close event can run between removing the desk and reloading.
  const dialog=$('dialog');
  if(dialog)dialog.onclose=null;
  const editor=$('#edit');
  if(editor){editor.onsubmit=null;editor.replaceChildren()}
  document.body.replaceChildren();
}
function lock(){
  clearVault();
  location.reload();
}
function activity(){
  if(!key)return;
  if(deadline&&Date.now()>=deadline)return lock();
  clearTimeout(timer);
  deadline=Date.now()+vault.minutes*60000;
  timer=setTimeout(lock,vault.minutes*60000);
}
for(const e of ['pointerdown','keydown','input','scroll'])document.addEventListener(e,activity,true);
document.addEventListener('visibilitychange',()=>{if(key&&Date.now()>=deadline)lock()});
window.addEventListener('pagehide',clearVault);
window.addEventListener('pageshow',e=>{if(e.persisted)location.reload()});
$('#lock').onclick=lock;
function show(){
  $('#gate').reset(); $('#gate').hidden=true;
  $('#desk').hidden=$('#lock').hidden=false;
  activity();render();
}
$('#gate').onsubmit=async e=>{
  e.preventDefault();
  const pass=$('#password').value;
  if(!raw&&pass!==$('#repeat').value)return say('دو رمز یکسان نیستند');
  $('#enter').disabled=true;
  try{
    if(raw)[key,vault]=await decrypt(raw,pass);
    else{
      const salt=b64(random(16));
      await commit({items:[],minutes:5,list:false},await derive(pass,salt),salt);
    }
    show();
  }catch{say(raw?'رمز اشتباه است یا داده آسیب دیده':'ساخت گاوصندوق ممکن نشد')}
  finally{$('#enter').disabled=false;$('#gate').reset()}
};
$('#import').onclick=()=>$('#file').click();
$('#file').onchange=async e=>{
  const file=e.target.files[0]; e.target.value='';
  if(!file)return;
  const pass=$('#password').value;
  if(pass.length<14)return say('اول رمز پشتیبان را در کادر رمز اصلی بنویس');
  try{
    if(file.size>16*1024*1024)throw Error();
    const data=await file.text();
    const [k,state]=await decrypt(data,pass);
    if(raw)throw Error();
    await commit(state,k,JSON.parse(data).salt);
    show();
  }catch{say('رمز یا فایل معتبر نیست. بازیابی فقط در مرورگر خالی انجام می‌شود.')}finally{$('#gate').reset()}
};
async function init(){
  if(window.top!==window||!isSecureContext||!crypto.subtle)throw Error();
  db=await openDB();raw=await storage();
  $('#again').hidden=$('#hint').hidden=$('#import').hidden=!!raw;
  $('#title').textContent=raw?'ورود با رمز اصلی':'ساخت گاوصندوق خصوصی';
  $('#enter').textContent=raw?'باز کردن':'ساخت و ورود';
  $('#enter').disabled=false;
  $('#gate').reset();
  $('#password').focus();
}
init().catch(()=>say('به HTTPS یا localhost و فضای ذخیره‌سازی فعال نیاز داری'));
const presets=[
 ['OpenAI','platform.openai.com','https://platform.openai.com/api-keys'],
 ['Gemini','aistudio.google.com','https://aistudio.google.com/app/apikey'],
 ['Claude','console.anthropic.com','https://console.anthropic.com/settings/keys'],
 ['GitHub','github.com','https://github.com/settings/tokens'],
 ['Suno','suno.com','https://suno.com/account'],
 ['ElevenLabs','elevenlabs.io','https://elevenlabs.io/app/settings/api-keys']
];
function site(input){
  try{
    const u=new URL(/^https?:/i.test(input)?input:'https://'+input);
    if(u.protocol==='https:'&&!u.username&&!u.password&&!u.port&&/^[a-z0-9.-]+\.[a-z]{2,}$/i.test(u.hostname))return u;
  }catch{}
}
function badge(url,name,online){
  const node=make('span',{className:'logo',textContent:name.slice(0,2).toUpperCase()});
  const host=site(url)?.hostname;
  const brand=presets.findIndex(p=>p[1]===host);
  if(brand>=0){
    node.textContent='';
    node.classList.add('brand'+brand);
  }else if(online&&host){
    const img=make('img',{alt:'',referrerPolicy:'no-referrer'});
    img.onload=()=>node.replaceChildren(img);
    img.src=site(url).origin+'/favicon.ico';
  }
  return node;
}
async function copy(value){
  if(!key||Date.now()>=deadline)return lock();
  try{
    await navigator.clipboard.writeText(value);
    say('کپی شد');
    if(!navigator.permissions||await navigator.permissions.query({name:'clipboard-read'}).then(p=>p.state,()=>null)!=='granted')return;
    setTimeout(async()=>{
      try{
        if(document.hasFocus()&&await navigator.clipboard.readText()===value)await navigator.clipboard.writeText('');
      }catch{}
    },30000);
  }catch{say('دسترسی کلیپ‌بورد در مرورگر در دسترس نیست')}
}
const types=['API Key','Password','Account','Email','Token','Recovery Code','Client ID','Secret','سفارشی'];
const modal=$('dialog'), form=$('#edit');
function popup(title,...elements){
  form.replaceChildren(make('div',{className:'row'},make('h2',{},title),btn('×',()=>modal.close(),'بستن')),...elements);
  modal.append($('output'));
  if(!modal.open)modal.showModal();
}
modal.onclose=()=>{
  if(!modal.isConnected||modal.open)return;
  const out=$('output'),main=$('main');
  if(out&&main)main.append(out);
  form.onsubmit=null;form.replaceChildren();
};
const saveButton=()=>make('button',{type:'submit',className:'gold',textContent:'ذخیره'});
async function save(changes){
  try{
    await commit({...vault,...changes});
    modal.close(); activity(); render();
    return true;
  }catch{say('ذخیره نشد. فضای مرورگر و تب‌های دیگر را بررسی کن.');return false}
}
function editor(old,seed){
  const url=field(old?.url||seed?.[1]||''), name=field(old?.name||seed?.[0]||'');
  const account=field(old?.account||'شخصی'), group=field(old?.group||'عمومی');
  const manage=field(old?.manage||seed?.[2]||'','text',false);
  const expiry=field(old?.expiry||'','date',false),renew=field(old?.renew||'','date',false);
  const online=make('input',{type:'checkbox',checked:old?.online??false});
  const preview=make('div',{className:'row'});
  function logo(){
    const u=site(url.value);
    preview.replaceChildren(badge(url.value,name.value||'M',online.checked),u?.hostname||'آدرس سایت را وارد کن');
  }
  url.onchange=()=>{
    const host=site(url.value)?.hostname;
    const preset=presets.find(p=>p[1]===host);
    if(!name.value)name.value=preset?.[0]||host?.split('.')[0]||'';
    if(!old)manage.value=preset?.[2]||'';
    logo();
  };
  online.onchange=logo;logo();
  const rows=make('div');
  function add(f={type:'API Key',value:''}){
    const type=select(types,types.includes(f.type)?f.type:'سفارشی');
    const custom=field(types.includes(f.type)?'':f.type), val=field(f.value,'password');
    custom.placeholder='نام فیلد';val.placeholder='مقدار';
    type.ariaLabel='نوع';val.ariaLabel='مقدار محرمانه';
    type.onchange=()=>custom.hidden=custom.disabled=type.value!=='سفارشی';
    type.onchange();
    const row=make('div',{className:'row'},type,custom,val,btn('−',()=>row.remove(),'حذف فیلد'));
    rows.append(row);
  }
  (old?.fields||[undefined]).forEach(add);
  popup(old?'ویرایش حساب':'افزودن سرویس',label('آدرس سایت',url),
    label('دریافت خودکار لوگو از دامنهٔ سایت هنگام نمایش',online),preview,
    make('div',{className:'row'},label('نام سرویس',name),label('حساب',account)),
    label('نشانی مدیریت کلیدها یا اشتراک',manage),label('گروه',group),
    rows,btn('＋ افزودن فیلد',()=>add()),
    make('div',{className:'row'},label('انقضای کلید',expiry),label('تمدید اشتراک',renew)),saveButton());
  if(old)form.append(btn('حذف حساب',()=>{if(confirm('این حساب و همهٔ کلیدهایش حذف شوند؟'))save({items:vault.items.filter(i=>i!==old)})}));
  form.onsubmit=async e=>{
    e.preventDefault();
    const fields=Array.from(rows.children,r=>{
      const [t,c,v]=r.children;
      return {type:c.disabled?t.value:c.value.trim(),value:v.value};
    });
    if(!fields.length||fields.some(f=>!f.type)||new Set(fields.map(f=>f.type)).size!==fields.length)return say('حداقل یک فیلد با نام یکتا لازم است');
    const u=site(url.value),m=site(manage.value);
    if(!u||(manage.value&&!m))return say('نشانی معتبر HTTPS وارد کن');
    if(![name,account,group].every(x=>x.value.trim()))return say('نام، حساب و گروه را کامل کن');
    const item={id:old?.id||crypto.randomUUID(),name:name.value.trim(),url:u.href,account:account.value.trim(),
      manage:m?.href||'',online:online.checked,group:group.value.trim(),expiry:expiry.value,renew:renew.value,pin:old?.pin||false,fields};
    $('#q').value='';$('#filter').selectedIndex=0;
    await save({items:old?vault.items.map(i=>i===old?item:i):[item,...vault.items]});
  };
}
const all='همه', fav='ستاره‌دار', due='موعد نزدیک';
function warnings(i){
  const d=new Date();d.setHours(0,0,0,0);
  return [[i.expiry,'کلید'],[i.renew,'اشتراک']].filter(([date])=>date&&new Date(date+'T00:00:00')-d<=7*86400000)
    .map(([date,type])=>type+' · '+date).join(' / ');
}
let dragging;
function move(from,to){
  const items=vault.items.slice();
  if(from<0||to<0||to>=items.length||from===to)return;
  items.splice(to,0,items.splice(from,1)[0]);save({items});
}
function details(i){
  const accounts=vault.items.filter(x=>site(x.url).hostname===site(i.url).hostname);
  const switcher=make('select',{ariaLabel:'انتخاب حساب'},...accounts.map((x,n)=>new Option(x.account,n)));
  switcher.selectedIndex=accounts.indexOf(i);
  switcher.onchange=()=>details(accounts[switcher.selectedIndex]);
  const lines=i.fields.map(f=>make('div',{className:'row',dir:'ltr'},
    make('b',{className:'info'},f.type),make('code',{},'••••••••'),
    btn('⧉',()=>copy(f.value),'کپی '+f.type,'gold')));
  popup(i.name,switcher,...lines,btn('ویرایش حساب',()=>editor(i)),btn('افزودن حساب دیگر',()=>editor(null,[i.name,i.url,i.manage])));
}
function card(i,index){
  const box=make('article',{draggable:true});
  box.ondragstart=()=>dragging=index;
  box.ondragover=e=>e.preventDefault();
  box.ondrop=e=>{e.preventDefault();if(Number.isInteger(dragging))move(dragging,index)};
  box.ondragend=()=>dragging=null;
  const type=select(i.fields.map(f=>f.type));type.ariaLabel='انتخاب فیلد';
  const current=()=>i.fields[type.selectedIndex];
  const mask=make('code',{dir:'ltr'});
  const hide=()=>mask.textContent='••••••••••';
  hide();type.onchange=hide;
  const eye=btn('◉',()=>{if(mask.textContent==='••••••••••'){mask.textContent=current().value;setTimeout(hide,8000)}else hide()},'نمایش موقت');
  eye.onblur=hide;
  const pin=btn(i.pin?'★':'☆',()=>save({items:vault.items.map(x=>x===i?{...i,pin:!i.pin}:x)}),'سنجاق','star');
  const link=(href,title)=>make('a',{href,target:'_blank',rel:'noopener noreferrer',title:site(href).hostname},title+' ↗');
  box.append(make('div',{className:'row',dir:'ltr'},badge(i.url,i.name,i.online),
    make('div',{className:'info'},btn(i.name,()=>details(i),'جزئیات حساب','name'),make('small',{},site(i.url).hostname),make('small',{dir:'auto'},i.account+' · '+i.group)),pin,btn('•••',()=>editor(i),'ویرایش')),
    make('div',{className:'row',dir:'ltr'},type,mask,eye,btn('⧉',()=>copy(current().value),'کپی','gold')),
    make('footer',{},link(i.manage||i.url,i.manage?'مدیریت کلیدها':'ورود به سایت'),
      btn('＋',()=>editor(null,[i.name,i.url,i.manage]),'حساب دیگر'),btn('↑',()=>move(index,index-1),'جلوتر'),btn('↓',()=>move(index,index+1),'عقب‌تر')));
  if(warnings(i))box.append(make('mark',{},warnings(i)));
  if(site(i.url).hostname==='platform.openai.com'&&i.fields.some(f=>f.type==='API Key'))box.append(btn('مجوز تحلیل صوت',()=>grant()));
  return box;
}
function render(){
  const items=vault.items, filter=$('#filter'), prev=filter.value;
  const choices=[all,fav,due,...new Set(items.map(i=>'گروه · '+i.group))];
  filter.replaceChildren(...choices.map(x=>new Option(x,x)));
  if(choices.includes(prev))filter.value=prev;
  $('#view').textContent=vault.list?'کارتی':'فهرستی';
  $('#status').textContent=items.length+' حساب  ·  '+items.filter(warnings).length+' موعد نزدیک یا گذشته';
  $('#pins').replaceChildren(...items.filter(i=>i.pin).map(i=>btn(i.name+' · '+i.account+' ⧉ '+i.fields[0].type,()=>copy(i.fields[0].value))));
  const cards=$('#cards');cards.replaceChildren();cards.className=vault.list?'list':'';
  const q=$('#q').value.toLowerCase().trim();
  items.forEach((i,n)=>{
    if(![i.name,site(i.url).hostname,i.account,i.group,...i.fields.map(f=>f.type)].join(' ').toLowerCase().includes(q))return;
    if(filter.value===all||(filter.value===fav&&i.pin)||(filter.value===due&&warnings(i))||filter.value==='گروه · '+i.group)cards.append(card(i,n));
  });
  if(!items.length){
    cards.append(make('p',{},'برای شروع یک سرویس انتخاب کن یا «افزودن» را بزن.'));
    for(const p of presets)cards.append(btn('＋  '+p[0],()=>editor(null,p),p[0],'seed'));
  }else if(!cards.children.length)cards.append('موردی پیدا نشد');
  if(items.length&&!q&&filter.value===all)for(const p of presets)if(!items.some(x=>site(x.url).hostname===p[1]))cards.append(btn('＋  '+p[0],()=>editor(null,p),p[0],'seed'));
}
$('#q').oninput=$('#filter').onchange=render;
$('#view').onclick=()=>save({list:!vault.list});
$('#add').onclick=()=>editor();
document.addEventListener('keydown',e=>{
  if(key&&e.ctrlKey&&e.code==='KeyK'&&!modal.open){e.preventDefault();$('#q').focus()}
});
async function permission(body){
  try{
    const r=await fetch('/api/v1/miladpass/audio',{method:'POST',redirect:'error',headers:{'content-type':'application/json','x-miladpass':'audio'},body:JSON.stringify(body)});
    if(!r.ok)throw Error();
    modal.close();say(body.revoke?'مجوز لغو شد':'مجوز یک‌بارمصرف برای ۵ دقیقه ثبت شد');
  }catch{say('مجوز صادر یا تغییر نکرد. نشست مالک و سیاست تحلیل صوت را بررسی کن.')}
}
function grant(){
  const project=field();
  popup('مجوز یک‌بارمصرف',make('p',{},'فقط شناسهٔ پروژه و اجازهٔ یک تحلیل صوت Astra به میزبان خصوصی ارسال می‌شود. کلید گاوصندوق ارسال نمی‌شود. مجوز تا ۵ دقیقه برای کلید صوت از پیش تنظیم‌شده روی میزبان معتبر است. قفل صفحه مجوز را لغو نمی‌کند. تأیید ارسال و هزینه در پنل صوت جداست.'),
    label('شناسهٔ پروژه',project),make('button',{className:'gold',textContent:'اجازه می‌دهم'}));
  form.onsubmit=e=>{
    e.preventDefault();
    permission({project:project.value,scope:'music.audio.analysis'});
  };
}
function backup(){
  const href=URL.createObjectURL(new Blob([raw],{type:'application/json'}));
  make('a',{href,download:'MiladPass-'+Date.now()+'.json'}).click();
  setTimeout(()=>URL.revokeObjectURL(href),5000);
}
$('#tools').onclick=()=>{
  const duration=select(['1','3','5','10','15'],String(vault.minutes));
  popup('تنظیمات',label('قفل خودکار پس از چند دقیقه؟',duration),saveButton(),
    btn('دانلود پشتیبان رمزدار',backup),btn('لغو مجوز صوت',()=>permission({revoke:true})),
    make('p',{},'داده‌ها فقط در همین مرورگر و نشانی هستند. برای انتقال، در مرورگر خالی رمز اصلی را وارد کن و فایل پشتیبان را بازگردان. پاک‌سازی کلیپ‌بورد پس از ۳۰ ثانیه فقط با مجوز خواندن و فعال بودن همین صفحه انجام می‌شود.'));
  form.onsubmit=e=>{e.preventDefault();save({minutes:Number(duration.value)})};
};
})();
