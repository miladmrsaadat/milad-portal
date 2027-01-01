'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const crypto = require('node:crypto');
const source = fs.readFileSync(path.join(__dirname, '../v6/assets/js/app.js'), 'utf8');
function helpers(timeZone='Asia/Tehran') {
  const state={version:6,projects:[],tasks:[],settings:{timeZone,financePin:'should-not-export'}};
  const handlers={};
  const document={readyState:'loading',hidden:false,addEventListener:(n,fn)=>{handlers[n]=fn;},querySelector:()=>null,querySelectorAll:()=>[]};
  const window={__PORTAL_V6_TEST__:true,PORTAL_DATA:{SPECIALTIES:[],SPEC:{},ASSIGNEES:[],AI:{},TASK_STATUS:{},PROJECT_STATUS:{},PRIORITY:{},WORKSPACES:[],MONTHS:[],seedState:()=>state},innerHeight:900,innerWidth:1440};
  const context={window,document,localStorage:{getItem:()=>JSON.stringify(state),setItem:()=>{}},Intl,Date,URLSearchParams,URL,Map,Set,Array,Object,Number,String,Math,RegExp,Error,JSON,Promise,crypto:crypto.webcrypto,atob,btoa,Blob,setTimeout,clearTimeout,setInterval,clearInterval,console,location:{hash:'#/'}};
  vm.runInNewContext(source,context,{filename:'app.js'});
  return window.__PORTAL_V6_TEST_EXPORTS__;
}
test('stable project IDs resolve page after filtering and pagination',()=>{const h=helpers(),rows=Array.from({length:37},(_,i)=>({id:`p${i}`}));assert.equal(h.pageForStableId(rows,'p25',12),3);assert.equal(h.pageForStableId(rows.filter(x=>x.id!=='p25'),'p25',12),0);});
test('date-only due dates validate without UTC reinterpretation; zone date keys honor configured zone/DST',()=>{for(const tz of ['Asia/Tehran','Europe/Berlin','UTC']){const h=helpers(tz);assert.equal(h.dateKeyInZone(new Date('2024-01-01T23:30:00Z')),tz==='UTC'?'2024-01-01':'2024-01-02');assert.equal(h.dateKeyInZone(new Date('2024-03-31T00:30:00Z')),'2024-03-31');assert.equal(h.dateKeyInZone(new Date('2024-03-31T01:30:00Z')),'2024-03-31');assert.equal(h.dateForDisplay('2024-03-31').toISOString(),'2024-03-31T12:00:00.000Z');}});
test('backup sanitizer removes credential-like nested keys',()=>{const h=helpers();const clean=h.stripBackupSecrets({settings:{financePin:'x',theme:'night'},nested:{apiToken:'x',auth:'x',safe:1},pin:'y',items:[{password:'y',title:'ok'}]});assert.deepEqual(JSON.parse(JSON.stringify(clean)),{settings:{theme:'night'},nested:{safe:1},items:[{title:'ok'}]});});
test('backup validation rejects partial/corrupt packets and accepts V6 legacy shape',()=>{const h=helpers();const legacy={version:6,projects:[],tasks:[],settings:{}};assert.equal(h.validateBackup(legacy).legacy,true);assert.throws(()=>h.validateBackup({schemaVersion:'milad-portal-backup/2',state:{version:6,projects:[],tasks:[]},binaries:[]}));assert.throws(()=>h.validateBackup({schemaVersion:'milad-portal-backup/2',state:legacy,binaries:[{id:'x',kind:'attachment',size:2,sha256:'a'.repeat(64),base64:'AA=='}]}));});
test('backup merge preserves higher revision and newer timestamp',()=>{const h=helpers();const a={version:6,projects:[{id:'p',revision:4,updatedAt:'2026-01-02T00:00:00Z',title:'verified'}],tasks:[{id:'t',updatedAt:'2026-01-02T00:00:00Z',history:[{at:'a',ev:'x'}]}],settings:{}};const b={version:6,projects:[{id:'p',revision:3,updatedAt:'2026-01-03T00:00:00Z',title:'older revision'}],tasks:[{id:'t',updatedAt:'2026-01-03T00:00:00Z',history:[{at:'b',ev:'y'}]}],settings:{}};const merged=h.mergeBackupState(a,b);assert.equal(merged.projects[0].title,'verified');assert.equal(merged.tasks[0].history.length,2);});
test('Sara assignment uses the declared idempotent PATCH contract and stores stable operation IDs',()=>{assert.match(source,/`\/api\/v1\/tasks\/\$\{encodeURIComponent\(task\.id\)\}`/);assert.match(source,/expectedRevision:Number\(task\.serverRevision\)\|\|0,status:'referred',responsibleAgent:'sara'/);assert.match(source,/['"]Idempotency-Key['"]:`sara-assignment-\$\{op\}`/);});
test('sync reconciliation retains local tasks, projects, and history on error or stale server data',()=>{assert.match(source,/S\.tasks=\[\.\.\.remote,\.\.\.previous\.values\(\)\]/);assert.match(source,/merged\.history=mergeTaskHistory/);assert.match(source,/if\(sequence!==remoteTasks\.syncSequence\)return/);});
test('video playback checks visibility and explicit motion/night gates',()=>{assert.match(source,/if\(!S\.settings\.motion\|\|S\.settings\.night\|\|document\.hidden\)return/);assert.match(source,/document\.addEventListener\('visibilitychange'/);assert.match(source,/rootMargin:'0px'/);});

test('Astra UI estimate shows input/output totals, current context and unknown-cost caveat',()=>{const h=helpers();const caps={astra:{rateDate:'2026-12-16',rateCard:{revision:'rates-test',effectiveFrom:'2026-12-16',rates:{shortContext:{inputUsdPerMillionTokens:8,outputUsdPerMillionTokens:40},longContext:{appliesWhenInputTokensExceed:272000,inputUsdPerMillionTokens:16,outputUsdPerMillionTokens:60}}}}};const s=h.audioEstimateSummary({durationSec:60,segments:[{}]},caps);assert.ok(s.includes(h.fa(1712)));assert.ok(s.includes(h.fa(4096)));assert.ok(s.includes('$0.013696'));assert.ok(s.includes('$0.163840'));assert.ok(s.includes('standard context'));assert.ok(s.includes('rates-test'));assert.ok(s.includes('صورتحساب تضمین نیست'));const unknown=h.audioEstimateSummary({durationSec:60,segments:[{}]},{astra:{rateCard:null}});assert.match(unknown,/نامشخص/);});

test('binary SHA-256 validation fails closed before restore',async()=>{const h=helpers(),bytes=new Uint8Array([1,2,3]),sha=crypto.createHash('sha256').update(bytes).digest('hex');assert.equal(await h.verifyBackupBinaries([{id:'a',sha256:sha,bytes}]),true);await assert.rejects(h.verifyBackupBinaries([{id:'a',sha256:'0'.repeat(64),bytes}]));});
