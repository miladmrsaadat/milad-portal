'use strict';
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),crypto=require('node:crypto'),assert=require('node:assert/strict');
const root=fs.mkdtempSync(path.join(os.tmpdir(),'pass-test-'));
const owner=crypto.randomUUID(), service=crypto.randomUUID(), hostKey='sk-'+crypto.randomUUID();
Object.assign(process.env,{PORT:'0',HOST:'127.0.0.1',NODE_ENV:'production',MILAD_V7_MODE:'private',MILAD_RUNTIME_DIR:root,
  MILAD_OWNER_TOKEN:owner,MILAD_AUTH_TOKEN:service,MILADPASS_AUDIO_KEY:hostKey,MILAD_AUDIO_LIVE_APPROVED:'true'});
delete process.env.MILAD_OPENAI_RESPONSES_API_KEY;
const app=require('./index'),db=app.emptyDb();
db.projects.push({kind:'music',id:'music'},{kind:'project',id:'writing'});
const digest=crypto.createHash('sha256').update('test').digest('hex');
fs.mkdirSync(path.join(root,'audio-assets'));fs.writeFileSync(path.join(root,'audio-assets',digest+'.blob'),'test');
db.audioAssets.push({projectId:'music',audioVersionId:'version',id:'asset',sourceSha256:digest,segments:[]});
app.persistDb(db);
const server=app.start();
server.once('listening',async()=>{
  const base='http://127.0.0.1:'+server.address().port+'/api/v1/';
  const post=(route,headers,body={})=>fetch(base+route,{method:'POST',headers:{'content-type':'application/json',...headers},body:JSON.stringify(body)});
  const login=async()=>({Cookie:(await post('auth/login',{Authorization:'Bearer '+owner})).headers.get('set-cookie').split(';')[0]});
  try{
    const session=await login(), other=await login();
    const auth={'X-MiladPass':'audio','Sec-Fetch-Site':'same-origin',...session};
    const grant={scope:'music.audio.analysis',project:'music'};
    const route='miladpass/audio';
    const enabled=async headers=>(await (await fetch(base+'music/audio/capabilities',{headers})).json()).astra.configured;
    assert.equal((await fetch(base+'accounting',{headers:{Authorization:'Bearer '+service}})).status,403);
    assert.equal((await fetch(base+'accounting',{headers:session})).status,200);
    assert.equal((await post(route,session,grant)).status,403);
    assert.equal((await post(route,auth,{...grant,token:'never-accept'})).status,422);
    assert.equal((await post(route,auth,{...grant,project:'writing'})).status,422);
    assert.equal((await post(route,auth,{...grant,scope:'other'})).status,422);
    assert.equal((await post(route,auth,grant)).status,200);
    assert.equal(await enabled(session),true);
    assert.equal(await enabled(other),false);
    const denied=await post('music/audio/analyses',{...session,'Idempotency-Key':crypto.randomUUID()},
      {mode:'direct_astra',modelId:require('./audio-intelligence').MODEL_ID,expectedRevision:db.revision,projectId:'music',audioVersionId:'version',assetId:'asset'});
    assert.equal((await denied.json()).error,'provider_consent_required');
    assert.equal(app.loadDb().db.audioOperations.length,0);
    assert.equal((await post(route,auth,{revoke:true})).status,200);
    assert.equal(await enabled(session),false);
    assert.equal((await post(route,auth,grant)).status,200);
    const clock=Date.now;
    try{Date.now=()=>clock()+300001;assert.equal(await enabled(session),false)}finally{Date.now=clock}
    fs.writeFileSync(path.join(root,'reconcile-before-dispatch'),'hold');
    assert.equal((await post(route,auth,grant)).status,403);
    for(const f of fs.readdirSync(root,{recursive:true})){
      const file=path.join(root,f);
      if(fs.statSync(file).isFile())assert(!fs.readFileSync(file).includes(hostKey));
    }
    console.log('PASS private HTTP fixture: owner-only finance, grant scope, no secret handoff, isolated session, separate consent, revoke, expiry, restored hold. No provider request.');
  }catch(e){console.error(e);process.exitCode=1}
  finally{server.close();fs.rmSync(root,{recursive:true,force:true})}
});
