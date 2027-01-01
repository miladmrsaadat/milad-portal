'use strict';
const assert=require('node:assert/strict'), fs=require('node:fs'), os=require('node:os'), path=require('node:path'), http=require('node:http');
const {createAccounting,totals,classify,weekEnd}=require('./accounting');
(async()=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'accounting-test-'));
 const json=(res,status,obj)=>{res.writeHead(status,{'content-type':'application/json','cache-control':'no-store'});res.end(JSON.stringify(obj))};
 const error=(code,message,status)=>Object.assign(Error(message),{code,status});
 const readJsonBody=async req=>{let a=[];for await(const b of req)a.push(b);return JSON.parse(Buffer.concat(a))};
 const handler=createAccounting({runtime:root,json,error,readJsonBody,withWriteLock:fn=>Promise.resolve().then(fn)});
 const srv=http.createServer((req,res)=>handler(req,res,new URL(req.url,'http://localhost')).catch(e=>json(res,e.status||500,{error:e.message})));
 await new Promise(r=>srv.listen(0,'127.0.0.1',r));const url='http://127.0.0.1:'+srv.address().port;
 try{
  let response=await fetch(url);assert.equal(response.headers.get('cache-control'),'no-store');let d=await response.json();assert.deepEqual(d.rows,[]);
  // Synthetic empty but structurally valid PDF fixture, not a real bank statement.
  const content='BT /F1 12 Tf 20 50 Td (SYNTHETIC TEST ONLY) Tj ET';
  const objects=['<< /Type /Catalog /Pages 2 0 R >>','<< /Type /Pages /Kids [3 0 R] /Count 1 >>','<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 100] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>','<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>','<< /Length '+content.length+' >>\nstream\n'+content+'\nendstream'];
  let pdf='%PDF-1.4\n',offsets=[0];objects.forEach((o,i)=>{offsets.push(pdf.length);pdf+=(i+1)+' 0 obj\n'+o+'\nendobj\n';});let at=pdf.length;pdf+='xref\n0 '+offsets.length+'\n0000000000 65535 f \n'+offsets.slice(1).map(v=>String(v).padStart(10,'0')+' 00000 n \n').join('')+'trailer\n<< /Size '+offsets.length+' /Root 1 0 R >>\nstartxref\n'+at+'\n%%EOF\n';
  const upload=()=>fetch(url+'?name=synthetic.pdf',{method:'POST',headers:{'content-type':'application/pdf'},body:pdf}).then(r=>r.json());
  const uploaded=await upload();assert.ok(uploaded.source.id);assert.match(uploaded.extraction.text||uploaded.extraction.state,/SYNTHETIC TEST ONLY|extractor_unavailable/);assert.equal((await upload()).duplicate,true);
  d=await fetch(url).then(r=>r.json());assert.equal(d.sources.length,1);assert.equal(d.rows.length,0);
  const post=async(body,expected=200)=>{const r=await fetch(url,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({...body,revision:d.revision})});let x=await r.json();assert.equal(r.status,expected,JSON.stringify(x));if(r.ok)d=x;return x;};
  await post({action:'rule',field:'recipient',match:'SYNTHETIC CHILD',category:'allowance'});
  const start='2026-12-25';assert.equal(weekEnd(start),'2027-01-01');
  const base={date:start,amount:100,direction:'out',description:'کارت به کارت',recipient:'SYNTHETIC CHILD',page:1,ref:'S1',line:'row-1'};
  assert.equal(classify(base,d.rules).category,'allowance');
  const input={action:'import',source:uploaded.source.id,account:'TEST ONLY',start,unit:'IRR',opening:1000,closing:750,rows:[base,{...base,amount:150,recipient:'TEST OWN',ref:'S2',line:'row-2'}]};
  await post({...input,rows:[{...base,date:'2027-01-01'}]},422);
  await post({...input,account:'۱۲۳۴-۵۶۷۸-۹۰۱۲-۳۴۵۶'},422);
  await post({...input,rows:[{...base,unit:'IRT'}]},422);
  await post({action:'ocr',source:input.source,page:1,confirmLocal:false},422);
  await post(input);assert.equal(d.sources[0].statement.difference,0);assert.equal(totals(d.rows).expense,0);assert.equal(d.rows[0].category,'allowance');
  await post(input,422);await post({action:'close',start},422);
  await post({action:'review',id:d.rows[0].id,category:'allowance'});await post({action:'review',id:d.rows[1].id,category:'internal'},422);await post({action:'review',id:d.rows[1].id,category:'internal',note:'TEST verified own account'});assert.equal(totals(d.rows).expense,100);assert.equal(totals(d.rows).internalOut,150);
  await post({action:'close',start});await post({action:'discardStatement',source:uploaded.source.id,note:'TEST'},422);await post({action:'reopen',start});await post({action:'discardStatement',source:uploaded.source.id,note:'TEST correction'});assert.equal(d.rows.length,0);assert.equal(d.audit.at(-1).previousRows.length,2);
  await post({...input,closing:749});assert.equal(d.sources[0].statement.difference,-1);await post({action:'close',start},422);
  assert.equal((await fetch(url+'?source='+uploaded.source.id)).headers.get('cache-control'),'no-store');
  const persisted=JSON.parse(fs.readFileSync(path.join(root,'accounting-private','ledger.json'),'utf8'));assert.equal(persisted.data.rows.length,2);assert.equal(fs.statSync(path.join(root,'accounting-private','ledger.json')).mode&0o777,0o600);
  const fixture=[
    ['internal','in',100],['internal','out',100],['shopping','out',20],['allowance','out',15],
    ['card_transfer','out',5],['refund','in',7],['fees','out',3],['unknown','in',11],['cash','out',8],['debt','out',9]
  ].map(([category,direction,amount])=>({category,direction,amount,status:'approved'}));
  const result=totals(fixture);
  assert.deepEqual(result,{income:0,expense:38,refund:7,internalIn:100,internalOut:100,unresolvedIn:11,unresolvedOut:22,bankIn:118,bankOut:160,categories:{shopping:20,allowance:15,fees:3}});
  const ui=require('../v6/assets/js/accounting').totals(fixture);
  assert.equal(ui.pending,33);assert.equal(ui.expense,result.expense);assert.equal(ui.refund,result.refund);assert.deepEqual(ui.cat,result.categories);
  assert.equal(classify({direction:'in',description:'واریز'},[]).category,'unknown');
  if(process.env.MILAD_QA_SYNTHETIC_OCR){
    pdf=fs.readFileSync(process.env.MILAD_QA_SYNTHETIC_OCR);
    const scan=await upload();
    d=await fetch(url).then(r=>r.json());
    const source=scan.source.id;
    await post({action:'ocr',source,page:1,confirmLocal:true});
    const line=d.sources.find(x=>x.id===source).ocr[1].lines[0];
    assert.ok(line.words.every(w=>w.bbox.length===4&&w.confidence>=0&&w.confidence<=100));
    assert(!d.rows.some(r=>r.source===source));
    const statement={...input,account:'SCAN',source,rows:[{...base,line:line.line}]};
    await post(statement,422);
    console.log('OCR synthetic preview, no inferred transaction, manual confirmation required',JSON.stringify(line));
  }
  console.log('PASS accounting synthetic HTTP: empty, PDF, duplicate, rules, boundary, reconciliation, approvals, internal transfer, close/reopen/discard, persistence');
 }finally{srv.close();fs.rmSync(root,{recursive:true,force:true});}
})().catch(e=>{console.error(e);process.exitCode=1;});
