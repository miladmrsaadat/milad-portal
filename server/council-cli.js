'use strict';
// Supply private JSON on stdin. Never pass tokens in arguments.
const fs=require('node:fs');
async function main(){
  const port=Number(process.env.TEAM_CHAT_PORT||4173), token=process.env.TEAM_CHAT_TOKEN;
  if(!Number.isInteger(port)||port<1||port>65535||!/^[a-f0-9]{64}$/.test(token||'')) throw Error('Invalid agent configuration');
  const headers={Authorization:'Bearer '+token};
  const key=process.argv[2];
  if(key){headers['Idempotency-Key']=key;headers['Content-Type']='application/json';}
  const r=await fetch('http://127.0.0.1:'+port+'/api/v1/council',{redirect:'error',method:key?'POST':'GET',
    headers,body:key?fs.readFileSync(0,'utf8'):undefined,signal:AbortSignal.timeout(10000)});
  if(!r.ok)throw Error('Council HTTP '+r.status);
  const {actor,tasks,posts,agents}=await r.json();
  console.log(JSON.stringify({actor,assigned:tasks.filter(t=>t.owner===actor&&t.status!=='done'),tasks,posts,agents}));
}
main().catch(e=>{console.error(e.message);process.exitCode=1;});
