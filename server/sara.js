'use strict';
// All writes, including device writes, use the portal registry transaction.
const crypto=require('node:crypto');
module.exports=function({blocked,loadDb,persistDb,withWriteLock,readJsonBody,requireIdempotency,validateTaskInput,validateTaskPatch,receipt,sha,id,now,json,error}){
  const fail=(code,status=422)=>{throw error(code,code,status)};
  const live=require('./sara-provider').liveProvider({blocked,loadDb,persistDb,withWriteLock,json,fail,now});
  const secret=()=>crypto.randomBytes(32).toString('hex');
  const lookup=(list,key)=>list.find(x=>x.id===key)||fail('not_found',404);
  const store=db=>db.sara??={schema:'milad.sara/1',devices:[],codes:[],threads:[],messages:[],memory:[],requests:{},files:[]};
  const ownerOnly=user=>{if(!['owner','synthetic-tester'].includes(user.role))fail('owner_required',403)};
  const text=(value,max=4000)=>{
    if(typeof value!=='string'||!value.trim()||value.length>max||/-----BEGIN .*PRIVATE KEY|(?:access[_-]?token|refresh[_-]?token|token|secret|api[_-]?key|password|passwd|رمز\s*عبور|گذرواژه|توکن)\s*[:=]|AIza[\w-]{20,}|sk-[\w-]{16,}|eyJ[\w-]{8,}\.[\w-]{8,}\.[\w-]{8,}|data:audio\/|Bearer\s+\S+/i.test(value))fail('invalid_text');
    return value.trim();
  };
  function eraseMemory(item,at){
    item.erasedDigests=[...new Set([item.digest,...item.history.map(h=>sha(h.text.normalize('NFC')))])];
    Object.assign(item,{text:'',history:[],deleted:true,at,revision:item.revision+1});
  }
  const matchesMemory=(m,digest)=>m.digest===digest||m.erasedDigests?.includes(digest);
  function updateReport(s,job){
    const message=s.messages.find(m=>m.operationId===job.id);
    if(message)message.state=job.status;
  }
  const hosts=new Set();
  let timer, retryMs=0;
  function active(){return [...hosts].some(host=>host.listening)}
  function complete(){
    return withWriteLock(()=>{
      if(!active())return;
      const {db}=loadDb();
      if(db.emergencyStop||!db.sara)return;
      for(const job of db.missions.filter(m=>m.type==='sara.report'&&m.status==='queued')){
        const p=db.projects.find(x=>x.id===job.projectId);
        const tasks=db.tasks.filter(t=>t.projectId===job.projectId);
        const md=value=>String(value).replace(/[\r\n]+/g,' ').replace(/([\\`*_[\]<>!])/g,'\\$1');
        db.revision++;
        if(!p)job.status='failed';
        else{
          const body=['# '+md(p.title),now(),...tasks.map(t=>'- ['+t.status+'] '+md(t.title))].join('\n');
          const file={id:id('report'),projectId:p.id,operationId:job.id,body,sha256:sha(body),createdAt:now()};
          db.sara.files.push(file);
          job.status='completed';job.fileId=file.id;
        }
        updateReport(db.sara,job);
        receipt(db,{id:job.id,type:job.type,projectId:job.projectId},job,job.status);
        persistDb(db);
      }
    });
  }
  // Keep one timer for the durable queue. Always reload after a failed write.
  function wake(){
    if(timer||!active())return;
    timer=setTimeout(async()=>{
      timer=null;
      try{
        await complete();
        retryMs=0;
      }catch{
        if(!active())return;
        retryMs=Math.min(30000,retryMs?retryMs*2:1000);
        console.warn('Report queue unavailable. Retrying in '+retryMs+'ms');
        wake();
      }
    },retryMs||300).unref();
  }
  function attach(server){
    server.once('listening',()=>{hosts.add(server);wake()});
    server.once('close',()=>{
      hosts.delete(server);
      if(!hosts.size){clearTimeout(timer);timer=null;retryMs=0}
    });
  }
  async function route(req,res,user){
    const get=req.method==='GET';
    if(!get&&req.method!=='POST')fail('method',405);
    const x=get?{}:await readJsonBody(req);
    if(['infer','stopInference'].includes(x?.action))return live.handle(x,user,res);
    if(!x||typeof x!=='object'||Array.isArray(x))fail('invalid_request');
    return withWriteLock(()=>{
      const {db}=loadDb(),s=store(db),time=Date.now();
      const device=user.role==='companion'?s.devices.find(d=>d.digest===user.digest&&!d.revoked&&d.expires>time):null;
      if(user.role==='exchange'){
        if(x.action!=='exchange'||db.emergencyStop||typeof x.code!=='string')fail('pair_denied',403);
        const code=s.codes.find(c=>c.digest===sha(x.code)&&c.expires>time);
        if(!code)fail('pair_denied',403);
        s.codes=s.codes.filter(c=>c!==code);
        const token='sara_'+secret();
        const record={id:id('device'),client:code.client,projectId:code.projectId,digest:sha(token),expires:time+7*86400000};
        s.devices.push(record);persistDb(db);
        return json(res,201,{token,projectId:record.projectId,expires:record.expires,deviceId:record.id});
      }
      if(!device)ownerOnly(user);
      const allowed=t=>!device||t.projectId===device.projectId;
      const actor=device?.id||user.id;
      if(get){
        if(req.headers['x-sara-voice']==='1'){
          if(!device)fail('native_required',403);
          const activeLease=!db.emergencyStop&&s.voice?.actor===actor&&s.voice.expires>time?s.voice.id:null;
          return json(res,200,{activeLease});
        }
        const projects=db.projects.filter(p=>!device||p.id===device.projectId).map(({id,title})=>({id,title}));
        return json(res,200,{schema:s.schema,actor,projects,providers:device||user.synthetic?{}:live.status(s),revision:db.revision,
          activeLease:!db.emergencyStop&&s.voice?.actor===actor&&s.voice.expires>time?s.voice.id:null,
          devices:device?[]:s.devices.map(({digest,...d})=>d),memory:device?[]:s.memory,
          threads:s.threads.filter(allowed),messages:s.messages.filter(allowed),
          tasks:db.tasks.filter(allowed).map(({id,title,status,revision,projectId})=>({id,title,status,revision,projectId})),
          jobs:db.missions.filter(m=>m.type==='sara.report'&&allowed(m)),files:s.files.filter(allowed),
          receipts:db.receipts.filter(r=>r.operation?.projectId&&allowed(r.operation)&&r.operation.type?.startsWith('sara.'))});
      }
      if(x.action==='revoke'){
        ownerOnly(user);lookup(s.devices,x.deviceId).revoked=true;persistDb(db);return json(res,200,{revoked:true});
      }
      if(db.emergencyStop&&x.action!=='voiceStop')fail('emergency_stop',423);
      const p=lookup(db.projects,x.projectId);
      if(!allowed(x))fail('scope_denied',403);
      if(x.action==='pair'){
        ownerOnly(user);if(!['android','windows','command'].includes(x.client))fail('unknown_client');
        const code=secret().slice(0,20);
        s.codes=s.codes.filter(c=>c.expires>time&&!(c.projectId===p.id&&c.client===x.client));
        s.codes.push({digest:sha(code),projectId:p.id,client:x.client,expires:time+120000});persistDb(db);
        return json(res,201,{code,expires:time+120000});
      }
      const key='key:'+requireIdempotency(req),fingerprint=sha({actor,x});
      const old=s.requests[key];
      if(old){
        if(old.fingerprint!==fingerprint)fail('idempotency_conflict',409);
        // A delayed replay must never reopen a released or expired microphone.
        if(x.action==='voiceStart'&&(!s.voice||s.voice.id!==old.result.leaseId||s.voice.expires<=time))
          fail('voice_expired',409);
        return json(res,200,{...old.result,replayed:true});
      }
      const at=now(),operation={id:id('op'),projectId:p.id,type:'sara.'+x.action,actor};
      const result={operationId:operation.id};
      const check=item=>{if(item.projectId!==p.id)fail('scope_denied',403);return item};
      const thread=()=>check(lookup(s.threads,x.threadId));
      const revise=item=>{if(x.revision!==item.revision)fail('stale_revision',409)};
      switch(x.action){
        // Only a coordination lease. No audio, provider key or inference goes through this API.
        case 'voiceStart':
        case 'voiceStop':{
          if(!device||!['android','windows'].includes(device.client))fail('native_required',403);
          const context=thread();
          if(x.action==='voiceStart'){
            if(x.mode!=='local_dictation'||x.consent!==true)fail('local_consent_required',403);
            if(device.expires-time<45000)fail('pair_again',403);
            if(s.voice?.expires>time)fail('voice_busy',409);
            s.voice={id:id('lease'),actor,projectId:p.id,threadId:context.id,expires:time+45000};
            result.leaseId=s.voice.id;
            result.expires=s.voice.expires;
          }else{
            if(!s.voice||s.voice.actor!==actor||s.voice.threadId!==context.id||s.voice.id!==x.leaseId)
              fail('voice_not_owned',409);
            delete s.voice;
            result.released=true;
          }
          break;
        }
        case 'thread':
          result.threadId=id('thread');
          s.threads.push({id:result.threadId,title:text(x.text,120),projectId:p.id,createdAt:at});
          break;
        case 'message':
        case 'task':
        case 'edit':
        case 'report':{
          const conversation=thread();
          if(!['gpt','gemini','local'].includes(x.route))fail('invalid_route');
          const message={id:id('msg'),actor,threadId:conversation.id,projectId:p.id,operationId:operation.id,at,route:x.route,
            text:x.action==='report'?'گزارش پروژه':text(x.text),state:x.action==='message'?'recorded':'committed'};
          if(x.action==='task'){
            if(x.attachments!=null)ownerOnly(user);
            const attachments=require('./client-contracts').validateFiles(x.attachments,fail);
            const task=validateTaskInput({attachments,title:text(x.text,300),notes:x.notes||null,projectId:p.id,priority:x.priority||'normal',dueDate:x.dueDate,category:x.category||'general'},db);
            Object.assign(task,{createdAt:at,updatedAt:at,revision:db.revision+1,watchers:['sara'],history:[{at,event:'sara.created'}]});
            if(attachments.length){
              db.captureFiles??={};
              for(const file of x.attachments)db.captureFiles[file.sha256]=file.content;
              message.attachments=attachments;
            }
            db.tasks.push(task);message.taskId=result.taskId=task.id;
          }
          if(x.action==='edit'){
            const task=check(lookup(db.tasks,x.taskId));revise(task);
            const patch=validateTaskPatch({title:x.text});
            task.history=[...(task.history||[]),{at,event:'sara.edit',from:task.title,to:patch.title}];
            Object.assign(task,patch,{revision:db.revision+1,updatedAt:at});message.taskId=result.taskId=task.id;
          }
          if(x.action==='report'){
            db.missions.push({...operation,title:'گزارش پروژه',threadId:conversation.id,createdAt:at,status:'queued'});
            message.state='queued';
          }
          result.messageId=message.id;s.messages.push(message);
          break;
        }
        case 'cancel':{
          const job=check(lookup(db.missions,x.operationId));
          if(job.type!=='sara.report'||job.status!=='queued')fail('not_queued',409);
          job.status='cancelled';updateReport(s,job);result.cancelled=job.id;break;
        }
        case 'remember':
        case 'forget':
        case 'import':
        case 'undo':{
          ownerOnly(user);
          if(x.consent!==true)fail('consent_required',403);
          if(x.action==='undo'){
            if(!x.batch)fail('invalid_batch');
            const batch=s.memory.filter(m=>m.projectId===p.id&&m.batch===x.batch&&!m.deleted);
            if(!batch.length||batch.some(m=>m.revision!==1))fail('stale_batch',409);
            for(const m of batch)eraseMemory(m,at);
            result.removed=batch.length;break;
          }
          if(x.memoryId||x.action==='forget'){
            const m=check(lookup(s.memory,x.memoryId));revise(m);
            if(m.deleted)fail('deleted',409);
            if(x.action==='forget'){eraseMemory(m,at);break;}
            else{const value=text(x.text),digest=sha(value.normalize('NFC'));
              if(s.memory.some(a=>a!==m&&a.projectId===p.id&&matchesMemory(a,digest)))fail('duplicate_memory',409);
              m.history.push({text:m.text,revision:m.revision,at:m.at});m.text=value;m.digest=digest}
            m.at=at;m.revision++;break;
          }
          const list=x.action==='import'?x.items:[x.text];
          if(!Array.isArray(list)||!list.length||list.length>100)fail('invalid_selection');
          result.added=0;result.duplicates=0;
          for(const v of list){
            const migrated=typeof v==='object'&&v!==null;
            const kind=migrated?v.kind:'note';
            if(!['note','instruction'].includes(kind))fail('invalid_kind');
            const value=text(migrated?v.text:v),digest=sha(value.normalize('NFC'));
            if(s.memory.some(m=>m.projectId===p.id&&(m.deleted||(m.kind||'note')===kind)&&(m.deleted?matchesMemory(m,digest):m.text.normalize('NFC')===value.normalize('NFC')))){
              result.duplicates++;continue;
            }
            s.memory.push({id:id('mem'),kind,projectId:p.id,batch:x.action==='import'?operation.id:null,text:value,digest,revision:1,at,history:[],modelConsent:false});
            result.added++;
          }
          break;
        }
        default:fail('unsupported_action');
      }
      db.revision++;
      const status=x.action==='report'?'queued':x.action==='message'?'recorded':'committed';
      result.receipt=receipt(db,operation,result,status);
      s.requests[key]={fingerprint,result};persistDb(db);
      if(x.action==='report')wake();
      return json(res,201,result);
    });
  }
  return {route,attach};
};
