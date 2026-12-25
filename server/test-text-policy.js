'use strict';
// Mock response fixtures only. Provider requests never reach a network transport.
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const assert=require('node:assert/strict');
const rates=require('./provider-registry').text;
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'portal-policy-'));
const start=Date.now()-1000;
const card={revision:'qa-1',currency:'USD',region:'fixture',tier:'standard',lifecycle:'current',entitled:true,retentionApproved:true,
  allInclusiveCeiling:true,inputRate:1000000,outputRate:2000000,contextTokens:4000,outputTokens:1000,panels:['brief'],
  checkedAt:new Date(start).toISOString(),start:new Date(start).toISOString(),end:new Date(start+3600000).toISOString()};
const policy={schema:'milad-text-policy/1',totalLimit:18000,cards:{
  gpt:{...card,source:'https://developers.openai.com/fixture',model:'test-gpt'},
  gemini:{...card,source:'https://ai.google.dev/fixture',model:'test-gemini'}
}};
const raw=JSON.stringify(policy);
const at=(t,v=raw)=>rates.textPolicy('gpt','test-gpt',t,v);
assert.equal(at(start-1),null);
assert.equal(at(start).estimate,6000);
assert.equal(at(start+3600000),null);
assert.equal(at(start,raw.replace('developers.openai.com','example.org')),null);
assert.equal(at(start,raw.replace('"entitled":true','"entitled":false')),null);
assert.equal(at(start,raw.replace('"inputRate":1000000','"inputRate":-1')),null);
let t=0;
const cache=rates.prefixCache(()=>t);
const ctx={session:'s',tenant:'t',provider:'gpt',model:'test',revision:'1',retention:'ram',reuse:true,visibility:'public-system'};
assert(!cache.set({...ctx,visibility:'private'},'private',10));
assert(cache.set(ctx,'public prefix',10));
assert.equal(cache.get(ctx),'public prefix');
for(const k of Object.keys(ctx))assert.equal(cache.get({...ctx,[k]:'changed'}),null);
t=10;assert.equal(cache.get(ctx),null);
cache.set(ctx,'prefix',30);cache.clear();assert.equal(cache.get(ctx),null);
const secret=require('node:crypto').randomBytes(32).toString('hex');
Object.assign(process.env,{HOST:'127.0.0.1',PORT:'0',MILAD_V7_MODE:'private',NODE_ENV:'production',MILAD_RUNTIME_DIR:dir,
  MILAD_OWNER_TOKEN:secret,MILAD_TEXT_POLICY:raw,MILAD_GPT_MODEL:'test-gpt',MILAD_GEMINI_MODEL:'test-gemini',
  MILAD_OPENAI_RESPONSES_API_KEY:'fake-gpt',MILAD_GEMINI_API_KEY:'fake-gemini',MILAD_STUDIO_DISPATCH:'authorized'});
const loopback=global.fetch;
let calls=0;
global.fetch=async(url,opt)=>{
  calls++;
  const gpt=url==='https://api.openai.com/v1/responses';
  if(!gpt)assert.equal(url,'https://generativelanguage.googleapis.com/v1beta/models/test-gemini:generateContent');
  const body=JSON.parse(opt.body);
  assert.equal(gpt?body.max_output_tokens:body.generationConfig.maxOutputTokens,1000);
  assert.equal(opt.redirect,'error');
  return Response.json(gpt?{
    status:'completed',id:'mock-gpt',model:'test-gpt',output:[{content:[{type:'output_text',text:'آزمون'}]}],
    usage:{input_tokens:50,output_tokens:20,total_tokens:70,output_tokens_details:{reasoning_tokens:5}}
  }:{
    responseId:'mock-gemini',modelVersion:'test-gemini',candidates:[{finishReason:'STOP',content:{parts:[{thought:true,text:'hidden'},{text:'آزمون'}]}}],
    usageMetadata:{promptTokenCount:50,candidatesTokenCount:15,thoughtsTokenCount:5,totalTokenCount:70}
  });
};
const server=require('./index').start();
server.once('listening',async()=>{
  const base='http://127.0.0.1:'+server.address().port+'/api/v1/studio';
  const headers={Authorization:'Bearer '+secret,'Content-Type':'application/json'};
  let i=0;
  const get=async()=>await (await loopback(base,{headers})).json();
  const post=async(input,status=201,key='budget-fixture-'+(++i))=>{
    const r=await loopback(base,{method:'POST',headers:{...headers,'Idempotency-Key':key},body:JSON.stringify(input)});
    const result=await r.json();assert.equal(r.status,status,result.error);return result;
  };
  try{
    const projectId='qa_budget';
    let restore;
    for(let n=0;n<4;n++){
      const before=await get();
      const provider=n===1?'gemini':'gpt';
      const result=await post({projectId,project:{title:'fixture',kind:'project'},expectedRevision:before.revision,
        action:'draft',providers:[provider],text:'fixture',panel:'brief'});
      const v=result.entries.at(-1);
      const cmd={projectId,action:'approve',entryId:v.id,hash:v.hash,consent:true,dispatch:true,expectedRevision:result.revision,
        maxMicroUSD:6000,policyHash:v.policyHash};
      await post({...cmd,maxMicroUSD:1},403);
      await post({...cmd,policyHash:'wrong'},403);
      if(n===3){await post(cmd,403);break}
      if(n===0)restore={db:fs.readFileSync(path.join(dir,'v7-db.json')),cmd};
      const key='unique-key-'+n;
      const done=await post(cmd,201,key);
      const entry=done.entries.find(x=>x.id===v.id);
      assert.equal(entry.status,n===2?'needs_review':'returned');
      if(n<2){
        assert.equal(entry.usage.usageCeiling,90);assert.equal(entry.usage.output,20);
        assert.equal(entry.report,'آزمون');assert.equal(entry.reservation.actualMicroUSD,null);
      }
      const replay=await post(cmd,200,key);
      assert(replay.replayed);assert.equal(calls,n+1);
    }
    assert.equal(calls,3);
    const db=await get();
    assert.equal(rates.held(db.entries),18000);
    assert(!JSON.stringify(db).includes('fake-gpt'));
    fs.writeFileSync(path.join(dir,'v7-db.json'),restore.db);
    assert.equal((await post(restore.cmd,409)).error,'reconcile_required');
    assert.equal(calls,3);
    console.log('PASS mock dual text transport, dated caps, aggregate reservations, stale policy, replay, duplicate remote ID and prefix isolation');
  }finally{server.close();fs.rmSync(dir,{recursive:true,force:true})}
});
