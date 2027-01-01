'use strict';
const fs=require('node:fs'),os=require('node:os'),assert=require('node:assert/strict');
const dir=fs.mkdtempSync(os.tmpdir()+'/kami-http-'),token=crypto.randomUUID();
Object.assign(process.env,{PORT:'0',HOST:'127.0.0.1',MILAD_OWNER_TOKEN:token,MILAD_RUNTIME_DIR:dir,MILAD_V7_MODE:'private',KAMI_ENABLED:'0',MILAD_NEWS_SCHEDULE:''});
const server=require('./index').start();
server.once('listening',async()=>{
 try{
 const base='http://127.0.0.1:'+server.address().port;
 const call=(p,h={},body)=>fetch(base+'/api/v1/'+p,{method:body?'POST':'GET',headers:h,body:body&&JSON.stringify(body)});
 assert.equal((await call('kami')).status,401);
 const login=await call('auth/login',{Authorization:'Bearer '+token},{});
 assert.equal(login.status,200);
 const headers={cookie:login.headers.get('set-cookie').split(';')[0],'x-kami':'1','sec-fetch-site':'same-origin','content-type':'application/json'};
 assert.equal((await call('kami',{...headers,'sec-fetch-site':'cross-site'})).status,403);
 const html=await (await fetch(base+'/kami.html',{headers})).text();
 new Function(html.split('<script>')[1].split('</script>')[0]);
 const job={op:'create',id:crypto.randomUUID(),title:'QA',idea:'آزمون',refs:'',repo:'',attachments:[]};
 const res=await call('kami',headers,job);
 assert.equal(res.status,200);
 assert.equal((await res.json()).jobs[0].phase,'draft');
 assert.equal((await call('kami',headers,{op:'prepare',id:job.id})).status,422);
 assert.equal((await call('kami',headers,{op:'agent',url:'https://example.org/agent'})).status,200);
 assert.equal((await (await call('kami',headers)).json()).agents.at(-1),'https://example.org/agent');
 console.log('Private HTTP checks OK')
 }finally{server.close();fs.rmSync(dir,{recursive:true,force:true})}
});
