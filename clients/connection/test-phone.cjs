'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {once}=require('node:events');
const fs=require('node:fs');
const path=require('node:path');
const os=require('node:os');
const {randomUUID}=require('node:crypto');
const {createRelay,occupied,identity}=require('./phone.cjs');

test('tailnet prerequisites and pre-existing routes',()=>{
  const state={BackendState:'Running',CurrentTailnet:{MagicDNSEnabled:true},
    Self:{DNSName:'test.example.ts.net.',UserID:99},User:{99:{LoginName:'owner'}}};
  assert.deepEqual(identity(state),{host:'test.example.ts.net',login:'owner'});
  assert.throws(()=>identity({...state,BackendState:'Stopped'}));
  assert.throws(()=>identity({...state,Self:{...state.Self,Tags:['test']}}));
  assert.ok(occupied({Foreground:{test:{TCP:{8443:{}}}}}));
  assert.ok(occupied({AllowFunnel:{test:true}}));
  assert.ok(!occupied({TCP:{443:{}}}));
});
test('real local portal, synthetic Tailscale identity, paired scope and isolation',async t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'sara-bridge-'));
  const token=randomUUID(),route='/api/v1/sara';
  Object.assign(process.env,{MILAD_RUNTIME_DIR:dir,MILAD_OWNER_TOKEN:token,
    NODE_ENV:'production',MILAD_V7_MODE:'private',HOST:'127.0.0.1',PORT:'0'});
  const app=require('../../server/index');
  const db=app.loadDb().db;
  db.projects.push({id:'one',title:'test'},{id:'two',title:'other'});app.persistDb(db);
  const host=app.start();
  await once(host,'listening');
  const local='http://127.0.0.1:'+host.address().port;
  const server=createRelay('test',host.address().port);
  server.listen(0,'127.0.0.1'); await once(server,'listening');
  t.after(()=>{server.close();host.close();fs.rmSync(dir,{recursive:true,force:true});});
  const bridge='http://127.0.0.1:'+server.address().port;
  const headers={'idempotency-key':randomUUID(),'content-type':'application/json'};
  const r=await fetch(local+route,{method:'POST',headers:{...headers,authorization:'Bearer '+token},body:JSON.stringify({action:'pair',client:'android',projectId:'one'})});
  assert.equal(r.status,201);
  const pair={action:'exchange',code:(await r.json()).code};
  const p={'x-sara-pair':'1'};
  async function check(status,extra={},body=null,url=route){
    const reply=await fetch(bridge+url,{method:body?'POST':'GET',
      headers:{...headers,'tailscale-user-login':'test',...extra},body:body?JSON.stringify(body):null});
    assert.equal(reply.status,status);
    await reply.text();
    return reply;
  }
  await check(404,{},null,'/');
  await check(404,{},null,route+'?query');
  await check(403,{authorization:'Bearer '+token});
  await check(403,{...p,'tailscale-user-login':'other'},pair);
  await check(403,{...p,origin:'https://example.test'},pair);
  await check(403,{...p,cookie:'test=true'},pair);
  await check(403,p,{action:'pair'});
  await check(413,p,{...pair,text:'x'.repeat(70000)});
  const reply=await fetch(bridge+route,{method:'POST',headers:{...headers,'tailscale-user-login':'test',...p},body:JSON.stringify(pair)});
  assert.equal(reply.status,201);
  const auth={authorization:'Bearer '+(await reply.json()).token};
  await check(403,p,pair);
  await check(403,auth,{action:'remember',projectId:'one'});
  await check(403,auth,{action:'thread',projectId:'two',text:'no'});
  await check(201,auth,{action:'thread',projectId:'one',text:'ok'});
  await check(200,auth,{action:'thread',projectId:'one',text:'ok'});
  const state=await (await fetch(bridge+route,{headers:{...auth,'tailscale-user-login':'test'}})).json();
  assert.equal(state.threads.length,1);
  const voice={projectId:'one',threadId:state.threads[0].id};
  const claim=await fetch(bridge+route,{method:'POST',headers:{...headers,...auth,
    'idempotency-key':randomUUID(),'tailscale-user-login':'test'},
    body:JSON.stringify({...voice,action:'voiceStart',consent:true,mode:'local_dictation'})});
  assert.equal(claim.status,201);
  const {leaseId}=await claim.json();
  assert.ok(leaseId);
  const checkVoice=()=>fetch(bridge+route,{headers:{...auth,'tailscale-user-login':'test','X-Sara-Voice':'1'}}).then(r=>r.json());
  assert.deepEqual(await checkVoice(),{activeLease:leaseId});
  await check(201,{...auth,'idempotency-key':randomUUID()},{...voice,action:'voiceStop',leaseId});
  assert.deepEqual(await checkVoice(),{activeLease:null});
  assert.deepEqual(state.projects.map(p=>p.id),['one']);
});
