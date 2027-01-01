'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn, spawnSync } = require('node:child_process');
const crypto = require('node:crypto');
const net = require('node:net');
const PIMI = require('./persian-music-intelligence');
const SERVER = path.join(__dirname, 'index.js');
const TOKEN = 'synthetic-pimi-test-token';
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'milad-v7-pimi-'));
let app = null;

async function request(base, route, options={}) {
  try{const res = await fetch(base + route, options);return { status: res.status, data: await res.json().catch(()=>({})), headers: res.headers };}
  catch(e){throw new Error(`${e.message}; route=${route}; gateway=${app?.logs?.text||'no captured output'}`);}
}
function freePort(){return new Promise((resolve,reject)=>{const server=net.createServer();server.once('error',reject);server.listen(0,'127.0.0.1',()=>{const port=server.address().port;server.close(error=>error?reject(error):resolve(port));});});}
async function start(runtime) {
  const port=await freePort();
  const child = spawn(process.execPath,[SERVER],{env:{...process.env,PORT:String(port),HOST:'127.0.0.1',MILAD_RUNTIME_DIR:runtime,NODE_ENV:'development',MILAD_V7_MODE:'synthetic',MILAD_SYNTHETIC_TOKEN:TOKEN},stdio:['ignore','pipe','pipe']});
  const logs={text:''}; child.stdout.on('data',chunk=>{logs.text+=chunk.toString();}); child.stderr.on('data',chunk=>{logs.text+=chunk.toString();});
  const base=`http://127.0.0.1:${port}`;
  for(let i=0;i<120;i++){try{const h=await request(base,'/api/v1/health');if(h.status===200)return{child,base,runtime,logs};}catch(_){}await new Promise(r=>setTimeout(r,25));}
  child.kill('SIGTERM');throw new Error(`PIMI synthetic Gateway health check failed: ${logs.text}`);
}
function stop(child){if(!child||child.exitCode!==null)return Promise.resolve();return new Promise(resolve=>{child.once('exit',resolve);child.kill('SIGTERM');});}
const headers=(token=TOKEN)=>({authorization:`Bearer ${token}`,'content-type':'application/json'});
const post=(key,body)=>({method:'POST',headers:{...headers(),'Idempotency-Key':key},body:JSON.stringify(body)});

async function main(){
 try {
  const catalog=PIMI.catalogSnapshot();
  assert.equal(catalog.styles.length,16);assert.equal(catalog.status,'proposed_not_audio_tested');
  assert.match(catalog.sourceSha256,/^[a-f0-9]{64}$/);
  assert.equal(PIMI.unicodeLength('😀'.repeat(999)),999);
  const valid=PIMI.validatePreflight({projectId:'pimi_test',expectedRevision:0,stylePrompt:'😀'.repeat(999),approvedLyrics:'  گلِ خاموش  '});
  assert.equal(valid.stylePromptUnicodeLength,999);assert.equal(valid.approvedLyrics,'  گلِ خاموش  ');
  assert.throws(()=>PIMI.validatePreflight({projectId:'pimi_test',expectedRevision:0,stylePrompt:'😀'.repeat(1000)}),e=>e.code==='pimi_style_prompt_too_long'&&e.details.unicodeLength===1000);
  const raw=JSON.stringify({schema:PIMI.V01_SCHEMA,title:'بستهٔ آزمایشی',lyrics:'  متنِ ترانه  ',stylePrompt:'Persian pop',styleTemplate:catalog.styles[0],arrangement:'soft tar',settings:{model:'Suno v6.1',maxMode:true,vocal:'single lead',reference:'fixture',permission:false},preflight:{manualChecks:[{name:'تطبیق معنا',checked:true}]},audioQA:{score:null,criteria:catalog.criteria.map(c=>({...c,value:null}),),critical:false,listened:false},productionAuthorized:false,extraOwnerField:{preserve:'unknown'}});
  const adapted=PIMI.adaptV01(raw);assert.equal(adapted.approvedLyrics,'  متنِ ترانه  ');assert.equal(adapted.referenceRights[0].rights,'unknown');
  const legacyPermission=PIMI.adaptV01(JSON.stringify({schema:PIMI.V01_SCHEMA,settings:{reference:'synthetic',permission:true}}));assert.equal(legacyPermission.referenceRights[0].authorized,false);assert.equal(legacyPermission.referenceRights[0].rights,'unknown');
  const exported=PIMI.exportV01({...PIMI.validatePreflight({...adapted,projectId:'pimi_test',expectedRevision:0})});assert.equal(exported.preservedOriginalBytes,true);assert.equal(exported.raw,raw);
  assert.throws(()=>PIMI.adaptV01(JSON.stringify({schema:PIMI.V01_SCHEMA,productionAuthorized:true})),e=>e.code==='pimi_production_authorization_rejected');
  const missing=PIMI.scoreEvaluation([null,null,null,null,null],true,false);assert.equal(missing.status,'incomplete');assert.equal(missing.total,null);assert.equal(missing.verdict,'unknown');
  const critical=PIMI.scoreEvaluation([30,25,20,15,10],true,true);assert.equal(critical.total,100);assert.equal(critical.verdict,'blocked_critical_failure');
  assert.equal(PIMI.scoreEvaluation([25,20,17,13,10],true,false).verdict,'recommended_internal_threshold');
  assert.equal(PIMI.scoreEvaluation([25,20,17,13,10],true,true).verdict,'blocked_critical_failure');
  const directory=path.join(root,'runtime');fs.mkdirSync(directory,{recursive:true});app=await start(directory);
  assert.equal((await request(app.base,'/api/v1/music/persian-intelligence/catalog')).status,401,'catalog requires an authenticated registry scope');
  let result=await request(app.base,'/api/v1/music/persian-intelligence/catalog',{headers:headers()});assert.equal(result.status,200);assert.equal(result.data.styles.length,16);assert.equal(result.data.sourceSha256,catalog.sourceSha256);
  const project=await request(app.base,'/api/v1/projects',post('pimi-project-create-01',{id:'pimi_project',title:'Synthetic PIMI project',kind:'music',specialtyId:'music',expectedRevision:0}));assert.equal(project.status,201);
  const audio=spawnSync('ffmpeg',['-hide_banner','-loglevel','error','-f','lavfi','-i','sine=frequency=440:duration=0.5','-ar','16000','-ac','1','-c:a','pcm_s16le','-f','wav','pipe:1'],{encoding:null,maxBuffer:2*1024*1024});assert.equal(audio.status,0,'synthetic WAV fixture should be generated locally');
  const at=new Date().toISOString(),file='pimi-synthetic.wav';
  const uploadHeaders={...headers(),'Idempotency-Key':'pimi-audio-asset-0001','X-Project-ID':'pimi_project','X-Audio-Version-ID':'version_one','X-Expected-Revision':'1','X-Audio-Local-Consent':'yes','X-Audio-Storage-Consent-At':at,'X-Audio-Storage-Consent-Project-ID':'pimi_project','X-Audio-Storage-Consent-Version-ID':'version_one','X-Audio-Storage-Consent-Filename':encodeURIComponent(file),'X-Audio-Storage-Consent-Size-Bytes':String(audio.stdout.length),'X-Audio-Filename':encodeURIComponent(file),'X-Audio-Mime-Type':'audio/wav'};
  const stored=await request(app.base,'/api/v1/music/audio/assets',{method:'POST',headers:uploadHeaders,body:audio.stdout});assert.equal(stored.status,201,JSON.stringify(stored.data));const sha=stored.data.asset.sourceSha256;
  let latest=await request(app.base,'/api/v1/projects',{headers:headers()});
  const lyrics='  بهارِ آرام\nاز پنجره گذشت  ';
  const preflight={projectId:'pimi_project',audioVersionId:'version_one',workflow:'production_only',mode:'production_only',title:'Synthetic preflight',approvedLyrics:lyrics,styleId:1,stylePrompt:'x'.repeat(999),referenceRights:[{name:'synthetic reference',url:'https://example.invalid/fixture',rights:'unknown',authorized:false}],manualChecks:[{label:'meaning reviewed',checked:false}],expectedRevision:latest.data.revision};
  result=await request(app.base,'/api/v1/music/persian-intelligence/preflights',post('pimi-preflight-create-01',preflight));assert.equal(result.status,201,JSON.stringify(result.data));const record=result.data.record;assert.equal(record.approvedLyrics,lyrics);assert.equal(record.stylePromptUnicodeLength,999);assert.ok(record.warnings.includes('reference_rights_review_required'));assert.ok(record.warnings.includes('manual_preflight_incomplete'));
  const replay=await request(app.base,'/api/v1/music/persian-intelligence/preflights',post('pimi-preflight-create-01',preflight));assert.equal(replay.status,200);assert.equal(replay.data.replayed,true);assert.equal(replay.data.record.id,record.id);
  const conflict=await request(app.base,'/api/v1/music/persian-intelligence/preflights',post('pimi-preflight-create-01',{...preflight,approvedLyrics:'changed'}));assert.equal(conflict.status,409);assert.equal(conflict.data.error,'idempotency_conflict');
  const tooLong=await request(app.base,'/api/v1/music/persian-intelligence/preflights',post('pimi-preflight-too-long',{...preflight,stylePrompt:'z'.repeat(1000)}));assert.equal(tooLong.status,422);assert.equal(tooLong.data.error,'pimi_style_prompt_too_long');
  latest=await request(app.base,'/api/v1/projects',{headers:headers()});
  const incomplete=await request(app.base,'/api/v1/music/persian-intelligence/evaluations',post('pimi-evaluation-incomplete',{projectId:'pimi_project',preflightId:record.id,audioVersionId:'version_one',audioSha256:sha,scores:[null,null,null,null,null],listened:false,critical:false,expectedRevision:latest.data.revision}));assert.equal(incomplete.status,201);assert.equal(incomplete.data.evaluation.status,'incomplete');assert.equal(incomplete.data.evaluation.total,null);assert.equal(incomplete.data.evaluation.verdict,'unknown');
  latest=await request(app.base,'/api/v1/projects',{headers:headers()});
  const criticalQA=await request(app.base,'/api/v1/music/persian-intelligence/evaluations',post('pimi-evaluation-incomplete-critical',{projectId:'pimi_project',preflightId:record.id,audioVersionId:'version_one',audioSha256:sha,scores:[30,25,20,15,10],listened:false,critical:true,expectedRevision:latest.data.revision}));assert.equal(criticalQA.status,201);assert.equal(criticalQA.data.evaluation.total,null);assert.equal(criticalQA.data.evaluation.verdict,'unknown');
  latest=await request(app.base,'/api/v1/projects',{headers:headers()});
  const wrongVersion=await request(app.base,'/api/v1/music/persian-intelligence/evaluations',post('pimi-evaluation-wrong-version',{projectId:'pimi_project',preflightId:record.id,audioVersionId:'version_two',audioSha256:sha,scores:[30,25,20,15,10],listened:true,critical:false,expectedRevision:latest.data.revision}));assert.equal(wrongVersion.status,409);assert.equal(wrongVersion.data.error,'pimi_audio_binding_mismatch');
  latest=await request(app.base,'/api/v1/projects',{headers:headers()});
  const imported=await request(app.base,'/api/v1/music/persian-intelligence/import-v0.1',post('pimi-v01-import-0001',{projectId:'pimi_project',raw,expectedRevision:latest.data.revision}));assert.equal(imported.status,201);assert.equal(imported.data.record.approvedLyrics,'  متنِ ترانه  ');assert.equal(imported.data.record.legacySourceSha256,crypto.createHash('sha256').update(raw).digest('hex'));
  const roundtrip=await request(app.base,`/api/v1/music/persian-intelligence/preflights/${imported.data.record.id}/export-v0.1`,{headers:headers()});assert.equal(roundtrip.status,200);assert.equal(roundtrip.data.preservedOriginalBytes,true);assert.equal(roundtrip.data.raw,raw);
  const badImport=await request(app.base,'/api/v1/music/persian-intelligence/import-v0.1',post('pimi-v01-import-bad-0001',{projectId:'pimi_project',raw:JSON.stringify({schema:PIMI.V01_SCHEMA,productionAuthorized:true}),expectedRevision:imported.data.revision}));assert.equal(badImport.status,422);assert.equal(badImport.data.error,'pimi_production_authorization_rejected');
  const other=await request(app.base,'/api/v1/projects',post('pimi-project-create-02',{id:'pimi_other',title:'Synthetic other music project',kind:'music',specialtyId:'music',expectedRevision:imported.data.revision}));assert.equal(other.status,201);
  latest=await request(app.base,'/api/v1/projects',{headers:headers()});
  const crossProject=await request(app.base,'/api/v1/music/persian-intelligence/evaluations',post('pimi-evaluation-cross-project',{projectId:'pimi_other',preflightId:record.id,audioVersionId:'version_one',audioSha256:sha,scores:[30,25,20,15,10],listened:true,critical:false,expectedRevision:latest.data.revision}));assert.equal(crossProject.status,409);assert.equal(crossProject.data.error,'pimi_preflight_scope_mismatch');
  const savedRuntime=app.runtime;await stop(app.child);app=await start(savedRuntime);
  const list=await request(app.base,'/api/v1/music/persian-intelligence/preflights?projectId=pimi_project',{headers:headers()});assert.equal(list.status,200);assert.equal(list.data.records.length,2);assert.equal(list.data.records[0].approvedLyrics,lyrics);assert.equal(list.data.evaluations.length,2);
  const envelope=JSON.parse(fs.readFileSync(path.join(savedRuntime,'v7-db.json'),'utf8'));assert.equal(envelope.payload.persianPreflights.length,2);assert.equal(envelope.payload.persianEvaluations.length,2);
  const audit=fs.readFileSync(path.join(savedRuntime,'audit.jsonl'),'utf8');assert.ok(!audit.includes(lyrics),'audit events must not contain lyric text');
  const {openapi}=require(SERVER);assert.ok(openapi.paths['/api/v1/music/persian-intelligence/catalog']);assert.ok(openapi.paths['/api/v1/music/persian-intelligence/import-v0.1']);assert.ok(openapi.paths['/api/v1/music/persian-intelligence/preflights/{id}/export-v0.1']);assert.equal(openapi.components.schemas.PersianMusicPreflight.properties.stylePrompt.maxLength,999);
  console.log('PERSIAN_MUSIC_INTELLIGENCE_TEST_PASS');
  console.log(JSON.stringify({checks:['catalog-16-styles-and-source-sha256','unicode-999-1000-boundary','lyrics-verbatim-preservation','v0.1-import-byte-exact-export','import-production-authorization-rejected','reference-rights-warning','manual-check-warning','idempotent-preflight-and-payload-conflict','version-checksum-bound-qa','incomplete-unknown-score','critical-failure-blocks-85-plus','cross-project-scope-rejected','restart-persistence','lyrics-redacted-from-audit','openapi-contract'],syntheticAudioBytes:audio.stdout.length,sourceSha256:catalog.sourceSha256},null,2));
 } finally { if(app)await stop(app.child);fs.rmSync(root,{recursive:true,force:true}); }
}
main().catch(e=>{console.error(e.stack||e);process.exitCode=1;});
