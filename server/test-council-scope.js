'use strict';
// Local fixture only. Never contacts an external agent.
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const {randomUUID,randomBytes}=require('node:crypto');
const {once}=require('node:events');
const random=()=>randomBytes(32).toString('hex');
const owner=random(),kami=random(),mani=random(),gp=random();
const root=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'team-isolation-'));
Object.assign(process.env,{HOST:'127.0.0.1',PORT:'0',NODE_ENV:'production',MILAD_V7_MODE:'private',
  MILAD_OWNER_TOKEN:owner,MILAD_AUTH_TOKEN:random(),MILAD_RUNTIME_DIR:root,
  TEAM_CHAT_KAMI:kami,TEAM_CHAT_MANI:mani,TEAM_CHAT_JB:gp,TEAM_CHAT_GP:'',
  MILAD_LOOPBACK_ONLY:'0',KAMI_ENABLED:'0'});
const portal=require('./index');
const archive={
  'council-v1.json':{extra:[],tasks:[{id:'old',owner:'jb',title:'Archived',status:'done',by:'mani',at:new Date().toISOString()}],
    posts:[{id:'p',task:'old',type:'idea',from:'jb',text:'archive'}],receipts:[{actor:'jb',key:'legacy-key',digest:'legacy'}]},
  'team-chat-v1.json':[{id:'old-msg',to:'jb',from:'mani',task:'old',text:'archive',received:null}]
};
async function run(){
  let server,base,admin;
  async function start(){
    server=portal.start();await once(server,'listening');
    base='http://127.0.0.1:'+server.address().port+'/api/v1/';
    const login=await fetch(base+'auth/login',{method:'POST',headers:{Authorization:'Bearer '+owner}});
    admin={Cookie:login.headers.get('set-cookie').split(';')[0],'Sec-Fetch-Site':'same-origin','X-Council':'1'};
  }
  const stop=()=>new Promise(resolve=>server.close(resolve));
  async function api(actor,body,status=body?201:200,route='council',key=randomUUID()){
    const response=await fetch(base+route,{method:body?'POST':'GET',body:JSON.stringify(body),
      headers:{...(typeof actor==='string'?{Authorization:'Bearer '+actor}:actor),
        'Idempotency-Key':key,'Content-Type':'application/json'}});
    assert.equal(response.status,status,route+' '+(body?.action||'read')+' expected '+status+' got '+response.status);
    return response.json();
  }
  const chat=(actor,body,status,key)=>api(actor,body,status,'team-chat',key);
  const grant=(agentId,projectId='A',ttl=60000)=>({action:'grant',agentId,projectId,expiresAt:new Date(Date.now()+ttl).toISOString()});
  try{
    for(const [name,data] of Object.entries(archive))fs.writeFileSync(path.join(root,name),JSON.stringify(data));
    await start();
    const legacy=await api(gp);
    assert.equal(legacy.actor,'gp');assert.equal(legacy.tasks[0].owner,'gp');
    assert.equal(legacy.posts[0].from,'gp');assert.equal(legacy.tasks[0].needsMatch,true);
    assert.equal((await api(gp)).tasks[0].correlationId,legacy.tasks[0].correlationId);
    await chat(gp,{action:'ack',id:'old-msg'},200);
    for(const [i,id] of ['A','B'].entries())await api(owner,{id,title:'Same',expectedRevision:i},201,'projects');
    await api(admin,grant('mani'));await api(admin,grant('gp','B'));
    await api(mani,grant('kami'),403);
    await api(admin,grant('kami','A',-1),422);
    const task={action:'task',id:'task1',owner:'kami',executorId:'codex',title:'Private',projectId:'A'};
    await api(admin,{...task,projectId:'absent'},422);
    await api(mani,{...task,projectId:'B'},403);
    const created=await api(mani,task);
    const target=created.tasks.at(-1),{correlationId}=target;
    assert.equal(target.projectTitle,'Same');assert.equal(target.agentId,'kami');
    assert.equal(target.executorId,'codex');assert.equal(target.receiptId,created.receipt.receiptId);
    assert.ok(!(await api(gp)).tasks.some(t=>t.id===task.id));
    const post={action:'post',task:task.id,type:'report',text:'Private report'};
    await api(gp,post,404);await api(kami,post,404);
    const outgoing={action:'send',to:'kami',task:task.id,projectId:'A',correlationId,text:randomUUID()};
    await chat(mani,outgoing,403);
    await api(admin,grant('kami'));
    await api(kami,post);
    assert.ok(!(await api(gp)).posts.some(p=>p.task===task.id));
    await chat(mani,{...outgoing,correlationId:'other'},409);
    const key=randomUUID();
    const sent=await chat(mani,outgoing,201,key);
    assert.ok(sent.receiptId);
    const ack={action:'ack',id:sent.id};
    await chat(gp,ack,403);await chat(mani,ack,403);
    await stop();await start();
    assert.equal((await chat(mani,outgoing,200,key)).receiptId,sent.receiptId);
    assert.ok((await chat(kami,ack,200)).received);
    const reply=await chat(kami,{...outgoing,to:'mani',replyTo:sent.id});
    assert.equal(reply.correlationId,sent.correlationId);
    assert.notEqual(reply.receiptId,sent.receiptId);
    assert.ok((await chat(mani,{action:'ack',id:reply.id},200)).received);
    console.log(JSON.stringify({fixture:'loopback only',projectId:reply.projectId,taskId:reply.task,
      correlationId,receiptIds:[sent.receiptId,reply.receiptId]}));
    const edit={action:'edit',task:task.id,revision:'2',title:'Revision',owner:'kami',nextAction:'Review'};
    await api(admin,edit);await api(admin,edit,409);
    const review={action:'status',task:task.id,status:'review'};
    await api(admin,review);
    await api(admin,{...review,status:'done',revision:'4'},409);
    await api(kami,review);
    const approved=await api(admin,{...review,status:'done',revision:'5'});
    assert.equal(approved.tasks.at(-1).approvedBy,'owner');
    assert.equal(approved.tasks.at(-1).audit[0].version.title,task.title);
    await api(admin,{action:'revoke',agentId:'kami',projectId:'A'});
    assert.equal((await chat(kami)).messages.length,0);await chat(kami,ack,403);await api(kami,post,404);
    await api(admin,grant('kami','A',150));
    assert.equal((await chat(kami)).messages.length,2);
    await new Promise(resolve=>setTimeout(resolve,200));
    assert.equal((await chat(kami)).messages.length,0);
    for(const [name,data] of Object.entries(archive)){
      const backup=fs.readdirSync(root).find(f=>f.startsWith(name+'.pre-v2-'));
      assert.equal(fs.readFileSync(path.join(root,backup),'utf8'),JSON.stringify(data));
    }
    const db=JSON.parse(fs.readFileSync(path.join(root,'council-v1.json')));
    assert.equal(db.receipts[0].actor,'gp');assert.equal(db.receipts[0].digest,'legacy');
    console.log('PASS council v2 archive migration, registry, independent approval, grants, expiry, revoke, two-way nonce restart and replay');
  }finally{if(server?.listening)await stop();fs.rmSync(root,{recursive:true,force:true});}
}
run().catch(e=>{console.error(e);process.exitCode=1;});
