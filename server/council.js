'use strict';
const fs=require('node:fs');
const path=require('node:path');
const {randomUUID,createHash}=require('node:crypto');

// Shared, owner-supervised workspace. Never copy private chat into the board.
const members=[
  ['kami','کامی','معماری و مشاوره'],
  ['mani','مانی','هماهنگی و تحویل'],
  ['sara','سارا','روایت و خلاقیت'],
  ['manouch','مَنوچ','پیاده‌سازی و اتوماسیون'],
  ['jb','جی‌بی','بازبینی مستقل'],
  ['codex','کودکس','توسعه و آزمون'],
  ['claude','کلاد','تحلیل و نقد']
].map(([id,name,role])=>({id,name,role}));
const statuses=['queued','accepted','working','blocked','review','done'];
const types=['idea','opinion','critique','report','decision','reply'];
const fields={
  agent:['id','name','role'],task:['id','title','owner'],
  post:['task','type','text'],status:['task','status']
};
const keyFor=id=>process.env['TEAM_CHAT_'+id.toUpperCase()]||'';
const file=runtime=>path.join(runtime,'council-v1.json');

function read(runtime) {
  let db;
  try { db=JSON.parse(fs.readFileSync(file(runtime),'utf8')); }
  catch(e) {
    if(e.code==='ENOENT')return {extra:[],tasks:[],posts:[],receipts:[]};
    throw e;
  }
  if(!['extra','tasks','posts','receipts'].every(k=>Array.isArray(db?.[k])))
    throw new Error('Unreadable council storage');
  return db;
}
function save(runtime,db) {
  fs.mkdirSync(runtime,{recursive:true,mode:0o700});
  const tmp=file(runtime)+'.'+randomUUID();
  try {
    fs.writeFileSync(tmp,JSON.stringify(db),{flag:'wx',mode:0o600,flush:true});
    fs.renameSync(tmp,file(runtime));
  } finally { fs.rmSync(tmp,{force:true}); }
}
function roster(runtime,db=read(runtime)) {
  const all=members.concat(db.extra);
  const keys=all.map(a=>keyFor(a.id));
  return all.map(({id,name,role},i)=>{
    const key=keys[i];
    const configured=/^[0-9a-f]{64}$/.test(key) &&
      ![process.env.MILAD_AUTH_TOKEN,process.env.MILAD_OWNER_TOKEN].includes(key) &&
      keys.indexOf(key)===keys.lastIndexOf(key);
    return {id,name,role,configured};
  });
}

module.exports=function council({runtime,session,secureEqual,bearer,withWriteLock,
  readJsonBody,requireIdempotency,error,json,stopped}) {
  function check(ok,code='invalid_input',status=422){
    if(!ok)throw error(code,code,status);
  }
  function text(value,max){
    check(typeof value==='string'&&value.trim()&&value.length<=max);
    return value.trim();
  }
  function authorize(req,agents){
    const token=bearer(req);
    if(token)return agents.find(a=>a.configured&&secureEqual(token,keyFor(a.id)))?.id;
    if(req.headers['sec-fetch-site']==='same-origin'&&req.headers['x-council']==='1'&&session(req))
      return 'owner';
  }
  return async (req,res)=>{
    check(req.socket.encrypted||['127.0.0.1','::1','::ffff:127.0.0.1'].includes(req.socket.remoteAddress),
      'private_tls_required',403);
    const initial=read(runtime);
    const agents=roster(runtime,initial);
    const actor=authorize(req,agents);
    check(actor,'council_auth_required',401);
    const snapshot=(status,db)=>json(res,status,{actor,agents:roster(runtime,db),tasks:db.tasks,posts:db.posts});
    if(req.method==='GET')return snapshot(200,initial);
    check(req.method==='POST','method_not_allowed',405);
    const key=requireIdempotency(req);
    const data=await readJsonBody(req);
    check(data&&typeof data==='object'&&!Array.isArray(data));
    const {action,id,task}=data;
    check(typeof action==='string'&&Object.hasOwn(fields,action));
    const expected=fields[action];
    check(expected.every(k=>typeof data[k]==='string')&&Object.keys(data).length===expected.length+1);
    const digest=createHash('sha256').update(JSON.stringify([action,...expected.map(k=>data[k])])).digest('hex');
    return withWriteLock(()=>{
      const db=read(runtime),current=roster(runtime,db);
      check(authorize(req,current)===actor,'council_auth_required',401);
      const prior=db.receipts.find(r=>r.actor===actor&&r.key===key);
      if(prior){
        check(prior.digest===digest,'idempotency_conflict',409);
        return snapshot(200,db);
      }
      check(!stopped(),'dispatch_paused',423);
      check(db.receipts.length<10000&&db.posts.length<5000,'archive_required',507);
      const at=new Date().toISOString(),admin=actor==='owner';
      if(action==='agent'){
        check(admin,'owner_required',403);
        check(/^[a-z][a-z0-9_]{0,31}$/.test(id)&&!['owner','token','port','constructor','prototype'].includes(id));
        check(current.length<100,'roster_full',409);
        check(!current.some(a=>a.id===id),'duplicate_agent',409);
        db.extra.push({id,name:text(data.name,60),role:text(data.role,120)});
      }else if(action==='task'){
        check(admin||actor==='mani','coordinator_required',403);
        check(/^[A-Za-z0-9][A-Za-z0-9._:-]{0,63}$/.test(id));
        check(current.some(a=>a.id===data.owner),'unknown_assignee');
        check(!db.tasks.some(t=>t.id===id),'duplicate_task',409);
        db.tasks.push({id,title:text(data.title,240),owner:data.owner,status:'queued',by:actor,at});
      }else{
        const target=db.tasks.find(t=>t.id===task);
        check(target,'unknown_task',404);
        if(action==='status'){
          check(statuses.includes(data.status));
          check(admin||(target.owner===actor&&target.status!=='done'&&data.status!=='done'&&data.status!=='queued'),
            'status_forbidden',403);
          target.status=data.status;
          target.updatedBy=actor;
          target.updatedAt=at;
        }else{
          check(types.includes(data.type));
          check(data.type!=='decision'||admin,'owner_required',403);
          db.posts.push({id:randomUUID(),task,from:actor,type:data.type,text:text(data.text,5000),at});
        }
      }
      db.receipts.push({actor,key,digest,at});
      save(runtime,db);
      return snapshot(201,db);
    });
  };
};
module.exports.roster=roster;
