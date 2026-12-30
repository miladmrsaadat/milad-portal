'use strict';
// A local agent gets just its own TEAM_CHAT_TOKEN. No tokens on argv.
const fs=require('node:fs');
async function main() {
  const [op,first,to,key,parent]=process.argv.slice(2);
  const token=process.env.TEAM_CHAT_TOKEN, port=Number(process.env.TEAM_CHAT_PORT||4173);
  if(!/^[a-f0-9]{64}$/.test(token||'')||!Number.isInteger(port)||port<1||port>65535)
    throw Error('Check TEAM_CHAT_TOKEN and TEAM_CHAT_PORT');
  const headers={Authorization:'Bearer '+token,'Content-Type':'application/json'};
  let body;
  if(op==='send'&&first&&to&&key) {
    headers['Idempotency-Key']=key;
    body={action:'send',task:first,to,text:fs.readFileSync(0,'utf8').trim(),replyTo:parent||null};
  } else if(op==='ack'&&first) body={action:'ack',id:first};
  else if(op!=='inbox'&&op!=='history')throw Error('Use inbox | history [task] | ack id | send task to uniqueKey [parentId] < message.txt');
  const response=await fetch('http://127.0.0.1:'+port+'/api/v1/team-chat',{
    method:body?'POST':'GET',redirect:'error',headers,body:JSON.stringify(body),signal:AbortSignal.timeout(10000)
  });
  if(!response.ok)throw Error('Portal HTTP '+response.status);
  const data=await response.json();
  const result=body?data:data.messages.filter(m=>(!first||first===m.task) &&
    (op==='history'||(m.to===data.actor&&!m.received)));
  console.log(JSON.stringify(result));
}
main().catch(err=>{console.error(err.message);process.exitCode=1;});
