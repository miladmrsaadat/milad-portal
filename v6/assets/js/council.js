'use strict';
(()=>{
 const $=id=>document.getElementById(id);
 const states={queued:'در صف',accepted:'پذیرفته شد',working:'در حال اجرا',blocked:'دارای مانع',review:'تأیید میلاد',done:'انجام شد'};
 const kinds={idea:'ایده',opinion:'نظر',critique:'نقد',report:'گزارش',decision:'تصمیم',reply:'پاسخ',agree:'توافق',differ:'اختلاف'};
 const palette=['#93a9ff','#ef9bda','#6cf1df','#f7b772','#bfabff','#85d7ff','#ff9dad','#c6e88a'];
 const format=n=>n.toLocaleString('fa-IR');
 const clock=new Intl.DateTimeFormat('fa-IR',{timeZone:'Asia/Tehran',month:'short',day:'numeric',hour:'2-digit',minute:'2-digit'});
 let data={agents:[],tasks:[],posts:[]},desk='',active='',filter='',compare=[],reply=null,mode,busy=false,request=0,previous='',attempt;
 const name=id=>id==='owner'?'میلاد':data.agents.find(a=>a.id===id)?.name||id;
 const kind=p=>p.type==='opinion'&&p.text.startsWith('توافق · ')?'agree':p.type==='critique'&&p.text.startsWith('اختلاف · ')?'differ':p.type;
 const posts=()=>data.posts.filter(p=>p.task===active);
 const el=(tag,text,cls)=>{const n=document.createElement(tag);if(text!=null)n.textContent=text;if(cls)n.className=cls;return n;};
 function button(text,click,pressed){
   const n=el('button',text);n.type='button';n.onclick=click;
   if(pressed!==undefined)n.setAttribute('aria-pressed',String(pressed));return n;
 }
 const options=(id,obj)=>Object.entries(obj).forEach(([key,text])=>$(id).add(new Option(text,key)));
 options('type',kinds);options('state',states);options('status',states);
 let page=0;
 const main=document.querySelector('main');
 function pane(id){
   main.dataset.pane=id;
   document.querySelectorAll('#panes button').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.pane===id)));
 }
 document.querySelectorAll('#panes button').forEach(b=>b.onclick=()=>pane(b.dataset.pane));
 $('focus').onclick=()=>{
   pane('chat');$('focus').setAttribute('aria-pressed',String(main.classList.toggle('focus')));
 };
 function art(a){
   const n=el('span',null,'medal');
   if(a.id==='sara'){
     const img=el('img');img.src='assets/media/sara-night.webp';img.alt='';n.append(img);
   }else if(!a.id){
     n.innerHTML='<svg viewBox="0 0 80 80" fill="none" stroke="currentColor" aria-hidden="true"><ellipse cx="40" cy="42" rx="29" ry="15" fill="#17283c"/><ellipse cx="40" cy="42" rx="21" ry="9"/><circle cx="40" cy="21" r="3"/><circle cx="40" cy="63" r="3"/><circle cx="17" cy="26" r="3"/><circle cx="63" cy="26" r="3"/><circle cx="17" cy="58" r="3"/><circle cx="63" cy="58" r="3"/></svg>';
   }else n.textContent=a.id.slice(0,2).toUpperCase();
   return n;
 }
 const capacity=()=>innerWidth<=1040?2:innerHeight>innerWidth?7:6;
 $('prev').onclick=()=>{page--;rooms();};
 $('next').onclick=()=>{page++;rooms();};
 window.addEventListener('resize',rooms);
 function rooms(){
   const size=capacity(),pages=Math.max(1,Math.ceil(data.agents.length/size));
   page=Math.min(pages-1,Math.max(page,0));
   $('prev').disabled=page===0;$('next').disabled=page===pages-1;
   $('page').textContent=format(page+1)+' از '+format(pages);
   const agents=[{id:'',name:'اتاق کنفرانس',role:'همهٔ همکاران'},...data.agents.slice(page*size,(page+1)*size)];
   $('desks').replaceChildren(...agents.map((a,i)=>{
     const b=button('',()=>{choose(a.id,'');pane('queue');},desk===a.id);b.className='desk';b.style.setProperty('--tone',palette[i%palette.length]);
     const row=el('div',null,'row spread'),count=data.tasks.filter(t=>(!a.id||a.id===t.owner)&&t.status!=='done').length;
     row.append(el('strong',a.name),el('span',format(count)+' باز','badge'));
     const role=el('small',a.role);role.title=a.role;
     b.title=a.name+' · '+a.role;
     b.append(art(a),row,role,el('small',a.id?(a.configured?'کلید تنظیم شده':'بدون اتصال'):'نمای کل تیم'));return b;
   }));
   $('review').textContent='کارهای نیازمند تأیید میلاد · '+format(data.tasks.filter(t=>t.status==='review').length);
   $('kami').disabled=!data.agents.some(a=>a.id==='kami');
 }
 function listed(){
   const query=$('search').value.toLowerCase().trim();
   return data.tasks.filter(t=>(!desk||t.owner===desk)&&(!$('state').value||t.status===$('state').value)&&
     (t.title+' '+t.id+' '+(t.projectTitle||'')+' '+(t.projectId||'')).toLowerCase().includes(query)).reverse();
 }
 function list(){
   $('deskName').textContent=desk?'میز '+name(desk):'کارهای تیم';
   const entries=listed().map(t=>{
     const b=button('',()=>{choose(desk,t.id);pane('chat');},active===t.id);
     b.append(el('small',t.projectTitle||'مشترک · نیازمند تطبیق'),el('small',t.id),el('b',t.title),el('small',name(t.owner)+' · '+states[t.status]));return b;
   });
   $('list').replaceChildren(...entries.length?entries:[el('p','کاری با این مشخصات نیست.','empty')]);
 }
 function choose(id,task){
   if(busy)return;
   if((id!==desk||task!==active)&&$('text').value.trim()&&!confirm('متن ارسال‌نشده کنار گذاشته شود؟'))return;
   if(id!==desk||!task){$('search').value='';$('state').value='';}
   desk=id;active=task||listed()[0]?.id||'';
   $('text').value='';compare=[];filter='';target(null);rooms();list();discussion(true);
 }
 function target(p){
   reply=p;$('reply').replaceChildren();
   if(p){
     $('type').value='reply';$('reply').append(button('لغو',()=>target(null)),document.createTextNode(' '+name(p.from)+' · '+p.text.slice(0,50)));
     $('text').focus();
   }else $('type').value='idea';
 }
 function entry(p,actions){
   const a=el('article'),row=el('div',null,'row');a.dataset.type=p.type;
   row.append(el('b',name(p.from)),el('span',kinds[kind(p)]||p.type,'badge'));
   if(Number.isFinite(Date.parse(p.at)))row.append(el('time',clock.format(new Date(p.at))));
   const text=el('p',p.text);text.dir='auto';a.append(row,text);
   if(actions){
     const tools=el('div',null,'row'),r=button('پاسخ',()=>target(p));
     const c=button('مقایسه',()=>{
       compare=compare.includes(p.id)?compare.filter(id=>id!==p.id):[...compare.slice(-1),p.id];
       discussion(false);
       if(compare.length===2)$('compareBtn').click();
     },compare.includes(p.id));
     r.className=c.className='tiny';tools.append(r,c);a.append(tools);
   }return a;
 }
 function discussion(jump=false){
   const t=data.tasks.find(a=>a.id===active),all=posts();
   $('privateLink').href='/team-chat.html'+(t?'?task='+encodeURIComponent(t.id):'');
   $('topic').textContent=t?.title||'اتاق کنفرانس';
   $('meta').textContent=t?t.id+' · مسئول '+name(t.owner):'برای شروع گفتگو یک کار بساز یا انتخاب کن.';
   $('edit').disabled=!t;
   const card=$('fileCard');card.replaceChildren();
   if(t){
     card.append(el('b',t.projectTitle||'مشترک · نیازمند تطبیق'));
     for(const [label,value] of [
       ['شناسهٔ پروژه',t.projectId],['اولویت',t.priority],['مجری',name(t.executorId)],['قدم بعد',t.nextAction],
       ['وابستگی',t.dependencies],['شخصیت و مرجع',t.characters],['صورت‌جلسه',t.minutes],
       ['آخرین گزارش',all.filter(p=>p.type==='report').at(-1)?.text],['نسخهٔ فایل',t.fileVersion],
       ['تأیید',name(t.approvedBy)]]){
       if(value)card.append(el('small',label+' · '+value));
     }
     for(const [label,url] of [['باز کردن مرجع',t.reference],['باز کردن تحویل',t.artifactLink]]){
       if(!url||!URL.canParse(url)||new URL(url).protocol!=='https:')continue;
       const link=el('a',label);link.target='_blank';link.href=url;link.rel='noopener noreferrer';card.append(link);
     }
     const history=el('details');history.append(el('summary','سابقه · '+format(t.revision)));
     for(const item of [...t.audit].reverse()){
       history.append(el('small',[name(item.actor||item.by),item.action,item.version?.title,item.version?.nextAction,
        item.status,clock.format(new Date(item.at))].filter(Boolean).join(' · ')));
       if(item.receiptId)history.append(el('code',item.receiptId));
     }
     card.append(history);
     for(const [title,value] of [['شناسهٔ پیگیری',t.correlationId],['رسید',t.receiptId],['SHA-256',t.artifactSha]])
       if(value)card.append(el('small',title),el('code',value));
   }
   $('status').hidden=$('post').hidden=$('filters').hidden=!t;
   $('decide').disabled=!t;
   if(t)$('status').value=t.status;
   $('filters').replaceChildren(...Object.entries({'':'همه',...kinds}).map(([v,k])=>button(k,()=>{filter=v;discussion(true);},filter===v)));
   const feed=$('feed'),y=feed.scrollTop,bottom=feed.scrollHeight-feed.clientHeight-y<40;
   const nodes=all.filter(p=>!filter||kind(p)===filter).map(p=>entry(p,true));
   feed.replaceChildren(...nodes.length?nodes:[el('p',!t?'نظرها و نقدهای هر کار در همین بخش دیده می‌شوند.':'هنوز پیامی در این بخش ثبت نشده.','empty')]);
   feed.scrollTop=jump||bottom?feed.scrollHeight:y;
   const decisions=all.filter(p=>p.type==='decision').reverse().concat(all.filter(p=>['agree','differ'].includes(kind(p))).reverse());
   $('minutes').replaceChildren(...decisions.length?decisions.map(p=>entry(p,false)):[el('p','هنوز تصمیمی ثبت نشده.','empty')]);
   $('metrics').replaceChildren(...[['پیام',all.length],['مشارکت‌کننده',new Set(all.map(p=>p.from)).size],['نقد',all.filter(p=>p.type==='critique').length]].map(([k,n])=>el('span',format(n)+' '+k)));
   $('compareBtn').disabled=compare.length!==2;
 }
 $('compareBtn').onclick=()=>{$('pair').replaceChildren(...posts().filter(p=>compare.includes(p.id)).map(p=>entry(p,false)));$('compare').showModal();};
 $('decide').onclick=()=>{pane('chat');target(null);$('type').value='decision';$('text').focus();};
 $('review').onclick=()=>{pane('queue');
   if(busy||($('text').value.trim()&&!confirm('متن ارسال‌نشده کنار گذاشته شود؟')))return;
   $('search').value='';$('state').value='review';desk='';$('text').value='';target(null);compare=[];filter='';
   active=listed()[0]?.id||'';rooms();list();discussion(true);
 };
 $('kami').onclick=()=>{pane('queue');choose('kami','');$('desks').querySelector('[aria-pressed=true]')?.scrollIntoView({block:'nearest'});};
 $('search').oninput=$('state').onchange=list;
 const taskFields=['projectId','executorId','priority','dependencies','characters','reference','nextAction',
     'minutes','artifactSha','artifactLink','fileVersion'];
 const field=k=>$(k==='minutes'?'minutesInput':k);
 const projectOptions=()=> (data.projects||[]).map(p=>new Option(p.title+' · '+p.id,p.id));
 const agentOptions=()=>data.agents.map(a=>new Option(a.name,a.id));
 let editing;
 function editor(agent,t=null){
   mode=agent?'agent':'task';$('create').reset();$('problem').textContent='';
   $('editorTitle').textContent=agent?'افزودن عضو':'کار تازه';
   $('identity').pattern=agent?'[a-z][a-z0-9_]{0,31}':'[A-Za-z0-9][A-Za-z0-9._:\\-]{0,63}';
   $('identity').placeholder=agent?'codex':'TEAM-01';
   $('titleLabel').firstChild.textContent=agent?'نام':'عنوان';
   $('title').maxLength=agent?60:240;
   $('ownerLabel').hidden=agent;$('roleLabel').hidden=!agent;$('role').required=agent;
   $('owner').replaceChildren(...data.agents.map(a=>new Option(a.name,a.id)));
   if(desk)$('owner').value=desk;
   $('notice').textContent=agent?'شناسه را با حرف کوچک انگلیسی شروع کن. اتصال ابزار این عضو به کلید مستقل سرور نیاز دارد.':'ثبت این کار به معنای دریافت یا اجرای آن توسط مسئول نیست.';
   editing=t;
   $('taskFields').hidden=agent;
   $('identity').readOnly=!!t;
   $('projectId').replaceChildren(new Option('مشترک با تمام اعضا · بدون تطبیق',''),...projectOptions());
   $('executorId').replaceChildren(new Option('تعیین نشده',''),...agentOptions());
   $('projectId').disabled=!!t?.projectId;
   if(t){
     mode='edit';$('editorTitle').textContent='ویرایش · '+t.id;
     $('identity').value=t.id;$('title').value=t.title;$('owner').value=t.owner;
     taskFields.forEach(k=>field(k).value=t[k]||'');
   }
   $('editor').showModal();
 }
 $('edit').onclick=()=>editor(false,data.tasks.find(t=>t.id===active));
 function grants(){
   $('grants').replaceChildren(...(data.grants||[]).map(g=>{
     const row=el('div');
     const expired=Date.parse(g.expiresAt)<=Date.now();
     row.append(el('small',name(g.actor)+' · '+g.projectId+' · '+(g.revokedAt?'لغو شد':expired?'پایان یافت':clock.format(new Date(g.expiresAt)))));
     if(!g.revokedAt&&!expired)row.append(button('لغو مجوز',async()=>{
       if(await run({action:'revoke',projectId:g.projectId,agentId:g.actor}))grants();
     }));
     return row;
   }));
 }
 $('access').onclick=()=>{
   $('grantError').textContent='';
   $('grantProject').replaceChildren(...projectOptions());$('grantAgent').replaceChildren(...agentOptions());
   grants();$('permissions').showModal();
 };
 $('grantForm').onsubmit=async e=>{
   e.preventDefault();
   const input={action:'grant',projectId:$('grantProject').value,agentId:$('grantAgent').value,
     expiresAt:new Date(Date.now()+Number($('ttl').value)*60000).toISOString()};
   if(await run(input))grants();
 };
 $('new').onclick=()=>editor(false);$('add').onclick=()=>editor(true);
 document.querySelectorAll('[data-close]').forEach(b=>b.onclick=()=>b.closest('dialog').close());
 function apply(d){
   data=d;previous=JSON.stringify(d);
   if(!active&&listed().length)active=listed()[0].id;
   rooms();list();discussion();
 }
 async function run(body){
   if(busy)return false;
   const ticket=++request;
   const headers={'X-Council':'1','Content-Type':'application/json'};
   const encoded=JSON.stringify(body);
   if(body){
     if(attempt?.encoded!==encoded)attempt={encoded,key:crypto.randomUUID()};
     headers['Idempotency-Key']=attempt.key;busy=true;
     document.querySelectorAll('form button,form input,form textarea,form select,#status').forEach(n=>n.disabled=true);
   }
   try{
     const res=await fetch('/api/v1/council',{method:body?'POST':'GET',headers,body:encoded,cache:'no-store',signal:AbortSignal.timeout(15000)});
     if(ticket!==request)return;
     if(!res.ok)throw Object.assign(new Error(),{status:res.status});
     const d=await res.json();if(ticket!==request)return;
     if(body||previous!==JSON.stringify(d))apply(d);
     if(body){attempt=null;$('error').textContent='';}
     $('sync').textContent='آخرین بررسی · '+clock.format(new Date());return true;
   }catch(e){
     if(ticket!==request)return;
     const msg=({401:'از پورتال دوباره وارد شو.',403:'دسترسی به اتاق مجاز نیست.',409:'شناسه یا وضعیت تکراری است.',422:'شناسه، متن و مسئول را بررسی کن.',423:'ثبت موقتاً متوقف است.'})[e.status]||'اتصال به اتاق برقرار نشد. دوباره تلاش کن.';
     if(body)$($('permissions').open?'grantError':$('editor').open?'problem':'error').textContent=msg;
     $('sync').textContent=msg;
     if(e.status===401||e.status===403){active=desk='';target(null);compare=[];$('permissions').close();$('grants').replaceChildren();$('compare').close();$('pair').replaceChildren();$('editor').close();apply({agents:[],tasks:[],posts:[]});}
     return false;
   }finally{if(body){busy=false;document.querySelectorAll('form button,form input,form textarea,form select,#status').forEach(n=>n.disabled=false);}}
 }
 $('create').onsubmit=async e=>{
   e.preventDefault();if($('text').value.trim()&&!confirm('پس از ثبت، پیش‌نویس قبلی کنار گذاشته شود؟'))return;
   const id=$('identity').value.trim(),title=$('title').value.trim(),owner=$('owner').value;
   const details=Object.fromEntries(taskFields.map(k=>[k,field(k).value.trim()]));
   const target=editing?{task:id,revision:String(editing.revision)}:{id};
   if(await run(mode==='agent'?{action:mode,id,name:title,role:$('role').value.trim()}:{action:mode,...target,title,owner,...details})){
     $('editor').close();$('text').value='';$('state').value=$('search').value='';choose(mode==='agent'?id:owner,mode==='agent'?'':id);
   }
 };
 $('post').onsubmit=async e=>{
   e.preventDefault();const text=$('text').value.trim();if(!active||!text)return;
   const prefix=reply?'↳ '+name(reply.from)+' «'+reply.text.slice(0,60)+'»\n':'';
   const selected=$('type').value;
   const type=selected==='agree'?'opinion':selected==='differ'?'critique':selected;
   const heading=selected!==type?kinds[selected]+' · ':'';
   if(await run({action:'post',task:active,type,text:heading+prefix+text,...(reply?{replyTo:reply.id}:{})})){
     $('text').value='';target(null);filter='';discussion(true);
   }
 };
 $('status').onchange=async()=>{if(!await run({action:'status',task:active,status:$('status').value,revision:String(data.tasks.find(t=>t.id===active)?.revision)}))discussion();};
 $('loadMeeting').onclick=()=>$('meeting').click();
 $('meeting').onchange=async e=>{
   const file=e.target.files[0];e.target.value='';
   if(!file||busy)return;
   try{
     if(file.size>100000)throw Error();
     const rows=JSON.parse(await file.text());
     if(Array.isArray(rows))for(const r of rows)if(Array.isArray(r)&&r[2]==='jb')r[2]='gp';
     if(!Array.isArray(rows)||!rows.length||rows.length>30||!rows.every(r=>Array.isArray(r)&&r.length===5&&
       r.every(x=>typeof x==='string'&&x.trim())&&/^[A-Za-z0-9][A-Za-z0-9._:-]{0,63}$/.test(r[0])&&r[1].length<=240&&
       data.agents.some(a=>a.id===r[2])&&['queued','working','review','blocked'].includes(r[3])&&r[4].length<=2000)
       ||new Set(rows.map(r=>r[0])).size!==rows.length)throw Error();
     if(!confirm('ورود '+format(rows.length)+' موضوع در اتاق مشترک تیم؟ موارد موجود بازنویسی نمی‌شوند.'))return;
     for(const [id,title,owner,status,text] of rows){
       const old=data.tasks.find(t=>t.id===id);
       if(old&&(old.title!==title||old.owner!==owner))throw Error();
       if(!old&&!await run({action:'task',id,title,owner}))return;
       if(!data.posts.some(p=>p.task===id)&&!await run({action:'post',task:id,type:'idea',text}))return;
       if(data.tasks.find(t=>t.id===id).status==='queued'&&status!=='queued'&&!await run({action:'status',task:id,status}))return;
     }
     $('sync').textContent='دستور جلسه وارد شد';
   }catch{$('error').textContent='قالب یا شناسهٔ دستور جلسه را بررسی کن.';}
 };
 $('refresh').onclick=()=>run();window.addEventListener('online',()=>run());
 run();setInterval(()=>{if(!document.hidden&&!busy)run();},10000);
})();
