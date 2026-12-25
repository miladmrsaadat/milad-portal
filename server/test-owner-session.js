'use strict';
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const assert=require('node:assert/strict');
const root=fs.mkdtempSync(path.join(os.tmpdir(),'v7-owner-'));
process.env.MILAD_RUNTIME_DIR=root;
process.env.PORT='0';process.env.HOST='127.0.0.1';
process.env.NODE_ENV='production';process.env.MILAD_V7_MODE='private';
const secret=process.env.MILAD_OWNER_TOKEN=require('node:crypto').randomBytes(32).toString('hex');
process.env.MILAD_AUTH_TOKEN='scoped-test-service';
const server=require('./index').start();
server.once('listening',async()=>{
 const base='http://127.0.0.1:'+server.address().port;
 const get=(url,headers={})=>fetch(base+url,{headers});
 const post=(path,headers={},data={})=>fetch(base+path,{method:'POST',headers:{...headers,'content-type':'application/json'},body:JSON.stringify(data)});
 try{
   assert.equal((await get('/assets/js/data.js')).status,401);
   assert.equal((await get('/api/v1/studio',{Authorization:'Bearer scoped-test-service'})).status,403);
   assert.equal((await post('/api/v1/auth/login')).status,401);
   const auth={Authorization:'Bearer '+secret};
   assert.equal((await post('/api/v1/auth/login',{...auth,Origin:'https://example.org'})).status,403);
   const login=await post('/api/v1/auth/login',auth);
   const cookie=login.headers.get('set-cookie');assert.match(cookie,/HttpOnly; SameSite=Strict/);
   const headers={Cookie:cookie.split(';')[0]};
   assert.equal((await get('/api/v1/studio',headers)).status,200);
   const cmd=key=>post('/api/v1/studio',{...headers,'Idempotency-Key':key},{action:'create',projectId:key,project:{title:'تست',kind:'project'},expectedRevision:0});
   assert.deepEqual((await Promise.all([cmd('project_a'),cmd('project_b')])).map(x=>x.status).sort(),[201,409]);
   assert.equal((await post('/api/v1/auth/logout',headers)).status,200);
   assert.equal((await get('/api/v1/studio',headers)).status,401);
   assert.equal((await get('/assets/js/app.js',headers)).status,401);
   const second=await post('/api/v1/auth/login',auth);
   const next={Cookie:second.headers.get('set-cookie').split(';')[0]};
   assert.equal((await get('/api/v1/sara',next)).status,200);
   const clock=Date.now;
   try {
     Date.now=()=>clock()+3600001;
     for(const path of ['/api/v1/sara','/api/v1/studio','/assets/js/app.js'])
       assert.equal((await get(path,next)).status,401);
   } finally { Date.now=clock; }
   for(const f of fs.readdirSync(root))assert(!fs.readFileSync(path.join(root,f),'utf8').includes(secret));
   console.log('PASS production-mode loopback login, logout, static gate, origin, single-writer races and redaction');
 }catch(e){console.error(e);process.exitCode=1}
 finally{server.close();fs.rmSync(root,{recursive:true,force:true})}
});
