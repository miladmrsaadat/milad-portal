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
 const key=crypto.randomUUID(),work={...input,action:'task',text:'آزمون'};
 await call(cmd,work,201,key); // Discard response before a restart.
 await new Promise(r=>server.close(r));await assert.rejects(fetch(base+'/api/v1/sara'));await start();
 const retry=await call(cmd,work,200,key);assert(retry.replayed);
 await call(cmd,{...work,text:'تغییر'},409,key);
 const state=await call(win);assert.equal(state.tasks.length,1);
 const edit={...work,action:'edit',taskId:retry.taskId,text:'اصلاح',revision:state.tasks[0].revision};
 await call(win,edit,201);await call(win,edit,409);
 assert.equal((await call(phone)).tasks[0].title,'اصلاح');
 const job=await call(phone,{...input,action:'report'},201);
 await new Promise(r=>setTimeout(r,600));
 const result=await call(owner);assert.equal(result.files[0].operationId,job.operationId);
 assert.match(result.files[0].body,/اصلاح/);
 assert.equal(result.jobs[0].status,'completed');
 const cancel=await call(win,{...input,action:'report'},201);
 await call(win,{...input,action:'cancel',operationId:cancel.operationId},201);
 const memory={...input,action:'import',items:['یادداشت','یادداشت'],consent:true};
 await call(owner,{...memory,consent:false},403);
 await call(phone,memory,403);
 const batch=await call(owner,memory,201);assert.equal(batch.duplicates,1);
 await call(owner,{...input,projectId:'beta',action:'undo',consent:true,batch:batch.operationId},409);
 await call(owner,{...input,action:'undo',consent:true,batch:batch.operationId},201);
 assert.equal((await call(owner,memory,201)).added,0);
 await call(owner,{action:'revoke',deviceId:devices[0].deviceId});
 await call(win,null,403);
 const halted=app.loadDb().db;halted.emergencyStop=true;app.persistDb(halted);
 await call(phone,work,423);
 console.log(JSON.stringify({at:new Date(),test:'loopback',thread:input.threadId,task:retry.taskId,afterRetry:state.tasks.length,report:job.operationId,files:result.files.length,receipts:result.receipts.length}));
}
test().finally(()=>{server?.close();fs.rmSync(dir,{recursive:true,force:true})});
