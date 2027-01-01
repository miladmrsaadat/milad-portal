'use strict';
const assert=require('node:assert/strict');
const {generate,liveProvider}=require('./sara-provider');
async function run(){
  for(const route of ['gpt','gemini']){
    const gpt=route==='gpt';
    const r=await generate({route,model:'fixture',key:'synthetic'},'ping',null,async(url,o)=>{
      const body=JSON.parse(o.body);
      assert.equal(gpt?body.input:body.contents[0].parts[0].text,'ping');
      assert.equal(o.redirect,'error');
      assert.equal(new URL(url).hostname,gpt?'api.openai.com':'generativelanguage.googleapis.com');
      return Response.json(gpt?{status:'completed',usage:{total_tokens:3},output:[{type:'message',content:[{type:'output_text',text:'ok'}]}]}:
        {candidates:[{finishReason:'STOP',content:{parts:[{text:'ok'}]}}],usageMetadata:{totalTokenCount:3}});
    });
    assert.deepEqual(r,{state:'completed',answer:'ok',tokens:3,cost:null});
  }
  const x={action:'infer',operationId:'op',projectId:'p',threadId:'t',model:'test',consent:true,acceptUnknownCost:true};
  const msg={...x,text:'ping',actor:'owner',route:'gpt',state:'recorded'};
  const db={sara:{messages:[msg]}}, user={role:'owner',id:'owner'};
  let attempts=0, writes=0;
  const deps={loadDb:()=>({db}),persistDb:()=>writes++,withWriteLock:fn=>fn(),fail:reason=>{throw Error(reason)},json:(_,code,r)=>r,now:Date.now};
  const service=liveProvider(deps);
  Object.assign(process.env,{MILAD_SARA_GPT_KEY:'synthetic',MILAD_SARA_GPT_MODEL:'test',MILAD_SARA_GPT_MAX_CALLS:'1'});
  global.fetch=async()=>{assert.equal(writes,1);attempts++;throw Error('connection lost')};
  await assert.rejects(service.handle(x,{role:'companion'}),/owner_required/);
  await assert.rejects(service.handle({...x,consent:false},user),/authorized/);
  await assert.rejects(liveProvider({...deps,blocked:()=>true}).handle(x,user),/authorized/);
  assert.equal((await service.handle(x,user)).state,'uncertain');
  assert.equal((await liveProvider(deps).handle(x,user)).replayed,true);
  assert.equal(attempts,1);
  assert.equal(service.status(db.sara).gpt.remaining,0);
  console.log('PASS synthetic provider contracts, scoped consent, reconcile guard, timeout replay, quota');
}
run().catch(e=>{console.error(e);process.exitCode=1});
