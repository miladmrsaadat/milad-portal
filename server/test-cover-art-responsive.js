'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const net = require('node:net');
const crypto = require('node:crypto');
const { spawn, spawnSync } = require('node:child_process');
const Cover = require('./cover-art');

const SERVER = path.join(__dirname, 'index.js');
const screenshotDir = process.env.COVER_ART_SCREENSHOT_DIR || path.join(__dirname, '..', 'reports', 'cover-art-lab');
const viewports = [[1920,1080],[1440,900],[1080,1920],[390,844],[360,800]];
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
let server = null;
let browser = null;
let cdp = null;
let tempRoot = null;

async function freePort() {
  return new Promise((resolve, reject) => {
    const listener = net.createServer(); listener.once('error', reject);
    listener.listen(0, '127.0.0.1', () => { const port = listener.address().port; listener.close(error => error ? reject(error) : resolve(port)); });
  });
}
async function getJson(url) { const response = await fetch(url); if (!response.ok) throw new Error(`${response.status} ${url}`); return response.json(); }
function syntheticWav(seconds, frequency) {
  const sampleRate=16000,samples=sampleRate*seconds,pcm=Buffer.alloc(samples*2);for(let i=0;i<samples;i++)pcm.writeInt16LE(Math.round(Math.sin(2*Math.PI*frequency*i/sampleRate)*4000),i*2);
  const header=Buffer.alloc(44);header.write('RIFF',0);header.writeUInt32LE(36+pcm.length,4);header.write('WAVE',8);header.write('fmt ',12);header.writeUInt32LE(16,16);header.writeUInt16LE(1,20);header.writeUInt16LE(1,22);header.writeUInt32LE(sampleRate,24);header.writeUInt32LE(sampleRate*2,28);header.writeUInt16LE(2,32);header.writeUInt16LE(16,34);header.write('data',36);header.writeUInt32LE(pcm.length,40);return Buffer.concat([header,pcm]);
}
function syntheticPng(color) { const result=spawnSync('ffmpeg',['-hide_banner','-loglevel','error','-f','lavfi','-i',`color=c=${color}:s=320x320`,'-frames:v','1','-f','image2pipe','-vcodec','png','pipe:1'],{encoding:null,timeout:8000,maxBuffer:1024*1024});if(result.error||result.status!==0||!result.stdout?.length)throw new Error('Unable to create synthetic Cover Art preview.');return result.stdout; }
async function api(base, route, options={}) { const response=await fetch(base+route,options),data=await response.json().catch(()=>({}));if(!response.ok)throw new Error(`${response.status} ${route}: ${JSON.stringify(data)}`);return data; }
async function createPreviewFixture(base) {
  const auth={authorization:'Bearer cover-responsive-token'};let project=await api(base,'/api/v1/projects',{method:'POST',headers:{...auth,'content-type':'application/json','Idempotency-Key':'cover-responsive-project-001'},body:JSON.stringify({id:'music_cover_ui_fixture',title:'Synthetic Cover UI Fixture',kind:'music',specialtyId:'music',status:'active',expectedRevision:0})});
  let revision=project.revision;const audioBytes=syntheticWav(1,440),audioVersionId='responsive_audio_v1',filename='responsive-audio.wav';
  const audio=await api(base,'/api/v1/music/audio/assets',{method:'POST',headers:{...auth,'content-type':'application/octet-stream','Idempotency-Key':'cover-responsive-audio-001','X-Project-ID':'music_cover_ui_fixture','X-Audio-Version-ID':audioVersionId,'X-Expected-Revision':String(revision),'X-Audio-Local-Consent':'yes','X-Audio-Storage-Consent-At':new Date().toISOString(),'X-Audio-Storage-Consent-Project-ID':'music_cover_ui_fixture','X-Audio-Storage-Consent-Version-ID':audioVersionId,'X-Audio-Storage-Consent-Filename':encodeURIComponent(filename),'X-Audio-Storage-Consent-Size-Bytes':String(audioBytes.length),'X-Audio-Filename':encodeURIComponent(filename),'X-Audio-Mime-Type':'audio/wav'},body:audioBytes});
  revision=audio.revision;const target={canonicalSongId:'responsive_song_one',audioVersionId,audioAssetId:audio.asset.id,audioSha256:audio.asset.sourceSha256,providerId:'portal-local',providerAccountId:null,providerSongId:null},targetKey=Cover.targetKey({...target,projectId:'music_cover_ui_fixture'});
  async function makeCandidate(index,color,status) {
    const bytes=syntheticPng(color),name=`synthetic-cover-${index}.png`;
    const uploaded=await api(base,'/api/v1/music/covers/assets',{method:'POST',headers:{...auth,'content-type':'application/octet-stream','Idempotency-Key':`cover-responsive-image-${index}-001`,'X-Expected-Revision':String(revision),'X-Cover-Project-ID':'music_cover_ui_fixture','X-Cover-Asset-Kind':'candidate','X-Cover-Local-Consent':'yes','X-Cover-Storage-Consent-At':new Date().toISOString(),'X-Cover-Storage-Consent-Project-ID':'music_cover_ui_fixture','X-Cover-Storage-Consent-Target-Key':targetKey,'X-Cover-Target':JSON.stringify(target),'X-Cover-Storage-Consent-Filename':encodeURIComponent(name),'X-Cover-Storage-Consent-Size-Bytes':String(bytes.length),'X-Cover-Storage-Consent-Sha256':crypto.createHash('sha256').update(bytes).digest('hex'),'X-Cover-Filename':encodeURIComponent(name),'X-Cover-Mime-Type':'image/png'},body:bytes});
    revision=uploaded.revision;const created=await api(base,'/api/v1/music/covers',{method:'POST',headers:{...auth,'content-type':'application/json','Idempotency-Key':`cover-responsive-record-${index}-001`},body:JSON.stringify({projectId:'music_cover_ui_fixture',target,audioVersionId,title:`Synthetic artwork ${index}`,prompt:`synthetic preview ${index}`,mode:'Standard',aspectRatio:'1:1',generationType:'new',references:[],coverAssetId:uploaded.asset.id,expectedRevision:revision})});
    revision=created.revision;const approved=await api(base,`/api/v1/music/covers/${encodeURIComponent(created.cover.id)}/approve`,{method:'POST',headers:{...auth,'content-type':'application/json','Idempotency-Key':`cover-responsive-approve-${index}-001`},body:JSON.stringify({expectedRevision:revision,targetKey})});revision=approved.revision;
    if(status==='applied'){const applied=await api(base,`/api/v1/music/covers/${encodeURIComponent(created.cover.id)}/apply`,{method:'POST',headers:{...auth,'content-type':'application/json','Idempotency-Key':`cover-responsive-apply-${index}-001`},body:JSON.stringify({expectedRevision:revision,targetKey})});revision=applied.revision;}
  }
  await makeCandidate(1,'0x17577a','applied');await makeCandidate(2,'0x9a3540','approved');return {audioVersionId,targetKey};
}
async function waitForCdp(port) {
  for (let i=0;i<100;i++) { try { return await getJson(`http://127.0.0.1:${port}/json/version`); } catch { await pause(100); } }
  throw new Error('Chromium CDP did not become ready.');
}
function createCdp(webSocketDebuggerUrl) {
  return new Promise((resolve,reject)=>{
    const ws=new WebSocket(webSocketDebuggerUrl), pending=new Map(); let nextId=0;
    ws.onerror=()=>reject(new Error('Chromium CDP WebSocket failed.'));
    ws.onopen=()=>resolve({call(method,params={}){return new Promise((ok,fail)=>{const id=++nextId;pending.set(id,{ok,fail});ws.send(JSON.stringify({id,method,params}));});},close(){ws.close();}});
    ws.onmessage=event=>{const message=JSON.parse(event.data);if(!message.id)return;const callbacks=pending.get(message.id);if(!callbacks)return;pending.delete(message.id);if(message.error)callbacks.fail(new Error(JSON.stringify(message.error)));else callbacks.ok(message.result||{});};
  });
}
async function evaluate(expression) {
  const result=await cdp.call('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});
  if(result.exceptionDetails)throw new Error(result.exceptionDetails.exception?.description||result.exceptionDetails.description||result.exceptionDetails.text||JSON.stringify(result.exceptionDetails));
  return result.result?.value;
}
async function waitFor(expression,label) {
  for(let i=0;i<120;i++){try{if(await evaluate(expression))return;}catch(_){}await pause(100);}
  throw new Error(`${label} did not become ready.`);
}
async function clean() {
  if(cdp){try{cdp.close();}catch(_){}cdp=null;}
  if(browser&&browser.exitCode==null){browser.kill('SIGTERM');await pause(150);if(browser.exitCode==null)browser.kill('SIGKILL');}
  if(server&&server.exitCode==null){server.kill('SIGTERM');await pause(150);if(server.exitCode==null)server.kill('SIGKILL');}
  browser=null;server=null;
  if(tempRoot)fs.rmSync(tempRoot,{recursive:true,force:true});
}
async function run() {
  tempRoot=fs.mkdtempSync(path.join(os.tmpdir(),'portal-cover-responsive-'));
  fs.mkdirSync(screenshotDir,{recursive:true});
  const port=await freePort(), cdpPort=await freePort(), runtime=path.join(tempRoot,'runtime'); fs.mkdirSync(runtime,{recursive:true});
  server=spawn(process.execPath,[SERVER],{env:{...process.env,PORT:String(port),HOST:'127.0.0.1',MILAD_RUNTIME_DIR:runtime,NODE_ENV:'development',MILAD_V7_MODE:'synthetic',MILAD_SYNTHETIC_TOKEN:'cover-responsive-token',MILAD_OPENAI_RESPONSES_API_KEY:'',MILAD_AUDIO_LIVE_APPROVED:''},stdio:'ignore'});
  const base=`http://127.0.0.1:${port}`;
  for(let i=0;i<100;i++){try{await getJson(`${base}/api/v1/health`);break;}catch(_){if(server.exitCode!=null)throw new Error('Synthetic server exited before ready.');await pause(50);}}
  await createPreviewFixture(base);
  browser=spawn('chromium',['--headless=new','--no-sandbox','--disable-gpu','--disable-dev-shm-usage',`--remote-debugging-port=${cdpPort}`,'--remote-allow-origins=*',`--user-data-dir=${path.join(tempRoot,'chrome')}`,'--no-first-run','about:blank'],{stdio:'ignore'});
  await waitForCdp(cdpPort);
  const targets=await getJson(`http://127.0.0.1:${cdpPort}/json/list`),target=targets.find(item=>item.type==='page');
  if(!target)throw new Error('Chromium page target was not found.');
  cdp=await createCdp(target.webSocketDebuggerUrl); await cdp.call('Page.enable'); await cdp.call('Runtime.enable');
  await cdp.call('Page.navigate',{url:`${base}/#/music`});
  await waitFor('!!window.PORTAL_DATA && !!document.querySelector(".music-studio")','Music Studio');
  await evaluate(`(() => { const s=window.PORTAL_DATA.seedState(); s.projects=[{id:'music_cover_ui_fixture',slug:'cover-ui-fixture',title:'Synthetic Cover UI Fixture',kind:'music',specialtyId:'music',status:'active',priority:'normal',progress:0,manualProgress:0,workflow:'full_songcraft',versions:[],sample:false,registryRecord:true,createdAt:new Date().toISOString(),updatedAt:new Date().toISOString(),notes:'synthetic UI-only fixture'}]; localStorage.setItem('msp_v6_state_v1',JSON.stringify(s)); location.reload(); return true; })()`);
  await waitFor('!!document.querySelector("#coverArtLab")','Cover Art Lab');
  await waitFor('document.querySelector("#coverProject")?.options.length===1','synthetic project selector');
  await waitFor('document.querySelectorAll(".cover-lab__candidate").length===2','synthetic artwork candidates');
  await waitFor('document.querySelector(".cover-lab__provider-badge")?.textContent.includes("PROVIDER OFFLINE")','provider offline badge');
  await evaluate(`(() => { const candidate=[...document.querySelectorAll('.cover-lab__candidate')].find(card=>card.querySelector('.cover-lab__status')?.textContent.includes('تأیید')); candidate?.querySelector('[data-cover-target]')?.click(); return true; })()`);
  await waitFor('document.querySelector("#coverAudioVersion")?.value && document.querySelector("#coverCanonicalSongId")?.value','exact audio/song target selection');
  await evaluate(`(() => { const candidate=[...document.querySelectorAll('.cover-lab__candidate')].find(card=>card.querySelector('.cover-lab__status')?.textContent.includes('تأیید')); candidate?.querySelector('[data-cover-select]')?.click(); return true; })()`);
  await waitFor('document.querySelectorAll(".cover-lab__comparison img").length===2 && [...document.querySelectorAll(".cover-lab__comparison img")].every(image=>image.src.startsWith("blob:"))','current/candidate visual comparison');
  const comparisonImages=await evaluate(`(() => [...document.querySelectorAll('.cover-lab__comparison img')].map(image=>image.src))()`);
  if(comparisonImages[0]===comparisonImages[1])throw new Error('Current and selected candidate previews must be distinct synthetic artwork assets.');
  await evaluate(`(() => { window.__coverRequests=[]; const original=window.fetch.bind(window); window.fetch=(input,init={})=>{const url=String(input);if(/suno\\.com|api\\.suno/i.test(url))window.__coverRequests.push(url);return original(input,init);}; return true; })()`);
  await pause(450);
  const magicCheck=await evaluate(`(() => { const f=document.querySelector('[data-cover-field="mainSubject"]'); f.value='Synthetic cover subject'; f.dispatchEvent(new Event('input',{bubbles:true})); document.querySelector('#coverMagic').click(); return document.querySelector('#coverPrompt').value.includes('Synthetic cover subject'); })()`);
  if(!magicCheck)throw new Error('Local Magic Prompt did not compose the entered field.');
  const launchButton=await evaluate(`!!document.querySelector('.music-card [data-cover-open]') && !!document.querySelector('.audio-intel__head [data-cover-open]')`);
  if(!launchButton)throw new Error('Music card or audio handoff New Cover entry point is missing.');
  const cardLaunch=await evaluate(`(() => { document.querySelector('.music-card [data-cover-open]').click(); return true; })()`);
  await waitFor(`window.PortalCoverArtLab?.selectedProjectId()==='music_cover_ui_fixture' && document.querySelector('#coverProject')?.value==='music_cover_ui_fixture'`,'song-card New Cover selection');
  const handoffLaunch=await evaluate(`(() => { document.querySelector('.audio-intel__head [data-cover-open]').click(); return true; })()`);
  await waitFor(`window.PortalCoverArtLab?.selectedProjectId()==='music_cover_ui_fixture' && document.querySelector('#coverProject')?.value==='music_cover_ui_fixture'`,'audio-handoff New Cover selection');

  const results=[];
  for(const [width,height] of viewports){
    await cdp.call('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:width<=600});
    await pause(300);
    const scrolled=await evaluate(`(() => {document.documentElement.style.scrollBehavior='auto';const p=document.querySelector('#coverArtLab');window.scrollTo({top:p.getBoundingClientRect().top+window.scrollY,behavior:'instant'});return true;})()`); void scrolled;
    await pause(200);
    const metrics=await evaluate(`(() => {const root=document.documentElement,p=document.querySelector('#coverArtLab'),r=p.getBoundingClientRect();return {innerWidth,innerHeight,clientWidth:root.clientWidth,scrollWidth:root.scrollWidth,panelLeft:Math.round(r.left),panelRight:Math.round(r.right),panelWidth:Math.round(r.width),panelClientWidth:p.clientWidth,panelScrollWidth:p.scrollWidth,providerBadge:document.querySelector('.cover-lab__provider-badge')?.textContent||'',magicPrompt:document.querySelector('#coverPrompt')?.value||'',sunorequests:(window.__coverRequests||[]).length};})()`);
    const fail=metrics.scrollWidth>metrics.clientWidth+1||metrics.panelLeft< -1||metrics.panelRight>metrics.clientWidth+1||metrics.panelScrollWidth>metrics.panelClientWidth+1;
    results.push({viewport:`${width}x${height}`,status:fail?'FAIL':'PASS',...metrics});
    const image=await cdp.call('Page.captureScreenshot',{format:'png',fromSurface:true,captureBeyondViewport:false});
    const output=path.join(screenshotDir,`COVER-ART-LAB-${width}x${height}.png`);fs.writeFileSync(output,Buffer.from(image.data,'base64'));results[results.length-1].screenshot=path.relative(path.join(__dirname,'..'),output);
    await evaluate(`(() => {document.querySelector('.cover-lab__comparison')?.scrollIntoView({block:'start',behavior:'instant'});return true;})()`);await pause(180);
    const preview=await cdp.call('Page.captureScreenshot',{format:'png',fromSurface:true,captureBeyondViewport:false});
    const previewOutput=path.join(screenshotDir,`COVER-ART-PREVIEW-${width}x${height}.png`);fs.writeFileSync(previewOutput,Buffer.from(preview.data,'base64'));results[results.length-1].previewScreenshot=path.relative(path.join(__dirname,'..'),previewOutput);
  }
  if(results.some(item=>item.status!=='PASS'))throw new Error(`Responsive layout overflow: ${JSON.stringify(results)}`);
  if(results.some(item=>item.sunorequests!==0))throw new Error('Unexpected Suno/provider request detected.');
  await cdp.call('Page.navigate',{url:`${base}/#/music`});
  await waitFor('document.querySelector("#musicCreateProject") && document.querySelector("#musicProjectForm")');
  const openMusicForm=await evaluate(`(() => {document.querySelector('#musicCreateProject').click();return true;})()`);
  await waitFor('document.querySelector("#musicProjectForm [name=workflow]") && document.querySelector("#musicProjectForm [name=title]")');
  const intakeDir=path.join(__dirname,'..','reports','music-intake');fs.mkdirSync(intakeDir,{recursive:true});
  const musicViewports=[];
  for(const [width,height] of viewports){
    await cdp.call('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:width<=600});await pause(220);
    const metrics=await evaluate(`(() => {const root=document.documentElement,form=document.querySelector('#musicProjectForm'),r=form.getBoundingClientRect();return {innerWidth,clientWidth:root.clientWidth,scrollWidth:root.scrollWidth,formLeft:Math.round(r.left),formRight:Math.round(r.right),formWidth:Math.round(r.width),formClientWidth:form.clientWidth,formScrollWidth:form.scrollWidth,workflowOptions:form.querySelectorAll('[name=workflow]').length,requiredTitle:!!form.querySelector('[name=title][required]'),requestedModel:!!form.querySelector('[name=requestedModel]'),permissionGate:!!form.querySelector('[name=referencePermission]'),revisionHistory:true};})()`);
    const fail=metrics.scrollWidth>metrics.clientWidth+1||metrics.formLeft< -1||metrics.formRight>metrics.clientWidth+1||metrics.formScrollWidth>metrics.formClientWidth+1;
    musicViewports.push({viewport:`${width}x${height}`,status:fail?'FAIL':'PASS',...metrics});
    const shot=await cdp.call('Page.captureScreenshot',{format:'png',fromSurface:true,captureBeyondViewport:false});fs.writeFileSync(path.join(intakeDir,`MUSIC-INTAKE-${width}x${height}.png`),Buffer.from(shot.data,'base64'));
  }
  await evaluate(`(() => {const original=window.fetch.bind(window);window.__musicExternalRequests=[];window.fetch=(input,init)=>{const url=new URL(typeof input==='string'?input:input.url,location.href);if(url.origin!==location.origin)window.__musicExternalRequests.push(url.href);return original(input,init);};const f=document.querySelector('#musicProjectForm');f.querySelector('[name=title]').value='Browser intake acceptance';f.querySelector('[name=requestedModel]').value='suno-v6';f.querySelector('[name=workflow][value=full_songcraft]').checked=true;f.querySelector('[name=lyricsV0]').value='فارسی: متن نمونه برای آزمون';f.requestSubmit();return true;})()`);
  await waitFor(`(() => {const s=JSON.parse(localStorage.getItem('msp_v6_state_v1')||'{}');return (s.projects||[]).some(p=>p.title==='Browser intake acceptance'&&p.musicIntake?.workflow==='full_songcraft'&&p.musicIntake?.lyricsV0==='فارسی: متن نمونه برای آزمون'&&(p.musicIntakeHistory||[]).length===1);})()`);
  const musicAcceptance=await evaluate(`(() => {const s=JSON.parse(localStorage.getItem('msp_v6_state_v1')||'{}'),p=(s.projects||[]).find(p=>p.title==='Browser intake acceptance');return {record:!!p,workflow:p?.musicIntake?.workflow||null,persianLyrics:p?.musicIntake?.lyricsV0||null,history:p?.musicIntakeHistory?.length||0,creditCap:p?.musicIntake?.settings?.creditCeilingRequested??null,providerRequests:window.__musicExternalRequests||[]};})()`);
  if(musicViewports.some(item=>item.status!=='PASS')||musicViewports.some(item=>item.workflowOptions<2||!item.requiredTitle||!item.requestedModel||!item.permissionGate))throw new Error(`Music intake UI acceptance failed: ${JSON.stringify(musicViewports)}`);
  if(!openMusicForm||!musicAcceptance.record||musicAcceptance.workflow!=='full_songcraft'||musicAcceptance.persianLyrics!=='فارسی: متن نمونه برای آزمون'||musicAcceptance.history!==1||musicAcceptance.creditCap!==0||musicAcceptance.providerRequests.length)throw new Error(`Music intake save/provider gate acceptance failed: ${JSON.stringify(musicAcceptance)}`);
  process.stdout.write(JSON.stringify({suite:'cover-art-and-music-intake-ui',status:'PASS',coverArtViewports:results,musicIntakeViewports:musicViewports,musicAcceptance,checks:{localPromptHelper:magicCheck,musicCardAndAudioHandoffEntryPoints:launchButton,songCardClick:cardLaunch,audioHandoffClick:handoffLaunch,noSunoRequests:true,musicIntakeCTA:true,workflowAndRightsGates:true,privateDraftRevisionSaved:true,noMusicProviderRequest:musicAcceptance.providerRequests.length===0}},null,2)+'\n');
}
run().catch(error=>{process.stderr.write(`${error.stack||error}\n`);process.exitCode=1;}).finally(clean);
