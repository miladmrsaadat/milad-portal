'use strict';
(()=>{
  const $=id=>document.getElementById(id);
  const label={owner:'میلاد',mani:'مانی',kami:'کامی',sara:'سارا',manouch:'مَنوچ',gp:'جی‌پی'};
  const clock=new Intl.DateTimeFormat('fa-IR',{timeZone:'Asia/Tehran',month:'short',day:'numeric',hour:'2-digit',minute:'2-digit'});
  let rows=[],agents=[],task=new URLSearchParams(location.search).get('task')||'',reply=null,busy=false,stamp='',fetching=false,attempt=null;
  function el(tag,text) {
    const node=document.createElement(tag);
    if(text!==undefined)node.textContent=text;
    return node;
  }
  function button(text,click) {
    const node=el('button',text);node.type='button';node.onclick=click;return node;
  }
  async function api(body,key) {
    const headers={'X-Team-Chat':'1','Content-Type':'application/json'};
    if(key)headers['Idempotency-Key']=key;
    const res=await fetch('/api/v1/team-chat',{method:body?'POST':'GET',headers,
      body:JSON.stringify(body),cache:'no-store',signal:AbortSignal.timeout(10000)});
    if(!res.ok)throw Object.assign(new Error(),{status:res.status});
    return res.json();
  }
  function error(e) {
    return ({401:'نشست معتبر نیست. از پورتال دوباره وارد شو.',409:'گیرنده یا شناسهٔ درخواست تغییر کرده. اتصال را بررسی کن.',423:'ارسال فعلاً متوقف است.',507:'فضای پیام‌ها پر است.'})[e.status]||'ارتباط برقرار نشد. دوباره تلاش کن.';
  }
  function controls() {
    $('send').disabled=busy||!task||!agents.includes($('to').value);
    $('to').disabled=busy||!!reply||!agents.length;
    $('text').disabled=busy||!task;
    $('send').textContent=busy?'در حال ارسال…':'ارسال پیام';
  }
  function choose(id,parent=null) {
    if(busy)return;
    if(task!==id && $('text').value.trim() && !confirm('متن ارسال‌نشده کنار گذاشته شود؟'))return;
    if(task!==id)$('text').value='';
    task=id;reply=parent;
    $('reply').replaceChildren();
    if(reply) {
      $('to').value=parent.from;
      $('reply').append(button('لغو',()=>choose(id)),document.createTextNode('پاسخ به '+parent.text));
    }
    $('topic').textContent=id||'همهٔ پیام‌ها';
    draw(true);if(id)$('text').focus();
  }
  function draw(jump=false) {
    const feed=$('feed'),atEnd=feed.scrollHeight-feed.clientHeight-feed.scrollTop<50;
    const oldTop=feed.scrollTop;
    const ids=[...new Set(['',...rows.map(m=>m.task).reverse(),task])];
    $('tasks').replaceChildren(...ids.map(id=>{
      const unread=rows.filter(m=>(!id||m.task===id)&&m.to==='owner'&&!m.received).length;
      const b=button((id||'همهٔ پیام‌ها')+(unread?' • '+unread:''),()=>choose(id));
      b.setAttribute('aria-pressed',String(id===task));return b;
    }));
    const messages=rows.filter(m=>!task||m.task===task);
    const lookup=new Map(rows.map(m=>[m.id,m]));
    feed.replaceChildren();
    if(!messages.length){
      const empty=el('p',!agents.length?'هنوز ایجنتی به ابزار محلی وصل نشده. اتصال‌های Muse جدا هستند.':
        task?'اولین پیام این تسک را بنویس.':'برای شروع، شناسهٔ تسک را وارد کن.');
      empty.id='empty';feed.append(empty);
    }
    for(const m of messages){
      const a=el('article'),by=el('div'),footer=el('footer');
      if(m.from==='owner')a.className='mine';
      by.className='by';
      by.append(el('b',label[m.from]+' ← '+label[m.to]),el('time',clock.format(new Date(m.sent))));
      if(!task)by.append(button(m.task,()=>choose(m.task)));
      a.append(by);
      if(m.replyTo)a.append(el('small','↳ '+(lookup.get(m.replyTo)?.text||'').slice(0,65)));
      const p=el('p',m.text);p.dir='auto';a.append(p);
      footer.textContent=m.received?'دریافت شد · '+clock.format(new Date(m.received)):'ثبت شد · منتظر رسید';
      if(m.received)footer.className='ok';
      if(m.to==='owner'){
        if(!m.received)footer.append(button('تأیید دریافت',async()=>{
          try{await api({action:'ack',id:m.id});$('alert').textContent='';await refresh(true);}
          catch(e){$('alert').textContent=error(e);}
        }));
        if(agents.includes(m.from))footer.append(button('پاسخ',()=>choose(m.task,m)));
      }
      a.append(footer);feed.append(a);
    }
    feed.scrollTop=jump||atEnd?feed.scrollHeight:oldTop;
    controls();
  }
  let pending=false;
  async function refresh(force=false) {
    if(fetching){pending=pending||force;return;}
    fetching=true;
    try{
      const data=await api();
      const next=JSON.stringify(data);
      if(stamp!==next){
        const wasFirst=!stamp;
        for(const a of data.roster||[]) label[a.id]=a.name;
        $('topic').textContent=task||'همهٔ پیام‌ها';
        rows=data.messages;agents=data.enabled;stamp=next;
        const old=reply?.from||$('to').value;
        $('to').replaceChildren(...agents.map(n=>new Option(label[n],n)));
        if(!agents.length)$('to').append(new Option('بدون اتصال',''));
        if(agents.includes(old)||reply)$('to').value=old;
        draw(wasFirst);
      }
      $('status').textContent='پورتال خصوصی · '+agents.length+' اتصال پیکربندی‌شده';
      $('status').dataset.warn='no';
    }catch(e){
      $('status').textContent=error(e);$('status').dataset.warn='yes';
      if(e.status===401){rows=[];agents=[];stamp='';reply=null;$('reply').replaceChildren();$('to').replaceChildren();draw();}
    }finally{fetching=false;if(pending){pending=false;refresh();}}
  }
  $('start').onsubmit=e=>{e.preventDefault();choose($('task').value);};
  $('refresh').onclick=()=>refresh(true);
  $('to').onchange=controls;
  $('compose').onsubmit=async e=>{
    e.preventDefault();
    if($('send').disabled||!$('text').value.trim())return;
    const body={action:'send',to:$('to').value,task,text:$('text').value,replyTo:reply?.id||null};
    const signature=JSON.stringify(body);
    if(attempt?.signature!==signature)attempt={signature,key:crypto.randomUUID()};
    busy=true;controls();$('alert').textContent='';
    try{
      await api(body,attempt.key);
      attempt=null;$('text').value='';busy=false;choose(task);await refresh(true);
    }catch(err){$('alert').textContent=error(err);}
    finally{busy=false;controls();}
  };
  refresh();setInterval(()=>{if(!document.hidden)refresh();},5000);
  window.addEventListener('online',()=>refresh(true));
  document.addEventListener('visibilitychange',()=>{if(!document.hidden)refresh(true);});
})();
