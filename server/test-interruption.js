'use strict';
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {fork}=require('node:child_process');
const {once}=require('node:events');
const assert=require('node:assert/strict');

if(process.send){
  // Stop the real process after dispatch has been persisted and before a response.
  global.fetch=async()=>{
    fs.appendFileSync(path.join(process.env.MILAD_RUNTIME_DIR,'calls'),'1');
    process.send('sent');
    return new Promise(()=>{});
  };
  if(!fs.existsSync(path.join(process.env.MILAD_RUNTIME_DIR,'retry'))){
    require('./film').render=async()=>{
      process.send('rendering');
      return new Promise(()=>{});
    };
  }
  const server=require('./index').start();
  server.once('listening',()=>process.send(server.address().port));
}else test().catch(e=>{console.error(e);process.exitCode=1});

async function test(){
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'portal-kill-'));
  const time=Date.now();
  const card={revision:'test',region:'fixture',tier:'standard',currency:'USD',lifecycle:'current',
    model:'test-gpt',entitled:true,retentionApproved:true,allInclusiveCeiling:true,
    checkedAt:new Date(time).toISOString(),start:new Date(time).toISOString(),end:new Date(time+600000).toISOString(),
    panels:['brief'],source:'https://developers.openai.com/fixture',inputRate:1000000,outputRate:2000000,
    contextTokens:4000,outputTokens:1000};
  const secret=require('node:crypto').randomBytes(32).toString('hex');
  let child,url;
  async function start(){
    child=fork(__filename,[],{env:{PATH:process.env.PATH,HOST:'127.0.0.1',PORT:'0',NODE_ENV:'production',
      MILAD_RUNTIME_DIR:root,MILAD_OWNER_TOKEN:secret,MILAD_V7_MODE:'private',MILAD_GPT_MODEL:card.model,
      MILAD_STUDIO_DISPATCH:'authorized',MILAD_OPENAI_RESPONSES_API_KEY:'fake-only',
      MILAD_TEXT_POLICY:JSON.stringify({schema:'milad-text-policy/1',totalLimit:6000,cards:{gpt:card}})}});
    const [port]=await once(child,'message',{signal:AbortSignal.timeout(6000)});
    url='http://127.0.0.1:'+port+'/api/v1/studio';
  }
  async function kill(){
    const wait=once(child,'exit');child.kill('SIGKILL');await wait;
  }
  async function request(body,key){
    const res=await fetch(url,{headers:{Authorization:'Bearer '+secret,'Content-Type':'application/json',
      'Idempotency-Key':key||'fixture-read'},method:body?'POST':'GET',body:JSON.stringify(body),signal:AbortSignal.timeout(8000)});
    const data=await res.json();assert(res.ok,data.error);return data;
  }
  try{
    await start();
    const draft=await request({action:'draft',expectedRevision:0,projectId:'test',project:{kind:'project',title:'QA'},
      text:'fixture',providers:['gpt'],panel:'brief'},'fixture-create');
    const v=draft.entries.at(-1);
    const cmd={action:'approve',entryId:v.id,projectId:'test',expectedRevision:draft.revision,
      hash:v.hash,consent:true,dispatch:true,policyHash:v.policyHash,maxMicroUSD:6000};
    const sent=once(child,'message',{signal:AbortSignal.timeout(6000)});
    const pending=request(cmd,'fixture-dispatch').catch(()=>null);
    assert.equal((await sent)[0],'sent');
    await kill();assert.equal(await pending,null);
    await start();
    const replay=await request(cmd,'fixture-dispatch');
    assert(replay.replayed);
    const result=replay.entries.find(e=>e.id===v.id);
    assert.equal(result.status,'needs_review');
    assert.equal(result.reservation.estimate,6000);
    assert.equal(result.reservation.actualMicroUSD,null);
    await kill();await start();
    assert.equal((await request()).revision,replay.revision);
    assert.equal(fs.readFileSync(path.join(root,'calls'),'utf8'),'1');
    const projectId='qa_movie';
    const timeline=await request({action:'timeline',projectId,project:{kind:'film',title:'QA'},hash:null,
      expectedRevision:replay.revision,scenes:[{id:'s_1',title:'آزمون',caption:'',color:'#006666',seconds:1}]},'movie-timeline');
    const render={action:'render',expectedRevision:timeline.revision,projectId,hash:timeline.entries.at(-1).hash,confirmed:true,preview:true};
    const notice=once(child,'message',{signal:AbortSignal.timeout(6000)});
    const waiting=request(render,'movie-approval').catch(()=>null);
    assert.equal((await notice)[0],'rendering');
    await kill();assert.equal(await waiting,null);
    fs.writeFileSync(path.join(root,'retry'),'1');
    await start();
    const interrupted=await request(render,'movie-approval');
    assert(interrupted.replayed);
    assert.equal(interrupted.entries.at(-1).status,'interrupted');
    const retry=await request({...render,expectedRevision:interrupted.revision},'movie-retry');
    assert.equal(retry.entries.at(-1).status,'rendered');
    console.log('PASS interrupted render, replay without execution, explicit retry via FFmpeg');
    console.log('PASS SIGKILL during mocked dispatch, durable hold, replay and two restarts');
  }finally{
    if(child&&child.exitCode===null&&!child.signalCode)await kill();
    fs.rmSync(root,{recursive:true,force:true});
  }
}
