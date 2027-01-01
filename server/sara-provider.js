'use strict';
// An owner may authorize one attempt on an already recorded message. Never
// replay after a timeout, lost response or restart. No history is sent.
function config(route, env=process.env) {
  if(!['gpt','gemini'].includes(route))return null;
  const prefix='MILAD_SARA_'+route.toUpperCase()+'_';
  const model=env[prefix+'MODEL'], key=env[prefix+'KEY'];
  const limit=Number(env[prefix+'MAX_CALLS']);
  if(!key||!/^[-a-zA-Z0-9._]{1,90}$/.test(model||'')||!Number.isSafeInteger(limit)||limit<1)return null;
  return {route,model,key,limit};
}
async function generate({route,model,key},text,signal,request=fetch) {
  const gpt=route==='gpt';
  const url=gpt?'https://api.openai.com/v1/responses':
    'https://generativelanguage.googleapis.com/v1beta/models/'+model+':generateContent';
  const body=gpt?{model,input:text,store:false,max_output_tokens:512}:
    {contents:[{role:'user',parts:[{text}]}],generationConfig:{maxOutputTokens:512}};
  const response=await request(url,{method:'POST',signal,redirect:'error',
    headers:{'content-type':'application/json',...(gpt?{Authorization:'Bearer '+key}:{'x-goog-api-key':key})},
    body:JSON.stringify(body)});
  if(!response.ok)return {state:response.status===429?'limited':'failed',status:response.status};
  const data=await response.json();
  const parts=gpt?data.output?.filter(x=>x.type==='message').flatMap(x=>x.content||[]).filter(x=>x.type==='output_text'):
    data.candidates?.[0]?.content?.parts?.filter(x=>!x.thought);
  const answer=parts?.map(p=>p.text).join('').trim();
  if(!answer||answer.length>16000||(gpt?data.status!=='completed':data.candidates[0].finishReason!=='STOP'))return {state:'incomplete'};
  const usage=gpt?data.usage:data.usageMetadata;
  return {state:'completed',answer,tokens:(gpt?usage?.total_tokens:usage?.totalTokenCount)??null,cost:null};
}
function liveProvider({blocked=()=>false,loadDb,persistDb,withWriteLock,json,fail,now}) {
  const active=new Map();
  function status(s) {
    return Object.fromEntries(['gpt','gemini'].map(route=>{
      const c=config(route);
      const used=s.messages.filter(m=>m.route===route&&m.inference).length;
      return [route,c?{model:c.model,remaining:Math.max(0,c.limit-used)}:null];
    }));
  }
  async function handle(x,user,res){
    if(user.role!=='owner'||user.synthetic)fail('owner_required',403);
    const find=db=>db.sara?.messages.find(m=>m.operationId===x.operationId&&m.threadId===x.threadId&&
      m.projectId===x.projectId&&m.actor===user.id&&!m.taskId&&m.state==='recorded');
    const controller=new AbortController();
    const plan=await withWriteLock(()=>{
      const {db}=loadDb(), m=find(db);
      if(!m)fail('message_not_found',404);
      if(x.action==='stopInference'){
        active.get(m.operationId)?.abort();
        return {result:{state:m.inference?.state||'idle'}};
      }
      if(m.inference)return {result:{...m.inference,replayed:true}};
      const c=config(m.route);
      if(blocked()||db.emergencyStop||!c||x.model!==c.model||x.consent!==true||x.acceptUnknownCost!==true||
        !status(db.sara)[m.route].remaining)fail('provider_not_authorized',403);
      m.inference={model:c.model,started:now(),state:'uncertain',cost:null};
      persistDb(db);
      active.set(m.operationId,controller);
      return {c,text:m.text};
    });
    if(plan.result)return json(res,200,plan.result);
    const start=Date.now();
    const stop=setInterval(()=>{
      try{if(blocked()||loadDb().db.emergencyStop)controller.abort()}catch{controller.abort()}
    },500);
    let result;
    try{
      result=await generate(plan.c,plan.text,AbortSignal.any([controller.signal,AbortSignal.timeout(45000)]));
    }catch{result={state:controller.signal.aborted?'cancelled_uncertain':'uncertain'};}
    finally{clearInterval(stop);active.delete(x.operationId);}
    return withWriteLock(()=>{
      const {db}=loadDb(),m=find(db);
      if(!m?.inference)fail('message_not_found',409);
      Object.assign(m.inference,result,{finished:now(),elapsedMs:Date.now()-start});
      persistDb(db);
      return json(res,200,m.inference);
    });
  }
  return {status,handle};
}
module.exports={generate,config,liveProvider};
