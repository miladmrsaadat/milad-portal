'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');

const SERVER = path.join(__dirname, 'index.js');
const { openapi } = require(SERVER);
const TOKEN = 'synthetic-studio-test-token';
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'milad-v7-studio-'));
let port = 48200 + Math.floor(Math.random() * 800);
let app = null;

async function request(base, route, options = {}) {
  const response = await fetch(base + route, options);
  return { status: response.status, data: await response.json().catch(() => ({})) };
}
async function start(runtime) {
  const nextPort = ++port;
  const child = spawn(process.execPath, [SERVER], {
    env: { ...process.env, PORT: String(nextPort), MILAD_RUNTIME_DIR: runtime, NODE_ENV: 'development', MILAD_V7_MODE: 'synthetic', MILAD_SYNTHETIC_TOKEN: TOKEN },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  const base = `http://127.0.0.1:${nextPort}`;
  for (let attempt = 0; attempt < 100; attempt++) {
    try {
      const health = await request(base, '/api/v1/health');
      if (health.status === 200) return { child, base, runtime };
    } catch (_) {}
    await new Promise(resolve => setTimeout(resolve, 30));
  }
  child.kill('SIGTERM');
  throw new Error('task update server did not start');
}
function stop(child) {
  if (!child || child.exitCode !== null) return Promise.resolve();
  return new Promise(resolve => { child.once('exit', resolve); child.kill('SIGTERM'); });
}
function headers(token = TOKEN) { return { Authorization: `Bearer ${token}`, 'content-type': 'application/json' }; }
function postHeaders(key) { return { ...headers(), 'Idempotency-Key': key }; }

const {parse}=require('./songcraft');
const digest=text=>require('node:crypto').createHash('sha256').update(text).digest('hex');
async function run(){
  app=await start(root);
  let snapshot={revision:0},serial=0;
  const endpoint='/api/v1/studio';
  const write=(data,key)=>request(app.base,endpoint,{method:'POST',headers:postHeaders(key),body:JSON.stringify(data)});
  async function submit(action,fields={},expected=201){
    const data={projectId:'music_qa',expectedRevision:snapshot.revision,action,...fields};
    const key='studio-test-'+(++serial);
    const res=await write(data,key);assert.equal(res.status,expected,JSON.stringify(res.data.error));
    if(expected===201){
      snapshot=res.data;
      assert.equal((await write(data,key)).data.replayed,true);
      assert.equal((await write({...data,action:'other'},key)).status,409);
      return snapshot.entries.find(v=>v.id===snapshot.ids[0]);
    }
  }
  assert.equal((await request(app.base,endpoint)).status,401);
  const lyrics='  شَبِ من\nایرانِ من\n';
  const orig={lyrics,workflow:'full_songcraft',providers:['gemini']};
  await submit('songStart',{...orig,project:{title:'Song test',kind:'music',specialtyId:'music'}});
  assert.equal(snapshot.entries.length,2);
  const latest=(p='gemini')=>snapshot.entries.findLast(e=>e.provider===p&&e.type==='lane');
  const first=latest();assert.equal(first.source,digest(lyrics));assert(!latest('gpt'));
  await submit('songStart',{...orig,providers:['gpt']});assert.equal(latest('gpt').source,first.source);
  await submit('songStart',{...orig,lyrics:'overwrite'},409);
  const provider='gemini',data={...first.data,style:'a'.repeat(999),direction:'dance',arrangement:'4/4'};
  const v=await submit('songEdit',{provider,data,hash:first.hash});
  const approval={provider,hash:v.hash,lyricsHash:digest(lyrics),rights:true};
  await submit('songApprove',approval,422);
  const directions={...approval,choices:['acoustic','jazz','synth'],choice:1};
  await submit('songDirection',directions,422);
  await submit('songLyrics',{...approval,confirmed:true,lyricsHash:'bad'},422);
  await submit('songLyrics',{...approval,confirmed:true});
  await submit('songDirection',{...directions,choices:['a','A','c']},422);
  await submit('songDirection',directions);
  await submit('songApprove',approval);
  const file=await submit('songExport',approval);assert.equal(parse(file.text)[1],lyrics);assert.match(parse(file.text)[6],/jazz/);
  assert.equal(file.filename,'Song_test_gemini_2_SunoReady.md');
  await submit('songLink',{...approval,assetId:'missing'},422);
  await submit('songEdit',{provider,data:{...data,style:'a'.repeat(1000)},hash:v.hash},422);
  await submit('songEdit',{provider,data:{...data,lyrics:'new'},hash:v.hash});
  await submit('songExport',approval,409);assert.equal(latest('gpt').version,1);
  await submit('songApprove',{...approval,hash:latest().hash,lyricsHash:digest('new')},422);
  await submit('songDirection',{...directions,hash:latest().hash},422);
  const draft=await submit('draft',{panel:'brief',providers:['gpt','gemini'],text:'test'});
  const selected={entryId:draft.id,hash:draft.hash};
  await submit('approve',{...selected,dispatch:true,consent:true},403);
  await submit('approve',selected);
  const packet={schema:'milad-return/1',entryId:draft.id,projectId:draft.projectId,provider:'gpt',inputHash:draft.hash,text:'نتیجه',sha256:digest('نتیجه')};
  await submit('import',{...selected,packet:{...packet,provider:'gemini'}},422);
  await submit('import',{...selected,packet});
  await submit('import',{...selected,packet},409);
  await submit('task',{agent:'gemini',text:'تست'});
  assert.deepEqual(snapshot.tasks[0].watchers,['sara']);
  await submit('progress',{value:45});
  const token='device_'+require('node:crypto').randomBytes(32).toString('hex');
  const win={client:'command',deviceHash:digest('command-fixture')};
  await submit('pair',win);assert.equal(snapshot.commandDevices,1);
  await submit('revoke',win);assert.equal(snapshot.commandDevices,0);
  const device={client:'sara',deviceHash:digest(token)};
  await submit('pair',device);
  const batch={schema:'milad-capture/1',client:'sara',projectId:'music_qa',items:[{id:'one',title:'تست',agent:'unmapped',attachments:[{name:'a.txt',size:3,sha256:digest('abc'),content:'YWJj'}]}]};
  const capture=(body,key)=>request(app.base,endpoint,{method:'POST',headers:{...postHeaders(key),Authorization:'Bearer '+token},body:JSON.stringify(body)});
  const payload={action:'captureBatch',projectId:'music_qa',batch,expectedRevision:snapshot.revision};
  const preview=await write({...payload,action:'previewBatch'},'preview-only');
  assert.equal(preview.data.preview.unassigned,1);
  assert.equal((await capture({...payload,projectId:'other'},'wrong-project')).status,403);
  const bad=structuredClone(payload);
  bad.batch.items[0].attachments[0].name='../bad';
  assert.equal((await capture(bad,'bad-path')).status,422);
  bad.batch.items[0].attachments[0].name='test';
  bad.batch.items[0].attachments[0].content='ZGVm';
  assert.equal((await capture(bad,'bad-hash')).status,422);
  const sent=await capture(payload,'device-test');
  assert.equal(sent.status,201);assert.equal(sent.data.projects,undefined);
  assert.equal((await capture(payload,'device-test')).data.replayed,true);
  snapshot=(await request(app.base,endpoint,{headers:headers()})).data;
  await submit('captureBatch',{batch});
  assert.equal(snapshot.tasks.length,2);
  await submit('revoke',device);
  assert.equal((await capture(payload,'device-test')).status,403);
  const news=require('./news-hub');
  const clock='2026-03-10T19:30:00Z';
  assert.equal(news.scheduledDate('2026-03-10T19:29:59Z'),null);
  assert.equal(news.scheduledDate(clock),'2026-03-10');
  assert.equal(news.scheduledDate('2026-03-10T22:30:00Z'),'2026-03-10');
  const source={category:'ai',title:'خبر آزمایشی',summary:'فقط آزمون',source:'fixture',originalUrl:'https://example.org/a',publishedAt:clock};
  const ledger={};
  assert.throws(()=>news.ingest(ledger,[source],[],clock,true));
  assert(news.ingest(ledger,[source,source],['example.org'],clock,true));
  assert(!news.ingest(ledger,[source],['example.org'],clock,true));
  assert.equal(ledger.newsSnapshot.categories[0].items.length,1);
  assert.equal(news.current(ledger,'2026-03-12T19:30:00Z').state,'stale');
  const projectId='qa_analysis';
  const review={projectId,project:{title:'Notes',kind:'analysis'},provider:'gemini',mode:'analysis',hash:null,authorized:true,package:true,
    fields:{product:'notes',goal:'local notes pilot',sources:'owned fixture',scope:'local only',excluded:'external services',deliverables:'review'},
    evidence:Array.from({length:14},(_,i)=>i<11?'synthetic evidence '+i:'')};
  await submit('engineering',{...review,authorized:false},422);
  const reviewOnly=await submit('engineering',review);
  assert.equal(reviewOnly.data.stages[11].status,'deferred');
  await submit('engineering',{...review,hash:reviewOnly.hash,evidence:Array(14).fill('build')},403);
  const res=await fetch(app.base+endpoint+'/package/'+reviewOnly.id,{headers:headers()});
  const bytes=Buffer.from(await res.arrayBuffer());
  assert.equal(digest(bytes),reviewOnly.packageHash);
  fs.writeFileSync(path.join(root,'delivery.zip'),bytes);
  require('node:child_process').execFileSync('unzip',['-t',path.join(root,'delivery.zip')]);
  const manifest={schema:'milad-studio-intake/1',packageId:'test',version:'1',rights:'owned fixture',sourceSha256:digest('example'),entrypoints:['src/index.js'],dependencies:[],codecs:[],credentialRefs:[],expectedCapabilities:['suno_music'],provenance:'fixture'};
  await submit('registerManifest',{manifest:{...manifest,entrypoints:['../bad']}},422);
  const reg=await submit('registerManifest',{manifest});assert.equal(reg.status,'awaiting_export');assert.deepEqual(reg.verifiedCapabilities,[]);
  await submit('registerManifest',{manifest},409);
  await submit('note',{text:'conflict',expectedRevision:0},409);
  await stop(app.child);app=await start(root);
  const recovered=(await request(app.base,endpoint,{headers:headers()})).data;
  assert.equal(recovered.projects[0].manualProgress,45);
  assert.equal(recovered.entries.length,snapshot.entries.length);
  console.log('PASS studio revision, lyric lock, isolation, 999/1000, handoff, replay, approvals, budget, task and recovery');
}
run().catch(e=>{console.error(e);process.exitCode=1}).finally(async()=>{await stop(app?.child);fs.rmSync(root,{recursive:true,force:true})});
