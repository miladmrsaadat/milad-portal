'use strict';
const {createHash}=require('node:crypto');
const hash=b=>createHash('sha256').update(b).digest('hex');
const clients=['sara','toop','command'];
const catalog=['prompts','skills','workflows','bots','teams','references'];
const adapters=Object.freeze({
 schema:'milad-client/1',clients,actions:['capture'],auth:'scoped-device-bearer',maxBytes:1048576,
 routes:{sara:'#/sara',news:'#/news',music:'#/music',film:'#/film',projects:'#/registry',gemini:'#/production',tasks:'#/tasks'},
 caveira:'disabled',paperclip:'disabled',liveVoice:'unverified'
});
function validateFiles(files,fail,counter={size:0}){
  if(files!=null&&(!Array.isArray(files)||files.length>20))fail('invalid_attachment');
  return (files||[]).map(a=>{
     if(!a||typeof a.content!=='string'||typeof a.name!=='string'||/[\x00-\x1f/:\\]/.test(a.name)||a.name==='.'||a.name==='..')fail('unsafe_file');
     const bytes=Buffer.from(a.content,'base64');counter.size+=bytes.length;
     if(counter.size>adapters.maxBytes||bytes.toString('base64')!==a.content||bytes.length!==a.size||hash(bytes)!==a.sha256)fail('invalid_file_hash');
     return {name:a.name,sha256:a.sha256,size:a.size,type:'application/octet-stream'};
   });
}
function capture({db,project,input,add,validateTaskInput,fail,now,agents},preview=false){
 const batch=input.batch;
 if(!batch||batch.schema!=='milad-capture/1'||!clients.includes(batch.client)||batch.projectId!==project.id||
   !Array.isArray(batch.items)||!batch.items.length||batch.items.length>50)fail('invalid_capture');
 const ids=new Set(),pending=[];
 const counter={size:0};
 for(const row of batch.items){
   if(!row||typeof row.id!=='string'||!/^[a-zA-Z0-9_-]{1,60}$/.test(row.id)||ids.has(row.id))fail('invalid_capture_id');
   ids.add(row.id);
   const id='tsk_'+hash(JSON.stringify([batch.client,project.id,row.id])).slice(0,40);
   if(row.attachments!=null&&!Array.isArray(row.attachments))fail('invalid_attachment');
   const attachments=validateFiles(row.attachments,fail,counter);
   const agent=agents.includes(row.agent)?row.agent:null;
   const fingerprint=hash(JSON.stringify(row));
   const previous=db.tasks.find(x=>x.id===id);
   if(previous){
     if(previous.captureHash!==fingerprint)fail('capture_conflict',409);
     continue;
   }
   const task=validateTaskInput({id,title:row.title,projectId:project.id,kind:row.kind,category:row.category||'general',priority:row.priority,dueDate:row.dueDate,notes:row.notes,attachments,responsibleAgent:agent,status:agent?'assigned':'draft'},db);
   if(task.dueDate&&(!Number.isFinite(Date.parse(task.dueDate))||new Date(task.dueDate).toISOString().slice(0,10)!==task.dueDate))fail('invalid_date');
   Object.assign(task,{watchers:['sara'],captureHash:fingerprint,client:batch.client,createdAt:now(),updatedAt:now(),revision:db.revision+1});
   pending.push({task,files:row.attachments||[]});
 }
 if(!preview)for(const {task,files} of pending){
   db.captureFiles??={};
   for(const a of files)db.captureFiles[a.sha256]=a.content;
   db.tasks.push(task);add('assigned',{taskId:task.id,text:task.title,agent:task.responsibleAgent,client:task.client});
 }
 return {accepted:pending.length,duplicates:batch.items.length-pending.length,unassigned:pending.filter(v=>!v.task.responsibleAgent).length,bytes:counter.size};
}
function registerDevice({input,project,db,fail,add}){
 db.devices??=[];
 if(!clients.includes(input.client)||!/^[a-f0-9]{64}$/.test(input.deviceHash)||!['pair','revoke'].includes(input.action))fail('invalid_device');
 const prev=db.devices.find(d=>d.digest===input.deviceHash);
 if(input.action==='pair'){
   if(prev)fail('already_paired',409);
   db.devices.push({digest:input.deviceHash,projectId:project.id,client:input.client,expires:Date.now()+86400000,revoked:false});
 }else{
   if(!prev||prev.projectId!==project.id||prev.client!==input.client)fail('unknown_device',404);
   prev.revoked=true;
 }
 add('device',{client:input.client,status:input.action,reference:input.deviceHash.slice(0,12)});
}
function prompt({input,project,entries,add,fail,stringField}){
 if(project.kind!=='prompt')fail('wrong_project_kind');
 const records=entries.filter(v=>v.projectId===project.id&&v.type==='catalog');
 if(input.action==='catalogReview'){
   const v=records.find(row=>row.id===input.entryId);
   if(!v||v.hash!==input.hash||!['reviewed','quarantined'].includes(input.status))fail('invalid_review');
   if(input.confirmed!==true)fail('review_required');
   add('catalogReview',{entryId:v.id,hash:v.hash,status:input.status});
   return;
 }
 if(!catalog.includes(input.kind)||input.rights!==true)fail('rights_required');
 if(typeof input.text!=='string'||input.text.length>16000)fail('invalid_text');
 const details=require('./library').details(input,project,entries,fail);
 const text=input.text,source=stringField(input,'source',400,true);
 const revision=stringField(input,'revision',100,true),license=stringField(input,'license',128,true);
 const title=input.title?stringField(input,'title',120,true):null;
 const topic=input.topic||'other';
 if(!['suno','video','image','software','writing','other'].includes(topic))fail('invalid_topic');
 if(source!=='local'){
   let url;
   try{url=new URL(source)}catch{fail('invalid_prompt')}
   if(url.protocol!=='https:'||url.username||url.password||/[\s\\]/.test(source))fail('invalid_prompt');
 }
 if([text,title,source,revision,license,details.description,...details.tags].some(s=>/-----BEGIN .*PRIVATE KEY|(?:api[-_]?key|password|access_token)\s*[:=]\s*\S+/i.test(s)))fail('invalid_prompt');
 const sourceId=source==='local'?stringField(input,'title',120,true):source;
 const previous=records.findLast(v=>v.kind===input.kind&&(v.sourceId||v.source)===sourceId);
 if(records.some(v=>v.kind===input.kind&&(v.sourceId||v.source)===sourceId&&v.revision===revision))fail('duplicate_revision',409);
 if(input.parent!=null&&previous?.id!==input.parent)fail('stale_prompt',409);
 add('catalog',{kind:input.kind,title,topic,text,source,sourceId,revision,license,...details,textHash:hash(text),hash:hash(JSON.stringify([project.id,input.kind,title,topic,text,source,revision,license,details])),
    parent:previous?.id||null,status:'quarantined'});
}
module.exports={adapters,capture,registerDevice,prompt};

module.exports.validateFiles=validateFiles;
