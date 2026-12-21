'use strict';
// Exercise a real write denial on a disposable directory. No owner data.
const {strict: assert} = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {randomUUID} = require('node:crypto');
const {setTimeout: delay} = require('node:timers/promises');
const {once} = require('node:events');
if (process.platform !== 'linux' || process.getuid() === 0)
  throw new Error('Run as an ordinary Linux user on a filesystem with POSIX permissions');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'milad-write-'));
const token = randomUUID();
Object.assign(process.env, {MILAD_RUNTIME_DIR:dir, MILAD_OWNER_TOKEN:token,
  MILAD_V7_MODE:'private', NODE_ENV:'production', HOST:'127.0.0.1', PORT:'0'});
const app = require(path.resolve(process.env.KIT_DIR || path.join(__dirname,'../..'), 'server/index.js'));
let server;
async function start() {
  server = app.start();
  await once(server, 'listening');
}
async function stop() {
  if (server?.listening) await new Promise(resolve => server.close(resolve));
}
async function send(action, fields, key=randomUUID(), expected=201) {
  const res = await fetch('http://127.0.0.1:'+server.address().port+'/api/v1/sara', {
    method:'POST', headers:{authorization:'Bearer '+token,'content-type':'application/json','idempotency-key':key},
    body:JSON.stringify({action, projectId:'local', route:'local', ...fields})
  });
  assert.equal(res.status, expected);
  return res.json();
}
async function run() {
  const initial = app.loadDb().db;
  initial.projects.push({id:'local',title:'آزمون بازیابی'});
  app.persistDb(initial);
  await start();
  const {threadId} = await send('thread',{text:'گزارش'});
  const taskKey = randomUUID(), task = {threadId,text:'بازگشت پس از قطع نوشتن'};
  fs.chmodSync(dir,0o500);
  await send('task',task,taskKey,500);
  assert.equal(app.loadDb().db.tasks.length,0);
  fs.chmodSync(dir,0o700);
  await send('task',task,taskKey);
  const key = randomUUID();
  const {operationId} = await send('report',{threadId},key);
  fs.chmodSync(dir,0o500);
  await delay(900);
  await stop();
  const pending = app.loadDb().db;
  assert.equal(pending.missions.find(m=>m.id===operationId).status,'queued');
  assert.equal(pending.sara.files.length,0);
  fs.chmodSync(dir,0o700);
  await start();
  for(let i=0;i<40 && !app.loadDb().db.sara.files.length;i++) await delay(100);
  const replay = await send('report',{threadId},key,200);
  assert.equal(replay.operationId,operationId);
  assert.equal(replay.replayed,true);
  const db = app.loadDb().db;
  assert.equal(db.tasks.length,1);
  assert.equal(db.missions.length,1);
  assert.equal(db.missions[0].status,'completed');
  assert.equal(db.sara.files.length,1);
  assert.equal(db.sara.files[0].operationId,operationId);
  assert.ok(db.sara.files[0].body.includes(task.text));
  const second=await send('report',{threadId});
  fs.chmodSync(dir,0o500);
  await delay(850);
  const count=()=>app.loadDb().db.sara.files.filter(f=>f.operationId===second.operationId).length;
  assert.equal(count(),0);
  fs.chmodSync(dir,0o700);
  for(let n=0;n<30&&!count();n++)await delay(100);
  assert.equal(count(),1,'worker must recover without another request or restart');
  // Cancel during a retry interval. Other outstanding jobs should still finish
  // once, even when replayed while the worker is sleeping.
  const batch=await Promise.all(Array.from({length:4},async()=>{
    const key=randomUUID();
    return {key,job:await send('report',{threadId},key)};
  }));
  fs.chmodSync(dir,0o500);
  await delay(700);
  fs.chmodSync(dir,0o700);
  await send('cancel',{threadId,operationId:batch[0].job.operationId});
  for(const {key,job} of batch){
    assert.equal((await send('report',{threadId},key,200)).operationId,job.operationId);
  }
  for(let i=0;i<40&&app.loadDb().db.sara.files.length<5;i++)await delay(100);
  const recovered=app.loadDb().db;
  assert.equal(recovered.sara.files.length,5);
  for(const [index,{job}] of batch.entries()){
    const expected=index===0?'cancelled':'completed';
    assert.equal(recovered.sara.messages.find(m=>m.operationId===job.operationId).state,expected);
    assert.equal(recovered.missions.find(m=>m.id===job.operationId).status,expected);
    assert.equal(recovered.sara.files.filter(f=>f.operationId===job.operationId).length,index===0?0:1);
  }
  console.log('PASS concurrent recovery, cancellation and idempotent replay while queued');
  const third=await send('report',{threadId});
  fs.chmodSync(dir,0o500);
  await delay(800);
  await stop();
  fs.chmodSync(dir,0o700);
  await delay(1100);
  const stopped=app.loadDb().db;
  assert.equal(stopped.missions.find(m=>m.id===third.operationId).status,'queued');
  stopped.emergencyStop=true;
  app.persistDb(stopped);
  await start();
  await delay(600);
  assert.equal(app.loadDb().db.sara.files.length,5);
  console.log('PASS automatic recovery without restart, no work after shutdown or emergency stop');
  console.log('PASS denied writes on task and report, restart after restoring access, replay, one task and one report file');
}
run().finally(async ()=>{
  fs.chmodSync(dir,0o700);
  await stop();
  fs.rmSync(dir,{recursive:true,force:true});
});
