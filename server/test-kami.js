'use strict';
// Offline lifecycle checks only. No credentials, real requests, or owner data.
const test=require('node:test'), assert=require('node:assert/strict');
const fs=require('node:fs'), path=require('node:path'), os=require('node:os');
const create=require('./kami'), id='a0000000-0000-4000-8000-000000000001';
const env={KAMI_ENABLED:'1',KAMI_DRIVE_PARENT:'parent',KAMI_GOOGLE_CLIENT:'mock',KAMI_GOOGLE_SECRET:'mock',
 KAMI_GOOGLE_REFRESH:'mock',KAMI_OPENAI_KEY:'mock',KAMI_GITHUB_TOKEN:'mock',KAMI_REPO:'test/private',KAMI_REF:'main'};
function fixture(t){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'kami-test-'));
 t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 const x={calls:0,sends:0,files:[],status:204,decision:'revise'};
 let seq=0,app;
 async function fake(target,opts){
   x.calls++;
   const u=new URL(target), reply=Response.json;
   if(u.hostname==='oauth2.googleapis.com')return reply({access_token:'mock'});
   if(u.hostname==='api.openai.com'){
     const p={goal:'a',outcome:'b',acceptance:'c',analysis:'d',master:'e',steps:['1','2','3','4']};
     const result=x.report?{decision:x.decision,feedback:'check again'}:p;
     return reply({status:'completed',output:[{content:[{type:'output_text',text:JSON.stringify(result)}]}]});
   }
   if(u.hostname==='api.github.com'){
     if(u.pathname.endsWith('/dispatches')){
       x.sends++;
       return new Response(null,{status:x.status,headers:{'retry-after':'120'}});
     }
     if(u.pathname.includes('/git/ref/'))return reply({object:{sha:x.report.sha}});
     if(u.pathname.endsWith('/check-runs'))return reply({check_runs:[]});
     if(u.pathname.endsWith('/jobs'))return reply({jobs:[{name:'kami-verify-'+x.report.sha,status:'completed',conclusion:x.ci}]});
     if(u.pathname.includes('/commits/'))return reply({sha:x.report.sha,files:[{filename:'src/sample.js'}]});
     if(u.pathname==='/repos/test/private')return reply({private:true});
   }
   if(u.hostname==='www.googleapis.com'){
     if(u.pathname.endsWith('/generateIds'))return reply({ids:['file'+(++seq)]});
     if(u.searchParams.has('q'))return reply({files:x.report?[{id:'report',size:'300'}]:[]});
     if(u.searchParams.has('alt'))return reply(x.report);
     if(opts.method==='POST'){
       const meta=JSON.parse(String(opts.body).split('\r\n').find(l=>l.startsWith('{')));
       x.files.push(meta.name);return reply({id:meta.id});
     }
   }
   throw Error('unexpected fixture URL '+target);
 }
 x.reset=()=>{app=create(dir,()=>!!x.stop,env,fake)};
 x.reset();
 x.job=()=>app.view().jobs[0];
 x.act=op=>app.action({op,id});
 x.tick=()=>app.tick();
 const idea={op:'create',id,title:'Example',idea:'Test only',refs:'',repo:env.KAMI_REPO,attachments:[]};
 app.action(idea);app.action(idea);
 assert.equal(app.view().jobs.length,1);
 assert.throws(()=>app.action({op:'agent',url:'javascript:alert(1)'}));
 x.act('prepare');
 x.launch=async()=>{await x.tick();await x.tick();assert.equal(x.job().phase,'ready');x.act('launch');assert.throws(()=>x.act('launch'))};
 return x;
}
test('pause and global stop, one dispatch under concurrent ticks, no replay after uncertain response',async t=>{
 const x=fixture(t);
 x.stop=true;await x.tick();x.stop=false;x.act('pause');await x.tick();assert.equal(x.calls,0);x.act('resume');
 await x.launch();x.status=503;await Promise.all([x.tick(),x.tick()]);
 assert.equal(x.job().phase,'uncertain');x.reset();await x.tick();assert.equal(x.sends,1);
});
test('HTTP 429 honors Retry-After across restart',async t=>{
 const x=fixture(t);await x.launch();x.status=429;const before=Date.now();
 await x.tick();x.reset();assert.ok(x.job().next>=before+120000);await x.tick();assert.equal(x.sends,1);
});
test('agent limit delays the next package',async t=>{
 const x=fixture(t);await x.launch();await x.tick();
 const reset=Date.now()+3600000;
 x.report={project:id,round:1,status:'limited',summary:'saved',retryAt:new Date(reset).toISOString()};
 await x.tick();x.reset();assert.ok(x.job().next>=reset);await x.tick();assert.equal(x.sends,1);
});
test('review revises once, keeps original package and rejects unsupported completion',async t=>{
 const x=fixture(t);await x.launch();await x.tick();
 x.report={project:id,round:1,status:'submitted',summary:'draft',tests:[]};
 for(let i=0;i<5;i++)await x.tick();
 assert.equal(x.sends,2);assert.equal(x.files.filter(f=>f==='master.txt').length,1);
 assert.ok(x.files.includes('review-1.txt')&&x.files.includes('instruction-2.txt'));
 x.report.round=2;x.decision='done';
 for(let i=0;i<3;i++)await x.tick();
 assert.equal(x.job().phase,'attention');
});
for(const ci of ['success','failure'])test('completion gate: '+ci,async t=>{
 const x=fixture(t);await x.launch();await x.tick();
 x.ci=ci;x.decision='done';
 x.report={project:id,round:1,status:'submitted',summary:'tested',runId:'123',tests:['npm test'],sha:'a'.repeat(40)};
 for(let i=0;i<3;i++)await x.tick();
 assert.equal(x.job().phase,ci==='success'?'done':'attention');
});
