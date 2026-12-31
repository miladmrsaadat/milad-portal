'use strict';
// Temporary private portal; test with node server/test-council.js.
const assert=require('node:assert/strict');
const {randomBytes,randomUUID}=require('node:crypto');
const fs=require('node:fs'),path=require('node:path');
const root=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'council-test-'));
const random=()=>randomBytes(32).toString('hex');
const owner=random(),mani=random(),kami=random(),other=random();
Object.assign(process.env,{NODE_ENV:'production',MILAD_V7_MODE:'private',HOST:'127.0.0.1',PORT:'0',
  MILAD_RUNTIME_DIR:root,MILAD_OWNER_TOKEN:owner,MILAD_AUTH_TOKEN:random(),
  TEAM_CHAT_KAMI:kami,TEAM_CHAT_MANI:mani,TEAM_CHAT_OTHER:other,
  TEAM_CHAT_CLAUDE:owner,TEAM_CHAT_CODEX:'',KAMI_ENABLED:'0',MILAD_LOOPBACK_ONLY:'0'});
const portal=require('./index');
async function run(){
  let server,base;
  async function start(){
    server=portal.start();
    await require('node:events').once(server,'listening');
    base='http://127.0.0.1:'+server.address().port;
  }
  const stop=()=>new Promise(resolve=>server.close(resolve));
  const auth=token=>({Authorization:'Bearer '+token});
  const req=(headers,data,key=randomUUID())=>fetch(base+'/api/v1/council',{
    method:data?'POST':'GET',headers:{...headers,'Content-Type':'application/json','Idempotency-Key':key},
    body:JSON.stringify(data)});
  try {
    await start();
    const login=await fetch(base+'/api/v1/auth/login',{method:'POST',headers:auth(owner)});
    const Cookie=login.headers.get('set-cookie').split(';')[0];
    const admin={Cookie,'Sec-Fetch-Site':'same-origin','X-Council':'1'};
    for(const h of [{Cookie},auth(owner),auth(other),auth(random())])assert.equal((await req(h)).status,401);
    const state=await (await req(admin)).json();
    assert.equal(state.actor,'owner');
    assert.equal(state.agents.find(a=>a.id==='claude').configured,false);
    const add={action:'agent',id:'other',name:'تست',role:'منتقد'};
    assert.equal((await req(auth(mani),add)).status,403);
    assert.equal((await req(admin,add)).status,201);
    assert.equal((await req(admin,add)).status,409);
    assert.equal((await req(auth(other))).status,200);
    const task={action:'task',id:'TEST-01',owner:'kami',title:'آزمون'};
    const key=randomUUID();
    const results=await Promise.all([req(auth(mani),task,key),req(auth(mani),task,key)]);
    assert.deepEqual(results.map(r=>r.status).sort(),[200,201]);
    assert.equal((await req(auth(mani),{...task,title:'تغییر'},key)).status,409);
    const status={action:'status',task:task.id,status:'working'};
    assert.equal((await req(auth(mani),status)).status,403);
    assert.equal((await req(auth(kami),status)).status,201);
    const post={action:'post',task:task.id,type:'critique',text:'بازبینی'};
    assert.equal((await req(auth(other),{...post,from:'kami'})).status,422);
    assert.equal((await req(auth(other),post)).status,201);
    const decision={...post,type:'decision'};
    assert.equal((await req(auth(kami),decision)).status,403);
    assert.equal((await req(admin,decision)).status,201);
    await stop();await start();
    const saved=await (await req(auth(kami))).json();
    assert.equal(saved.tasks.length,1);assert.equal(saved.tasks[0].status,'working');
    assert.deepEqual(saved.posts.map(p=>p.from),['other','owner']);
    assert(!saved.receipts&&!JSON.stringify(saved).includes(kami));
    fs.writeFileSync(path.join(root,'reconcile-before-dispatch'),'');
    assert.equal((await req(auth(other),post)).status,423);
    console.log('PASS private council, member registration, task deduplication, scope, decision, restart, pause');
  } finally {
    if(server?.listening)await stop();
    fs.rmSync(root,{recursive:true,force:true});
  }
}
run().catch(err=>{console.error(err);process.exitCode=1;});
