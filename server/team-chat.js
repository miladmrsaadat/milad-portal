'use strict';
const fs = require('node:fs');
const path = require('node:path');
const {identity,keyFor,archive,allowed}=require('./council-scope');
const {randomUUID} = require('node:crypto');

// Private transport only. Messages never execute commands or change grants.
module.exports = function teamChat({runtime, session, secureEqual, bearer, withWriteLock,
    readJsonBody, requireIdempotency, error, json, stopped, projects}) {
  const file = path.join(runtime, 'team-chat-v1.json');
  function check(ok, code='invalid_message', status=422) {
    if (!ok) throw error(code, code, status);
  }
  const publicMessage=({key,...message})=>message;
  function read() {
    let rows;
    try { rows=JSON.parse(fs.readFileSync(file,'utf8')); }
    catch (e) { if(e.code==='ENOENT')return []; throw e; }
    check(Array.isArray(rows),'chat_storage_error',503);
    for(const m of rows){
      if(m.from==='jb'||m.to==='jb'){
        rows.needsBackup=true;
        m.from=identity(m.from);
        m.to=identity(m.to);
      }
    }
    return rows;
  }
  function save(rows) {
    fs.mkdirSync(runtime,{recursive:true,mode:0o700});
    const tmp=file+'.'+randomUUID();
    try {
      fs.writeFileSync(tmp,JSON.stringify(rows),{flag:'wx',mode:0o600,flush:true});
      if(rows.needsBackup)archive(file);
      fs.renameSync(tmp,file);
    } finally { fs.rmSync(tmp,{force:true}); }
  }
  return async (req,res) => {
    const local=['127.0.0.1','::1','::ffff:127.0.0.1'].includes(req.socket.remoteAddress);
    check(local || req.socket.encrypted,'private_tls_required',403);
    const roster=require('./council').roster(runtime);
    const names=roster.map(a=>a.id);
    const enabled=roster.filter(a=>a.configured).map(a=>a.id);
    const keys=names.map(keyFor);
    const token=bearer(req);
    const actor=token ? enabled.find(n=>secureEqual(token,keys[names.indexOf(n)])) :
      (req.headers['sec-fetch-site']==='same-origin' && req.headers['x-team-chat']==='1'
        && session(req) ? 'owner' : null);
    check(actor,'chat_auth_required',401);
    function scope(){
      const db=require('./council').read(runtime), registry=projects();
      const indexed=new Map(db.tasks.map(t=>[t.id,t]));
      function permitted(who,m){
        if(who==='owner')return true;
        const t=indexed.get(m.task);
        const projectId=m.projectId||t?.projectId;
        if(!projectId)return true;
        return projectId===t?.projectId && allowed(db,who,projectId,registry);
      }
      return {indexed,permitted,visible:m=>actor==='owner'||((m.to===actor||m.from===actor)&&permitted(actor,m))};
    }
    if(req.method==='GET') {
      const rows=read().filter(scope().visible);
      return json(res,200,{actor,enabled,roster,messages:rows.map(publicMessage)});
    }
    check(req.method==='POST','method_not_allowed',405);
    const body=await readJsonBody(req);
    check(body && typeof body==='object' && !Array.isArray(body));
    const {action,task,text,replyTo=null}=body,to=identity(body.to);
    const ack=action==='ack';
    check(ack || action==='send');
    const fields=ack?['action','id']:['action','to','task','text','replyTo','projectId','correlationId'];
    check(Object.keys(body).every(k=>fields.includes(k)));
    const key=ack?null:requireIdempotency(req);
    return withWriteLock(()=>{
      const rows=read(), now=new Date().toISOString();
      const {indexed,visible,permitted}=scope();
      if(actor==='owner')check(session(req),'chat_auth_required',401);
      if(ack) {
        const msg=rows.find(m=>m.id===body.id && m.to===actor && visible(m));
        check(msg,'not_recipient',403);
        if(!msg.received){msg.received=now; save(rows);}
        return json(res,200,publicMessage(msg));
      }
      check(typeof task==='string' && /^[A-Za-z0-9][A-Za-z0-9._:-]{0,63}$/.test(task));
      check(typeof text==='string' && text.trim() && text.length<=3000);
      check(to!==actor && (names.includes(to)||to==='owner'));
      const target=indexed.get(task),projectId=target?.projectId||null;
      const correlationId=target?.correlationId||null;
      check(permitted(actor,{task})&&permitted(to,{task}),'scope_required',403);
      check((body.projectId===undefined||body.projectId===projectId)&&
        (body.correlationId===undefined||body.correlationId===correlationId),'task_mismatch',409);
      const prev=rows.find(m=>m.from===actor&&m.key===key);
      if(prev) {
        check(prev.task===task && prev.to===to && prev.text===text && prev.replyTo===replyTo,
          'idempotency_conflict',409);
        return json(res,200,publicMessage(prev));
      }
      check(to==='owner'||enabled.includes(to),'recipient_unconfigured',409);
      check(!stopped(),'dispatch_paused',423);
      check(rows.length<5000,'archive_required',507);
      if(replyTo!==null) {
        const parent=rows.find(m=>m.id===replyTo && visible(m) && m.task===task && m.to===actor && m.from===to);
        check(parent,'invalid_reply');
        if(!parent.received)parent.received=now;
      }
      const msg={id:randomUUID(),receiptId:randomUUID(),projectId,correlationId,key,task,from:actor,to,text,replyTo,sent:now,received:null};
      rows.push(msg); save(rows);
      return json(res,201,publicMessage(msg));
    });
  };
};
