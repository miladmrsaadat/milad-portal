'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const {randomUUID} = require('node:crypto');
const {once} = require('node:events');
const {execFileSync} = require('node:child_process');

const root = fs.mkdtempSync(path.join(os.tmpdir(),'capabilities-'));
const owner = randomUUID(), service = randomUUID();
const demo = process.argv[2] === 'demo';
Object.assign(process.env,{HOST:'127.0.0.1', PORT:'0', MILAD_V7_MODE:demo?'public-demo':'private',
  MILAD_RUNTIME_DIR:root, NODE_ENV:'production', MILAD_OWNER_TOKEN:owner, MILAD_AUTH_TOKEN:service});
delete process.env.MILAD_TOOL_ENV_APPROVED;
const app = require('./index');
const server = app.start();

async function run() {
  await once(server,'listening');
  const origin = 'http://127.0.0.1:'+server.address().port;
  const url = origin+'/api/provider-registry';
  const headers = {authorization:'Bearer '+owner,'content-type':'application/json'};
  const get = async (path='',expected=200) => {
    const res = await fetch(url+path,{headers});
    assert.equal(res.status,expected);
    assert.equal(res.headers.get('cache-control'),'no-store');
    return res.json();
  };
  if (demo) {
    await get('',403);
    await get('/inventory',403);
    assert.doesNotMatch(await (await fetch(origin)).text(),/provider-tools/);
    for (const asset of ['js/provider-tools.js','css/provider-tools.css']) {
      assert.equal((await fetch(origin+'/assets/'+asset)).status,404);
    }
    assert.deepEqual(fs.readdirSync(root),[]);
    console.log('PASS public demo excludes tools, assets and inventory');
    return;
  }
  assert.equal((await fetch(url)).status,401);
  assert.equal((await fetch(url,{headers:{authorization:'Bearer '+service}})).status,403);
  const registry = await get('/inventory');
  assert.equal(registry.count,67);
  assert.equal(new Set(registry.providers.map(p=>p.providerId)).size,67);
  for (const p of registry.providers) {
    assert.equal(p.connectionStatus,'unknown');
    assert.ok(['manual_handoff','skill','local_cli','official_api','connector_candidate'].includes(p.executionMode));
    for (const k of ['lastChecked','lastSuccessfulTest','documentationURL','evidenceRef']) assert.equal(p[k],null);
  }
  const projects = (await get()).projects;
  const seen = new Set();
  for (const {id} of projects) {
    const item = await get('?projectId='+id);
    assert.equal(item.projectId,id);
    assert.ok(item.routes.length && item.routes.every(r => r.providers.length));
    const signature = item.routes.map(r => r.capability).join();
    assert.ok(!seen.has(signature));
    seen.add(signature);
    const ids = item.routes.flatMap(r => r.providers.map(p => p.providerId));
    const required = {
      engineering:'github render product-design impeccable api-documentation-checker linear',
      research:'exa firecrawl tinyfish',m14:'suno wizprompt-studio musicatlas',
      m15:'creative-claw cadabra-ai pollo-ai magnific krea elevenlabs sync-labs hyperframes-by-heygen voopa-render-check',
      medical:'biorender 3d-product-render-by-monipix canva','barbverse-content':'creative-claw',
      'barbverse-online':'ai-game-maker','echo-shift':'gsap-timeline',shahgol:'canva'
    };
    for (const key of required[id]?.split(' ') || []) assert.ok(ids.includes(key));
    assert.ok(!ids.includes('chronos-for-codex') && !ids.includes('remote-desktop-commander'));
  }
  assert.equal(seen.size,14);
  await get('?projectId=barbverse',422);
  await get('?projectId=m14&projectId=m15',422);
  await get('?endpoint=https://example.invalid',422);
  const request = {projectId:'m14',capability:'music',providerId:'suno',requestId:randomUUID()};
  const check = async (patch={},status=200) => {
    const res = await fetch(url+'/preflight',{method:'POST',headers,body:JSON.stringify({...request,...patch})});
    assert.equal(res.status,status);
    if(status===429) assert.equal(res.headers.get('retry-after'),'60');
    return res.json();
  };
  const secret = randomUUID();
  for (const invalid of [{token:secret},{endpoint:'https://example.invalid'},{connectionStatus:'verified'},
    {projectId:'m15'},{providerId:['suno']},{providerId:'__proto__'},{capability:'musicReference'}]) await check(invalid,422);
  const [a,b] = await Promise.all([check(),check()]);
  assert.deepEqual(a,b);
  assert.equal(a.mode,'manual_handoff');
  assert.equal(a.executed,false);
  assert.equal(a.externalTested,false);
  assert.equal(a.connectionStatus,'not_connected');
  assert.match(a.correlationId,/^check_/);
  assert.match(a.prompt,/Music Atelier.*\n.*MiladSuno.*Suno/);
  const tool = (await get('?projectId=m14')).routes[0].providers[0];
  assert.equal(tool.connectionStatus,'not_connected');
  assert.equal(tool.lastSuccessfulTest,null);
  assert.equal(tool.evidenceRef,a.correlationId);
  await check({projectId:'research',capability:'research',providerId:'exa'},409);
  for(let i=1;i<30;i++) await check({requestId:randomUUID()});
  await check({requestId:randomUUID()},429);
  assert.deepEqual(await check(),a);
  const db = app.loadDb().db;
  assert.equal(db.providerRegistry.recent.length,30);
  assert.equal(db.revision,app.emptyDb().revision);
  for(const s of [secret,owner,service,request.requestId]) {
    assert.ok(!JSON.stringify(db).includes(s));
    assert.ok(!JSON.stringify([registry,a]).includes(s));
  }
  console.log('PASS 67 declarations, 14 distinct routes, private access, offline preflight, exact replay, no execution, 429, no credentials');
  execFileSync(process.execPath,[__filename,'demo'],{stdio:'inherit'});
}

run().catch(e=>{console.error(e);process.exitCode=1;}).finally(()=>{
  server.close();
  fs.rmSync(root,{recursive:true,force:true});
});
