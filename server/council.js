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
  ['gp','جی‌پی','بازبینی مستقل'],
  ['codex','کودکس','توسعه و آزمون'],
  ['antigravity','Antigravity','اجرای تخصصی'],
  ['claude','کلاد','تحلیل و نقد']
].map(([id,name,role])=>({id,name,role}));
const statuses=['queued','accepted','working','blocked','review','done'];
const types=['idea','opinion','critique','report','decision','reply'];
const fields={
  grant:['agentId','projectId','expiresAt'],revoke:['agentId','projectId'],
  edit:['task','title','owner','revision'],agent:['id','name','role'],task:['id','title','owner'],
  post:['task','type','text'],status:['task','status']
};
const {identity,keyFor,migrate,archive,allowed,visible}=require('./council-scope');
const file=runtime=>path.join(runtime,'council-v1.json');

function read(runtime) {
  let db;
  try { db=JSON.parse(fs.readFileSync(file(runtime),'utf8')); }
  catch(e) {
    if(e.code==='ENOENT')return {schemaVersion:2,grants:[],extra:[],tasks:[],posts:[],receipts:[]};
    throw e;
  }
  if(!['extra','tasks','posts','receipts'].every(k=>Array.isArray(db?.[k])))
    throw new Error('Unreadable council storage');
  return migrate(db);
}
function save(runtime,db) {
  fs.mkdirSync(runtime,{recursive:true,mode:0o700});
  const tmp=file(runtime)+'.'+randomUUID();
  try {
    fs.writeFileSync(tmp,JSON.stringify(db),{flag:'wx',mode:0o600,flush:true});
    if(db.needsBackup)archive(file(runtime));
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
    return {id,name,role,configured,connection:configured?'configured':'offline',connectionVerifiedAt:null};
  });
}

module.exports=function council({runtime,session,secureEqual,bearer,withWriteLock,
  readJsonBody,requireIdempotency,error,json,stopped,projects}) {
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
    function snapshot(status,db,receipt){
      const registry=projects();
      const tasks=db.tasks.filter(t=>visible(db,actor,t,registry)).map(t=>({
        ...t,needsMatch:!registry.some(p=>p.id===t.projectId)
      }));
      const ids=new Set(tasks.map(t=>t.id));
      return json(res,status,{
        schemaVersion:2,actor,agents:roster(runtime,db),tasks,posts:db.posts.filter(p=>ids.has(p.task)),
        projects:registry.filter(p=>allowed(db,actor,p.id,registry)),
        grants:actor==='owner'?db.grants:undefined,
        receipt:receipt&&{receiptId:receipt.receiptId,operationId:receipt.operationId,at:receipt.at}
      });
    }
    if(req.method==='GET')return snapshot(200,initial);
    check(req.method==='POST','method_not_allowed',405);
    const key=requireIdempotency(req);
    const data=await readJsonBody(req);
    check(data&&typeof data==='object'&&!Array.isArray(data));
    const {action,id,task}=data;
    check(typeof action==='string'&&Object.hasOwn(fields,action));
    const expected=fields[action];
    const metadata=['projectId','executorId','priority','dependencies','characters','reference','nextAction',
      'minutes','artifactSha','artifactLink','fileVersion'];
    const extra=(action==='task'||action==='edit')?metadata:action==='post'?['replyTo']:action==='status'?['revision']:[];
    check(expected.every(k=>typeof data[k]==='string')&&
      Object.keys(data).every(k=>k==='action'||expected.includes(k)||extra.includes(k)));
    const optional=extra.filter(k=>Object.hasOwn(data,k));
    check(optional.every(k=>typeof data[k]==='string'));
    const payload=[action,...expected.map(k=>data[k]),...optional.map(k=>[k,data[k]])];
    const digest=createHash('sha256').update(JSON.stringify(payload)).digest('hex');
    return withWriteLock(()=>{
      const db=read(runtime),current=roster(runtime,db);
      check(authorize(req,current)===actor,'council_auth_required',401);
      const prior=db.receipts.find(r=>r.actor===actor&&r.key===key);
      if(prior){
        check(prior.digest===digest,'idempotency_conflict',409);
        return snapshot(200,db,prior);
      }
      check(!stopped(),'dispatch_paused',423);
      check(db.receipts.length<10000&&db.posts.length<5000,'archive_required',507);
      const at=new Date().toISOString(),admin=actor==='owner';
      const registry=projects();
      const operationId=randomUUID(),receiptId=randomUUID();
      const receipt={actor,key,digest,at,operationId,receiptId,action};
      let changed;
      if(action==='grant'||action==='revoke'){
        check(admin,'owner_required',403);
        const {agentId,projectId,expiresAt}=data;
        check(current.some(a=>a.id===agentId));
        const grant=db.grants.find(g=>g.actor===agentId&&g.projectId===projectId);
        if(action==='revoke'){
          check(grant,'missing_grant',404);
          grant.revokedAt=at;
        }else{
          check(registry.some(p=>p.id===projectId),'unknown_project');
          const duration=Date.parse(expiresAt)-Date.now();
          check(duration>0&&duration<=30*86400000,'invalid_expiry');
          const update={actor:agentId,projectId,expiresAt,grantedAt:at,revokedAt:null};
          if(grant)Object.assign(grant,update);else db.grants.push(update);
        }
        Object.assign(receipt,{agentId,projectId,expiresAt});
      }else if(action==='agent'){
        check(admin,'owner_required',403);
        check(/^[a-z][a-z0-9_]{0,31}$/.test(id)&&!['jb','owner','token','port','constructor','prototype'].includes(id));
        check(current.length<100,'roster_full',409);
        check(!current.some(a=>a.id===id),'duplicate_agent',409);
        db.extra.push({id,name:text(data.name,60),role:text(data.role,120)});
      }else if(action==='task'||action==='edit'){
        const edit=action==='edit';
        check(admin||(!edit&&actor==='mani'),'coordinator_required',403);
        const target=edit?db.tasks.find(t=>t.id===task):{id,taskId:id,status:'queued',by:actor,at,
          audit:[],revision:0,correlationId:randomUUID()};
        check(target,'unknown_task',404);
        if(edit){
          check(String(target.revision)===data.revision,'stale_revision',409);
          check(!target.projectId||!data.projectId||target.projectId===data.projectId,'project_locked',409);
        }else{
          check(/^[A-Za-z0-9][A-Za-z0-9._:-]{0,63}$/.test(id));
          check(!db.tasks.some(t=>t.id===id),'duplicate_task',409);
        }
        const projectId=data.projectId||target.projectId||null;
        const project=registry.find(p=>p.id===projectId);
        if(projectId){
          check(allowed(db,actor,projectId,registry),'scope_required',403);
          check(project,'unknown_project');
        }
        const agentId=identity(data.owner),executorId=identity(data.executorId??target.executorId)||null;
        check(current.some(a=>a.id===agentId)&&(!executorId||current.some(a=>a.id===executorId)),'unknown_assignee');
        Object.assign(target,{title:text(data.title,240),owner:agentId,agentId,executorId,projectId,
          projectTitle:project?.title||null,scope:projectId?'project':'shared',approvedBy:null});
        if(edit&&target.status==='done')target.status='review';
        for(const k of optional){
          if(['projectId','executorId'].includes(k))continue;
          check(data[k].length<=1200);
          target[k]=data[k].trim();
        }
        if(target.priority)check(['P0','P1','P2'].includes(target.priority));
        if(target.artifactSha)check(/^[0-9a-f]{64}$/.test(target.artifactSha));
        for(const url of [target.artifactLink,target.reference].filter(Boolean)){
          check(URL.canParse(url)&&new URL(url).protocol==='https:'&&!new URL(url).username&&!new URL(url).password);
        }
        if(!edit)db.tasks.push(target);
        changed=target;
      }else{
        const target=db.tasks.find(t=>t.id===task);
        check(target&&visible(db,actor,target,registry),'unknown_task',404);
        changed=target;
        if(action==='status'){
          check(statuses.includes(data.status));
          check(admin||(target.owner===actor&&target.status!=='done'&&data.status!=='done'&&data.status!=='queued'),
            'status_forbidden',403);
          if(data.revision)check(String(target.revision)===data.revision,'stale_revision',409);
          if(data.status==='done'){
            check(target.status==='review'&&target.updatedBy!==actor&&data.revision,'independent_review_required',409);
            target.approvedBy=actor;
          }else target.approvedBy=null;
          target.status=data.status;
          target.updatedBy=actor;
          target.updatedAt=at;
        }else{
          check(types.includes(data.type));
          check(data.type!=='decision'||admin,'owner_required',403);
          if(data.replyTo)check(db.posts.some(p=>p.id===data.replyTo&&p.task===task),'invalid_reply');
          db.posts.push({id:randomUUID(),task,replyTo:data.replyTo||null,receiptId,from:actor,type:data.type,text:text(data.text,5000),at});
        }
      }
      if(changed){
        changed.revision++;
        changed.receiptId=receiptId;
        changed.operationId=operationId;
        receipt.taskId=changed.id;
        const {audit,...version}=changed;
        audit.push({action,actor,at,revision:changed.revision,operationId,receiptId,status:changed.status,
          ...(['edit','task'].includes(action)?{version}:{})});
        if(action==='edit'){
          changed.updatedBy=actor;
          changed.updatedAt=at;
        }
      }
      db.receipts.push(receipt);
      save(runtime,db);
      return snapshot(201,db,receipt);
    });
  };
};
module.exports.roster=roster;
module.exports.read=read;
