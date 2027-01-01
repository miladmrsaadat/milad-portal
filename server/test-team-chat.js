'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const random=()=>require('node:crypto').randomBytes(32).toString('hex');
const root=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'team-test-'));
const kami=random(),mani=random(),sara=random(),owner=random();
Object.assign(process.env,{NODE_ENV:'production',MILAD_V7_MODE:'private',HOST:'127.0.0.1',PORT:'0',
 MILAD_RUNTIME_DIR:root,MILAD_OWNER_TOKEN:owner,TEAM_CHAT_KAMI:kami,TEAM_CHAT_MANI:mani,TEAM_CHAT_SARA:sara,
 TEAM_CHAT_MANOUCH:'',TEAM_CHAT_JB:'',KAMI_ENABLED:'0',MILAD_LOOPBACK_ONLY:'0'});
const portal=require('./index');
async function run(){
  let server,base;
  async function start(){
    server=portal.start();await require('node:events').once(server,'listening');
    base='http://127.0.0.1:'+server.address().port;
  }
  async function stop(){await new Promise(resolve=>server.close(resolve));}
  const request=(token,body,key='message-0001')=>fetch(base+'/api/v1/team-chat',{
    method:body?'POST':'GET',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json','Idempotency-Key':key},
    body:JSON.stringify(body)});
  const action={action:'send',to:'mani',task:'TEST-01',text:'سلام'};
  try {
    await start();
    for(const token of [owner,random()])assert.equal((await request(token)).status,401);
    assert.equal((await request(kami,{...action,from:'owner'})).status,422);
    assert.equal((await request(kami,{...action,to:'jb'})).status,409);
    const result=await Promise.all([request(kami,action),request(kami,action)]);
    assert.deepEqual(result.map(r=>r.status).sort(),[200,201]);
    const msg=await result[0].json();
    assert.equal(msg.id,(await result[1].json()).id);
    assert.equal(msg.received,null);
    assert.equal((await request(kami,{...action,text:'تغییر'})).status,409);
    assert.deepEqual((await(await request(sara)).json()).messages,[]);
    const ack={action:'ack',id:msg.id};
    assert.equal((await request(kami,ack)).status,403);
    const receipt=await(await request(mani,ack)).json();
    assert.ok(receipt.received);
    assert.equal((await(await request(mani,ack)).json()).received,receipt.received);
    const reply={...action,to:'kami',replyTo:msg.id,text:'رسید'};
    assert.equal((await request(mani,{...reply,task:'TEST-02'})).status,422);
    assert.equal((await request(mani,reply)).status,201);
    await stop();await start();
    const log=await(await request(kami)).json();
    assert.equal(log.messages.length,2);
    assert.equal(log.messages[1].replyTo,msg.id);
    assert.equal((await request(kami,action)).status,200);
    fs.writeFileSync(path.join(root,'reconcile-before-dispatch'),'');
    assert.equal((await request(kami,action,'message-0002')).status,423);
    console.log('PASS team chat HTTP, sender scope, deduplication, receipt, reply, restart, dispatch pause');
  }finally{if(server?.listening)await stop();fs.rmSync(root,{recursive:true,force:true});}
}
run().catch(e=>{console.error(e);process.exitCode=1;});
