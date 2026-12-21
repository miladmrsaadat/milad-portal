'use strict';
const assert=require('node:assert/strict');
const {randomUUID}=require('node:crypto');
const {once}=require('node:events');
const fs=require('node:fs'), path=require('node:path'), os=require('node:os');
const owner=randomUUID(),dir=fs.mkdtempSync(path.join(os.tmpdir(),'voice-'));
Object.assign(process.env,{MILAD_RUNTIME_DIR:dir,MILAD_OWNER_TOKEN:owner,HOST:'127.0.0.1',
  NODE_ENV:'production',MILAD_V7_MODE:'private',PORT:'0'});
const app=require('./index');
let server;
async function post(token,body,key=randomUUID()){
  const headers={'Content-Type':'application/json','Idempotency-Key':key};
  if(token)headers.authorization='Bearer '+token;
  else headers['X-Sara-Pair']='1';
  const response=await fetch('http://127.0.0.1:'+server.address().port+'/api/v1/sara',
    {method:'POST',headers,body:JSON.stringify(body)});
  return {status:response.status,...await response.json()};
}
async function lease(token){
  const response=await fetch('http://127.0.0.1:'+server.address().port+'/api/v1/sara',
    {headers:{authorization:'Bearer '+token}});
  assert.equal(response.status,200);
  return (await response.json()).activeLease;
}
async function run(){
  const initial=app.loadDb().db;
  initial.projects.push({id:'alpha',title:'الف'});
  app.persistDb(initial);
  server=app.start();await once(server,'listening');
  const projectId='alpha';
  async function pair(client){
    const {code}=await post(owner,{action:'pair',projectId,client});
    const {token}=await post(null,{action:'exchange',code});
    assert.ok(token);
    return token;
  }
  const a=await pair('windows'),b=await pair('android');
  const {threadId}=await post(a,{action:'thread',projectId,text:'صدا'});
  const start={action:'voiceStart',projectId,threadId,mode:'local_dictation',consent:true};
  const stop=leaseId=>({action:'voiceStop',projectId,threadId,leaseId});
  assert.equal((await post(a,{...start,consent:false})).status,403);
  assert.equal((await post(a,{...start,mode:'gemini'})).status,403);
  assert.equal((await post(owner,start)).status,403);
  const tokens=[a,b], keys=tokens.map(()=>randomUUID());
  const results=await Promise.all(tokens.map((t,i)=>post(t,start,keys[i])));
  assert.deepEqual(results.map(r=>r.status).sort(),[201,409]);
  const i=results.findIndex(r=>r.status===201),holder=tokens[i],other=tokens[1-i];
  const {leaseId,expires}=results[i];assert.ok(leaseId&&expires>Date.now());
  assert.equal(await lease(holder),leaseId);
  assert.equal(await lease(other),null);
  assert.equal(await lease(owner),null);
  assert.equal((await post(other,stop(leaseId))).status,409);
  await new Promise(r=>server.close(r));
  server=app.start();await once(server,'listening');
  assert.equal((await post(holder,start,keys[i])).leaseId,leaseId);
  assert.equal((await post(other,start)).status,409);
  assert.equal((await post(holder,stop(leaseId))).released,true);
  assert.equal((await post(holder,start,keys[i])).status,409);
  const request=await post(other,start);
  assert.equal(request.status,201);
  const db=app.loadDb().db;
  db.sara.voice.expires=Date.now()-1;
  app.persistDb(db);
  const renewed=await post(holder,start);
  assert.equal(renewed.status,201);
  assert.equal((await post(other,stop(request.leaseId))).status,409);
  const halted=app.loadDb().db;halted.emergencyStop=true;app.persistDb(halted);
  assert.equal(await lease(holder),null);
  assert.equal((await post(holder,start)).status,423);
  assert.equal((await post(holder,stop(renewed.leaseId))).released,true);
  const final=app.loadDb().db;
  assert.equal(final.sara.voice,undefined);
  assert.equal(final.sara.messages.length,0);
  assert.equal(final.missions.length,0);
  console.log('PASS paired dictation claim, collision, restart, stale replay, release, expiry and emergency stop');
}
run().finally(()=>{server?.close();fs.rmSync(dir,{recursive:true,force:true})});
