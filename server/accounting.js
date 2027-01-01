'use strict';
const fs = require('node:fs');
const path = require('node:path');
const {createHash, randomUUID} = require('node:crypto');
const {spawn} = require('node:child_process');
const CATEGORIES = ['shopping','subscription','groceries','restaurant','allowance','transport','housing','health','education','utilities','fees','other_expense','income','refund','internal','card_transfer','cash','debt','unknown'];
const EXPENSE = new Set(CATEGORIES.slice(0,12));
const normalize = v => String(v ?? '').normalize('NFKC').replace(/[۰-۹]/g,c=>String('۰۱۲۳۴۵۶۷۸۹'.indexOf(c))).replace(/[٠-٩]/g,c=>String('٠١٢٣٤٥٦٧٨٩'.indexOf(c))).replace(/[يى]/g,'ی').replace(/ك/g,'ک').replace(/‌/g,' ').replace(/\s+/g,' ').trim().toLowerCase();
const hash = b => createHash('sha256').update(b).digest('hex');
const validDate = d => /^\d{4}-\d{2}-\d{2}$/.test(d||'') && Number.isFinite(Date.parse(d)) && new Date(d).toISOString().slice(0,10)===d;
const friday = d => validDate(d)&&new Date(d).getUTCDay()===5;
const weekEnd = start => new Date(Date.parse(start)+7*86400000).toISOString().slice(0,10);
const blank = () => ({revision:0, sources:[], rows:[], rules:[], budgets:[], subscriptions:[], audit:[], closed:[]});
function classify(row,rules) {
  const name=normalize(row.recipient), desc=normalize(row.description);
  const matched=rules.filter(r=>r.field==='recipient'?name===normalize(r.match):desc.includes(normalize(r.match)));
  const categories=[...new Set(matched.map(r=>r.category))];
  if(categories.length>1)return {category:'unknown', reason:'تعارض قواعد'};
  if(categories.length===1 && directionOK(categories[0],row))return {category:categories[0],reason:'قاعدهٔ تعریف‌شده توسط مالک'};
  if(row.direction==='in')return {category:'unknown',reason:'واریز لزوماً درآمد نیست'};
  for(const [category,re] of [['allowance',/پول توجیبی|پول تو جیبی/],['subscription',/اشتراک|subscription/],['groceries',/سوپرمارکت|سوپر مارکت|میوه فروشی|مواد غذایی/],['restaurant',/رستوران|فست فود|کافه/],['fees',/کارمزد/],['transport',/تاکسی|اسنپ سفر/],['cash',/خودپرداز|برداشت نقدی/],['card_transfer',/کارت به کارت|کارت‌به‌کارت|انتقال|پایا|ساتنا/],['shopping',/فروشگاه|خرید/]]) {
    if(re.test(desc))return {category, reason:'پیشنهاد از شرح؛ نیازمند تأیید'};
  }
  return {category:'unknown',reason:'شواهد کافی نیست'};
}
function directionOK(c,r){return !(EXPENSE.has(c)&&r.direction!=='out') && !(['income','refund'].includes(c)&&r.direction!=='in');}
const unresolved=r=>r.status!=='approved'||['unknown','card_transfer','cash','debt'].includes(r.category);
function totals(rows) {
 const out={income:0,expense:0,refund:0,internalIn:0,internalOut:0,unresolvedIn:0,unresolvedOut:0,bankIn:0,bankOut:0,categories:{}};
 for(const r of rows){const a=r.amount;out[r.direction==='in'?'bankIn':'bankOut']+=a;
  if(unresolved(r)){out[r.direction==='in'?'unresolvedIn':'unresolvedOut']+=a;continue;}
  if(r.category==='internal')out[r.direction==='in'?'internalIn':'internalOut']+=a;
  else if(r.category==='income')out.income+=a;
  else if(r.category==='refund')out.refund+=a;
  else if(EXPENSE.has(r.category)){out.expense+=a;out.categories[r.category]=(out.categories[r.category]||0)+a;}
 }
 return out;
}
function extractPdf(bytes) {
 return new Promise(resolve=>{
  const p=spawn('pdftotext',['-layout','-enc','UTF-8','-','-'],{windowsHide:true,env:{PATH:process.env.PATH,SystemRoot:process.env.SystemRoot},stdio:['pipe','pipe','ignore']});
  let parts=[],size=0,done=false; const finish=v=>{if(!done){done=true;clearTimeout(timer);resolve(v);}};
  const timer=setTimeout(()=>{p.kill();finish({text:'',state:'timeout'});},15000);
  p.on('error',()=>finish({text:'',state:'extractor_unavailable'}));
  p.stdout.on('data',b=>{size+=b.length;if(size>1500000){p.kill();finish({text:'',state:'text_limit'});}else parts.push(b);});
  p.on('close',code=>{const text=Buffer.concat(parts).toString('utf8');finish({text:code===0?text:'',state:code!==0?'failed':text.trim()?'text_ready':'ocr_required'});});
  p.stdin.on('error',()=>{});p.stdin.end(bytes);
 });
}
function createAccounting({runtime,readJsonBody,json,error,withWriteLock}) {
 let scanning=false;
 const dir=path.join(runtime,'accounting-private'), file=path.join(dir,'ledger.json');
 const fail=(msg,status=422)=>{throw error('accounting_invalid',msg,status);};
 function load(){if(!fs.existsSync(file))return blank();try{const e=JSON.parse(fs.readFileSync(file,'utf8'));if(hash(JSON.stringify(e.data))!==e.hash)throw Error();return e.data;}catch{fail('دفتر مالی آسیب دیده؛ بازیابی لازم است.',503);}}
 function save(d){fs.mkdirSync(dir,{recursive:true,mode:0o700});const tmp=file+'.'+randomUUID();try{fs.writeFileSync(tmp,JSON.stringify({data:d,hash:hash(JSON.stringify(d))}),{mode:0o600,flag:'wx',flush:true});fs.renameSync(tmp,file);}finally{if(fs.existsSync(tmp))fs.unlinkSync(tmp);}}
 const clean=(v,n=200)=>typeof v==='string'?v.trim().slice(0,n):'';
 const integer=v=>Number.isSafeInteger(v)&&v>=0;
 const balance=v=>Number.isSafeInteger(v);
 const pdfPath=id=>{
   if(!/^[a-f0-9]{64}$/.test(id))fail('شناسهٔ سند نامعتبر است.');
   const p=path.join(dir,id+'.pdf');
   if(fs.existsSync(p)&&(!fs.lstatSync(p).isFile()||fs.realpathSync(p)!==p))fail('مسیر سند امن نیست.',503);
   return p;
 };
 const source=(d,id)=>{const s=d.sources.find(x=>x.id===id);if(!s)fail('سند پیدا نشد.',404);return s;};
 function checkOrigin(req){if(req.headers.origin&&!['http://'+req.headers.host,'https://'+req.headers.host].includes(req.headers.origin))fail('درخواست از مبدأ نامعتبر.',403);}
 return async function(req,res,url){
  if(fs.existsSync(dir)&&(!fs.lstatSync(dir).isDirectory()||fs.realpathSync(dir)!==dir))fail('مسیر دفتر امن نیست.',503);
  if(fs.existsSync(file)&&!fs.lstatSync(file).isFile())fail('فایل دفتر امن نیست.',503);
  if(req.method==='GET'){
    const d=load(), id=url.searchParams.get('source');
    if(id){const s=source(d,id);const p=pdfPath(s.id);if(!fs.existsSync(p))fail('PDF موجود نیست.',404);const b=fs.readFileSync(p);if(hash(b)!==s.id)fail('هش سند مغایرت دارد.',503);res.writeHead(200,{'content-type':'application/pdf','content-disposition':'attachment; filename="statement.pdf"','cache-control':'no-store'});return res.end(b);}
    return json(res,200,d);
  }
  if(req.method!=='POST')return json(res,405,{error:'method_not_allowed'});
  checkOrigin(req);
  if(req.headers['content-type']==='application/pdf'){
    let chunks=[],size=0;for await(const b of req){size+=b.length;if(size>12*1024*1024)fail('حداکثر اندازه PDF دوازده مگابایت است.',413);chunks.push(b);}
    const bytes=Buffer.concat(chunks);if(bytes.subarray(0,5).toString()!=='%PDF-')fail('فایل PDF معتبر نیست.');
    const id=hash(bytes),existing=load().sources.find(s=>s.id===id);
    if(existing)return json(res,200,{source:existing,extraction:await extractPdf(bytes),duplicate:true});
    const extraction=await extractPdf(bytes);
    if(extraction.state==='failed')fail('PDF قابل خواندن نیست یا رمز دارد.');
    return withWriteLock(()=>{const d=load();let s=d.sources.find(x=>x.id===id);if(!s){fs.mkdirSync(dir,{recursive:true,mode:0o700});const p=pdfPath(id);
      if(!fs.existsSync(p))fs.writeFileSync(p,bytes,{mode:0o600,flag:'wx',flush:true});
      else if(hash(fs.readFileSync(p))!==id)fail('فایل همنام با هش متفاوت وجود دارد.',409);
      s={id,name:clean(url.searchParams.get('name')).replace(/[0-9۰-۹٠-٩]{5,}/g,'…'),uploadedAt:new Date().toISOString(),extractionState:extraction.state,statement:null};d.sources.push(s);d.revision++;save(d);}return json(res,200,{source:s,extraction});});
  }
  if(!/^application\/json(?:;|$)/i.test(req.headers['content-type']||''))fail('JSON لازم است.',415);
  const b=await readJsonBody(req);
  if(b.action==='ocr'){
    if(b.confirmLocal!==true||!Number.isSafeInteger(b.page)||b.page<1||b.page>500)fail('شماره صفحه و مجوز خواندن محلی لازم است.');
    if(scanning)fail('خواندن صفحه دیگری در جریان است.',409);
    const s=source(load(),b.source);
    const bytes=fs.readFileSync(pdfPath(s.id));
    if(hash(bytes)!==s.id)fail('هش سند مغایرت دارد.',503);
    scanning=true;
    let result;
    try{result=await require('./accounting-ocr').scan(bytes,b.page)}
    catch{fail('این صفحه خوانده نشد. شماره صفحه و نصب محلی Poppler و Tesseract با زبان فارسی را بررسی کنید.',503)}
    finally{scanning=false}
    return withWriteLock(()=>{
      const d=load(), current=source(d,b.source);
      if(d.revision!==b.revision)fail('نسخه دفتر تغییر کرده است.',409);
      current.ocr ||= {};
      const previous=current.ocr[b.page];
      if(previous)return json(res,200,d);
      current.ocr[b.page]=result;
      d.audit.push({at:new Date().toISOString(),action:'ocr',source:s.id,page:b.page});
      d.revision++;
      save(d);
      return json(res,200,d);
    });
  }
  return withWriteLock(()=>{const d=load();if(b.revision!==d.revision)fail('نسخه تغییر کرده؛ دوباره بارگذاری کنید.',409);
    const event={at:new Date().toISOString(),action:b.action};
    if(b.action==='rule'){
      const match=clean(b.match),category=b.category;if(!match||!['recipient','description'].includes(b.field)||!CATEGORIES.includes(category))fail('قاعده معتبر نیست.');
      d.rules.push({id:randomUUID(),field:b.field,match,category}); 
    }else if(b.action==='deleteRule'){d.rules=d.rules.filter(x=>x.id!==b.id);
    }else if(b.action==='import'){
      const s=source(d,b.source),account=clean(b.account),start=b.start,unit=b.unit;
      if(s.statement||!account||!friday(start)||!['IRR','IRT'].includes(unit)||!balance(b.opening)||!balance(b.closing)||!Array.isArray(b.rows)||!b.rows.length||b.rows.length>5000)fail('حساب، جمعه شروع، واحد، مانده‌ها و ردیف‌های واقعی لازم است؛ سند فقط یک بار ثبت می‌شود.');
      if(/\d{5,}/.test(normalize(account).replace(/[\s-]/g,'')))fail('نام مستعار حساب یا حداکثر چهار رقم آخر را وارد کنید.');
      if(d.closed.includes(start))fail('هفته بسته است.');
      if(d.sources.some(x=>x.statement?.account===account&&x.statement?.start===start))fail('برای این حساب و هفته سند دیگری ثبت شده؛ ابتدا بررسی شود.',409);
      const refs=new Set(), locations=new Set();let incoming=0,outgoing=0;
      const rows=b.rows.map(v=>{
        const date=v.date, amount=v.amount, direction=v.direction, description=clean(v.description,1000),recipient=clean(v.recipient),ref=clean(v.ref),page=v.page,line=clean(v.line,200);
        if(!validDate(date)||date<start||date>=weekEnd(start)||!integer(amount)||amount===0||!['in','out'].includes(direction)||!description||!Number.isInteger(page)||page<1||!line)fail('ردیف نامعتبر یا خارج از بازه؛ تاریخ میلادی، مبلغ مثبت، جهت، شرح، صفحه و نشان ردیف لازم است.');
        if(v.unit!=null&&v.unit!==unit)fail('واحد ردیف با واحد سند یکسان نیست.');
        const proof=s.ocr?.[page]?.lines.find(x=>x.line===line);
        if(s.ocr?.[page]&&(!proof||v.confirmOcr!==true))fail('نشان ردیف OCR و تأیید دستی رقم، جهت و تاریخ لازم است.');
        const loc=page+':'+line;if(locations.has(loc))fail('نشان ردیف تکراری است.');locations.add(loc);
        const duplicate=ref?refs.has(ref)||d.rows.some(x=>x.account===account&&x.ref===ref):false;if(ref)refs.add(ref);
        const row={id:randomUUID(),source:s.id,account,start,unit,date,amount,direction,description,recipient,ref,page,line,channel:/کارت به کارت|کارت‌به‌کارت/.test(normalize(description))?'card_transfer':'unspecified',status:'pending',duplicate};
        if(proof)row.ocr={confidence:proof.confidence,reviewed:true};
        Object.assign(row,classify(row,d.rules));if(duplicate)row.reason='مرجع تکراری؛ نیازمند بررسی سند';
        if(direction==='in')incoming+=amount;else outgoing+=amount;
        return row;
      });
      if(![incoming,outgoing,b.opening+incoming,b.opening+incoming-outgoing,b.closing-(b.opening+incoming-outgoing)].every(Number.isSafeInteger))fail('جمع مبالغ خارج از محدوده مجاز است.');
      s.statement={account,start,end:weekEnd(start),unit,opening:b.opening,closing:b.closing,incoming,outgoing,difference:b.closing-(b.opening+incoming-outgoing)};
      d.rows.push(...rows);
      for(const row of rows){const other=d.rows.find(x=>x.id!==row.id&&x.account!==row.account&&x.unit===row.unit&&x.direction!==row.direction&&x.date===row.date&&x.amount===row.amount);if(other&&row.category==='card_transfer'){row.reason+=' · جفت مبلغ و تاریخ در حساب دیگر؛ مالک باید تأیید کند.';}}
      event.source=s.id;
    }else if(b.action==='discardStatement'){
      const s=source(d,b.source);if(!s.statement||d.closed.includes(s.statement.start)||!clean(b.note))fail('ابتدا هفته را باز کنید و دلیل اصلاح را بنویسید.');
      event.source=s.id;event.note=clean(b.note,1000);event.previousStatement=s.statement;
      event.previousRows=d.rows.filter(r=>r.source===s.id);d.rows=d.rows.filter(r=>r.source!==s.id);s.statement=null;
    }else if(b.action==='review'){
      const r=d.rows.find(x=>x.id===b.id);if(!r||d.closed.includes(r.start)||!CATEGORIES.includes(b.category)||!directionOK(b.category,r))fail('ردیف یا دسته نامعتبر است.');
      if(r.duplicate&&!b.confirmDuplicate)fail('مرجع تکراری باید صریحاً تأیید شود.');
      const note=clean(b.note,1000);if(['internal','income','refund'].includes(b.category)&&!note)fail('برای انتقال داخلی، درآمد یا برگشت وجه توضیح مستند ضروری است.');
      event.row=r.id;event.before={category:r.category,status:r.status,note:r.note};r.category=b.category;r.status=['unknown','card_transfer','cash','debt'].includes(b.category)?'pending':'approved';r.note=note;event.after={category:r.category,status:r.status};
    }else if(b.action==='close'){
      if(!friday(b.start)||d.closed.includes(b.start))fail('هفته نامعتبر است.');
      const sources=d.sources.filter(s=>s.statement?.start===b.start);if(!sources.length||sources.some(s=>s.statement.difference!==0)||d.rows.some(r=>r.start===b.start&&unresolved(r)))fail('ابتدا مغایرت و همه اقلام مبهم را رفع کنید.');
      d.closed.push(b.start);event.start=b.start;
    }else if(b.action==='reopen'){d.closed=d.closed.filter(x=>x!==b.start);event.start=b.start;
    }else if(b.action==='budget'){
      if(!friday(b.start)||!EXPENSE.has(b.category)||!integer(b.amount)||!['IRR','IRT'].includes(b.unit))fail('بودجه نامعتبر است.');
      d.budgets=d.budgets.filter(x=>!(x.start===b.start&&x.category===b.category&&x.unit===b.unit));d.budgets.push({start:b.start,category:b.category,unit:b.unit,amount:b.amount});
    }else if(b.action==='subscription'){
      if(!clean(b.name)||!validDate(b.next)||!integer(b.amount)||!['IRR','IRT'].includes(b.unit))fail('اشتراک نامعتبر است.');
      d.subscriptions.push({id:randomUUID(),name:clean(b.name),next:b.next,amount:b.amount,unit:b.unit});
    }else if(b.action==='deleteSubscription'){d.subscriptions=d.subscriptions.filter(x=>x.id!==b.id);
    }else fail('عملیات ناشناخته.');
    d.audit.push(event);d.revision++;save(d);return json(res,200,d);
  });
 };
}
module.exports={createAccounting,classify,totals,CATEGORIES,EXPENSE,friday,weekEnd,extractPdf};
