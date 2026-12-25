'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),crypto=require('node:crypto');
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'sara-gateway-'));
const owner=crypto.randomUUID();
Object.assign(process.env,{MILAD_RUNTIME_DIR:dir,MILAD_OWNER_TOKEN:owner,MILAD_V7_MODE:'private',NODE_ENV:'production',HOST:'127.0.0.1',PORT:'0'});
const app=require('./index');
let server,base;
async function start(){
 server=app.start();await new Promise(r=>server.once('listening',r));
 base='http://127.0.0.1:'+server.address().port;
}
async function call(token,body,status=200,key=crypto.randomUUID()){
 const headers={'content-type':'application/json','idempotency-key':key};
 if(token)headers.authorization='Bearer '+token;
 else headers['x-sara-pair']='1';
 const res=await fetch(base+'/api/v1/sara',{method:body?'POST':'GET',headers,body:body?JSON.stringify(body):undefined});
 const data=await res.json();
 assert.equal(res.status,status,data.error||body?.action);return data;
}
async function test(){
 await start();
 const db=app.loadDb().db;db.projects.push({id:'alpha',title:'یک'},{id:'beta',title:'دو'});app.persistDb(db);
 const input={projectId:'alpha',route:'local'};
 const devices=[];
 for(const client of ['windows','android','command']){
   const {code}=await call(owner,{...input,action:'pair',client},201);
   devices.push(await call(null,{action:'exchange',code},201));
   await call(null,{action:'exchange',code},403);
 }
 const [win,phone,cmd]=devices.map(d=>d.token);
 assert.equal((await call(phone)).projects.length,1);
 await call(phone,{action:'thread',projectId:'beta',text:'x'},403);
 input.threadId=(await call(cmd,{...input,action:'thread',text:'گفتگو'},201)).threadId;
 const file={name:'گزارش.txt',content:Buffer.from('test').toString('base64'),size:4,sha256:crypto.createHash('sha256').update('test').digest('hex')};
 const task={...input,action:'task',text:'بارگذاری',attachments:[file]};
 await call(phone,task,403);
 await call(owner,{...task,attachments:[{...file,sha256:'f'.repeat(64)}]},422);
 await call(owner,{...task,attachments:[{...file,name:'../test'}]},422);
 assert.equal(app.loadDb().db.tasks.length,0);
 const key=crypto.randomUUID(),work={...input,action:'task',text:'آزمون'};
 // Drop the client socket only after the registry has committed, without
 // ever forwarding the HTTP status or receipt to the sending client.
 const proxy=require('node:http').createServer(async(req,res)=>{
   let raw='';for await(const part of req)raw+=part;
   const upstream=await fetch(base+'/api/v1/sara',{method:'POST',headers:{
     authorization:req.headers.authorization,'idempotency-key':req.headers['idempotency-key'],
     'content-type':'application/json'},body:raw});
   assert.equal(upstream.status,201);await upstream.text();
   res.destroy();
 });
 await new Promise(r=>proxy.listen(0,'127.0.0.1',r));
 try{
   await assert.rejects(fetch('http://127.0.0.1:'+proxy.address().port+'/',{method:'POST',
     headers:{authorization:'Bearer '+cmd,'idempotency-key':key},body:JSON.stringify(work)}));
   assert.equal(app.loadDb().db.tasks.length,1);
 }finally{await new Promise(r=>proxy.close(r))}

 await new Promise(r=>server.close(r));await assert.rejects(fetch(base+'/api/v1/sara'));await start();
 const retry=await call(cmd,work,200,key);assert(retry.replayed);
 await call(cmd,{...work,text:'تغییر'},409,key);
 const state=await call(win);assert.equal(state.tasks.length,1);
 const edit={...work,action:'edit',taskId:retry.taskId,text:'اصلاح',revision:state.tasks[0].revision};
 await call(win,edit,201);await call(win,edit,409);
 assert.equal((await call(phone)).tasks[0].title,'اصلاح');
 const job=await call(phone,{...input,action:'report'},201);
 await new Promise(r=>server.close(r));await start();
 await new Promise(r=>setTimeout(r,600));
 const result=await call(owner);assert.equal(result.files[0].operationId,job.operationId);
 assert.match(result.files[0].body,/اصلاح/);
 assert.equal(result.jobs[0].status,'completed');
 assert.equal(result.messages.find(m=>m.operationId===job.operationId).state,'completed');
 const cancel=await call(win,{...input,action:'report'},201);
 await call(win,{...input,action:'cancel',operationId:cancel.operationId},201);
 assert.equal((await call(win)).messages.find(m=>m.operationId===cancel.operationId).state,'cancelled');
 const memory={...input,action:'import',items:['یادداشت','یادداشت'],consent:true};
 await call(owner,{...memory,consent:false},403);
 await call(phone,memory,403);
 await call(owner,{...memory,items:[{kind:'note',text:'توکن: test-only'}]},422);
 await call(owner,{...memory,items:[{kind:'executable',text:'no execution'}]},422);
 const batch=await call(owner,memory,201);assert.equal(batch.duplicates,1);
 await call(owner,{...input,projectId:'beta',action:'undo',consent:true,batch:batch.operationId},409);
 await call(owner,{...input,action:'undo',consent:true,batch:batch.operationId},201);
 assert.equal((await call(owner,memory,201)).added,0);
 const note=await call(owner,{...input,action:'remember',text:'نسخه اول',consent:true},201);
 const m=(await call(owner)).memory.find(x=>!x.deleted);
 assert(m&&note.added===1);
 const change={...input,memoryId:m.id,revision:m.revision,action:'remember',text:'نسخه دوم',consent:true};
 await call(owner,change,201);await call(owner,change,409);
 assert.equal((await call(owner)).memory.find(x=>x.id===m.id).history.length,1);
 await call(owner,{...change,action:'forget',revision:2},201);
 assert.equal((await call(owner,{...memory,items:[change.text]},201)).added,0);
 assert.equal((await call(owner,{...memory,items:['نسخه اول']},201)).added,0);
 const tombstone=(await call(owner)).memory.find(v=>v.id===m.id);
 assert.equal(tombstone.text,'');assert.deepEqual(tombstone.history,[]);
 assert.equal((await call(owner,{...memory,projectId:'beta',items:['نسخه اول']},201)).added,1);
 const expiry=app.loadDb().db;
 expiry.sara.devices.find(d=>d.id===devices[2].deviceId).expires=Date.now()-1;
 app.persistDb(expiry);
 await call(cmd,null,403);
 await call(owner,{action:'revoke',deviceId:devices[0].deviceId});
 await call(win,null,403);
 const halted=app.loadDb().db;halted.emergencyStop=true;app.persistDb(halted);
 await call(phone,work,423);
 console.log(JSON.stringify({at:new Date(),test:'loopback',thread:input.threadId,task:retry.taskId,afterRetry:state.tasks.length,report:job.operationId,files:result.files.length,receipts:result.receipts.length}));
}
test().finally(()=>{server?.close();fs.rmSync(dir,{recursive:true,force:true})});
