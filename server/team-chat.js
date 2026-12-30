'use strict';
const fs = require('node:fs');
const path = require('node:path');
const {randomUUID} = require('node:crypto');

// Private transport only. Messages never execute commands or change grants.
module.exports = function teamChat({runtime, session, secureEqual, bearer, withWriteLock,
    readJsonBody, requireIdempotency, error, json, stopped}) {
  const file = path.join(runtime, 'team-chat-v1.json');
  const names = ['kami','mani','sara','manouch','jb'];
  const keys = names.map(name => process.env['TEAM_CHAT_'+name.toUpperCase()] || '');
  const enabled = names.filter((_,i) => /^[a-f0-9]{64}$/.test(keys[i]) &&
    keys.filter(k => k===keys[i]).length===1 &&
    ![process.env.MILAD_OWNER_TOKEN,process.env.MILAD_AUTH_TOKEN].includes(keys[i]));
  function check(ok, code='invalid_message', status=422) {
    if (!ok) throw error(code, code, status);
  }
  const publicMessage=({key,...message})=>message;
  function read() {
    let rows;
    try { rows=JSON.parse(fs.readFileSync(file,'utf8')); }
    catch (e) { if(e.code==='ENOENT')return []; throw e; }
    check(Array.isArray(rows),'chat_storage_error',503);
    return rows;
  }
  function save(rows) {
    fs.mkdirSync(runtime,{recursive:true,mode:0o700});
    const tmp=file+'.'+randomUUID();
    try {
      fs.writeFileSync(tmp,JSON.stringify(rows),{flag:'wx',mode:0o600,flush:true});
      fs.renameSync(tmp,file);
    } finally { fs.rmSync(tmp,{force:true}); }
  }
  return async (req,res) => {
    const local=['127.0.0.1','::1','::ffff:127.0.0.1'].includes(req.socket.remoteAddress);
    check(local || req.socket.encrypted,'private_tls_required',403);
    const token=bearer(req);
    const actor=token ? enabled.find(n=>secureEqual(token,keys[names.indexOf(n)])) :
      (req.headers['sec-fetch-site']==='same-origin' && req.headers['x-team-chat']==='1'
        && session(req) ? 'owner' : null);
    check(actor,'chat_auth_required',401);
    const visible=m=>actor==='owner'||m.to===actor||m.from===actor;
    if(req.method==='GET') {
      const rows=read().filter(visible);
      return json(res,200,{actor,enabled,messages:rows.map(publicMessage)});
    }
    check(req.method==='POST','method_not_allowed',405);
    const body=await readJsonBody(req);
    check(body && typeof body==='object' && !Array.isArray(body));
    const {action,to,task,text,replyTo=null}=body;
    const ack=action==='ack';
    check(ack || action==='send');
    const fields=ack?['action','id']:['action','to','task','text','replyTo'];
    check(Object.keys(body).every(k=>fields.includes(k)));
    const key=ack?null:requireIdempotency(req);
    return withWriteLock(()=>{
      const rows=read(), now=new Date().toISOString();
      if(ack) {
        const msg=rows.find(m=>m.id===body.id && m.to===actor);
        check(msg,'not_recipient',403);
        if(!msg.received){msg.received=now; save(rows);}
        return json(res,200,publicMessage(msg));
      }
      check(typeof task==='string' && /^[A-Za-z0-9][A-Za-z0-9._:-]{0,63}$/.test(task));
      check(typeof text==='string' && text.trim() && text.length<=3000);
      check(to!==actor && (names.includes(to)||to==='owner'));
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
        const parent=rows.find(m=>m.id===replyTo && m.task===task && m.to===actor && m.from===to);
        check(parent,'invalid_reply');
        if(!parent.received)parent.received=now;
      }
      const msg={id:randomUUID(),key,task,from:actor,to,text,replyTo,sent:now,received:null};
      rows.push(msg); save(rows);
      return json(res,201,publicMessage(msg));
    });
  };
};
