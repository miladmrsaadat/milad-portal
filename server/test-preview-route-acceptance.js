'use strict';

const assert=require('node:assert/strict');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const {spawn}=require('node:child_process');
const baseUrl=process.env.PORTAL_PREVIEW_URL||'http://127.0.0.1:3000';
const screenshots=process.env.PREVIEW_SCREENSHOT_DIR||path.join(__dirname,'..','reports','preview-acceptance');
const viewports=[[1920,1080],[1440,900],[1080,1920],[390,844],[360,800]];
const routes=[
  {name:'home',hash:'#/',ready:`!!document.querySelector('.landing-page')`},
  {name:'dashboard',hash:'#/dashboard',ready:`!!document.querySelector('.dashboard-page')`},
  {name:'news',hash:'#/news',ready:`!!document.querySelector('.news-hub')&&document.querySelectorAll('.news-category').length===15`},
  {name:'news-invalid',hash:'#/news/not-a-real-category',ready:`!!document.querySelector('.news-route-error')`},
  {name:'command',hash:'#/command',ready:`!!document.querySelector('.command-vitals [role=status]') && !!document.querySelector('.command-room a[href="#/news"]') && !document.querySelector('.command-room #quickForm')`},
  {name:'music',hash:'#/music',ready:`!!document.querySelector('.music-studio')&&!!document.querySelector('#musicCreateProject')`}
];
const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));
let browser=null,cdp=null,tempRoot=null;
async function getJson(url){const r=await fetch(url);if(!r.ok)throw new Error(`${r.status} ${url}`);return r.json();}
async function freePort(){return new Promise((resolve,reject)=>{const net=require('node:net'),s=net.createServer();s.once('error',reject);s.listen(0,'127.0.0.1',()=>{const p=s.address().port;s.close(e=>e?reject(e):resolve(p));});});}
async function waitForCdp(port){for(let i=0;i<100;i++){try{return await getJson(`http://127.0.0.1:${port}/json/version`);}catch{await pause(100);}}throw new Error('Chromium CDP did not become ready.');}
function createCdp(url){return new Promise((resolve,reject)=>{const ws=new WebSocket(url),pending=new Map();let seq=0;ws.onerror=()=>reject(new Error('CDP WebSocket failed'));ws.onopen=()=>resolve({call(method,params={}){return new Promise((ok,fail)=>{const id=++seq;pending.set(id,{ok,fail});ws.send(JSON.stringify({id,method,params}));});},close(){ws.close();}});ws.onmessage=e=>{const m=JSON.parse(e.data);if(!m.id)return;const p=pending.get(m.id);if(!p)return;pending.delete(m.id);m.error?p.fail(new Error(JSON.stringify(m.error))):p.ok(m.result||{});};});}
async function evaluate(expression){const r=await cdp.call('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});if(r.exceptionDetails)throw new Error(r.exceptionDetails.exception?.description||r.exceptionDetails.text||JSON.stringify(r.exceptionDetails));return r.result?.value;}
async function waitFor(expression,label){for(let i=0;i<120;i++){try{if(await evaluate(expression))return;}catch{}await pause(100);}throw new Error(`${label} did not become ready.`);}
async function captureFullPage(file){const m=await cdp.call('Page.getLayoutMetrics'),size=m.cssContentSize||m.contentSize;const image=await cdp.call('Page.captureScreenshot',{format:'png',fromSurface:true,captureBeyondViewport:true,clip:{x:0,y:0,width:Math.max(1,size.width),height:Math.max(1,size.height),scale:1}});fs.writeFileSync(file,Buffer.from(image.data,'base64'));}
async function clean(){if(cdp){try{cdp.close();}catch{}cdp=null;}if(browser&&browser.exitCode==null){browser.kill('SIGTERM');await pause(150);if(browser.exitCode==null)browser.kill('SIGKILL');}browser=null;if(tempRoot)fs.rmSync(tempRoot,{recursive:true,force:true});}
async function run(){
  tempRoot=fs.mkdtempSync(path.join(os.tmpdir(),'portal-v7-preview-routes-'));fs.mkdirSync(screenshots,{recursive:true});
  const cdpPort=await freePort();browser=spawn('chromium',['--headless=new','--no-sandbox','--disable-gpu','--disable-dev-shm-usage',`--remote-debugging-port=${cdpPort}`,'--remote-allow-origins=*',`--user-data-dir=${path.join(tempRoot,'chrome')}`,'--no-first-run','about:blank'],{stdio:'ignore'});
  await waitForCdp(cdpPort);const targets=await getJson(`http://127.0.0.1:${cdpPort}/json/list`),target=targets.find(x=>x.type==='page');assert.ok(target,'Chromium page target');
  cdp=await createCdp(target.webSocketDebuggerUrl);await cdp.call('Page.enable');await cdp.call('Runtime.enable');
  const source=`(() => {window.__previewExternalRequests=[];const original=window.fetch.bind(window);window.fetch=(input,init)=>{const u=new URL(typeof input==='string'?input:input.url,location.href);if(u.origin!==location.origin)window.__previewExternalRequests.push(u.href);return original(input,init)};})();`;
  await cdp.call('Page.addScriptToEvaluateOnNewDocument',{source});await cdp.call('Page.navigate',{url:`${baseUrl.replace(/\/$/,'')}/#/`});await waitFor(routes[0].ready,'preview home');
  const captureSet=new Set(['home:1920','home:1440','home:1080','home:390','home:360','dashboard:1440','dashboard:1080','dashboard:390','dashboard:360','news:1440','news:390','command:1440','command:390','music:1920','music:1440','music:1080','music:390','music:360']);
  const results=[];let newsListEvidence=null;
  for(const [width,height] of viewports){
    await cdp.call('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:width<=600});
    for(const route of routes){
      await evaluate(`location.hash=${JSON.stringify(route.hash)}`);await waitFor(route.ready,`${route.name} ${width}x${height}`);await pause(120);
      const metrics=await evaluate(`(() => {const root=document.documentElement;return {width:innerWidth,height:innerHeight,clientWidth:root.clientWidth,scrollWidth:root.scrollWidth,scrollHeight:root.scrollHeight,appTextLength:document.querySelector('#app')?.innerText.length||0,privateAssets:performance.getEntriesByType('resource').map(x=>x.name).filter(x=>x.includes('/assets/brand/')||x.includes('/assets/girls/')||x.includes('/assets/media/')||x.includes('/assets/js/data.js'))};})()`);
      const fail=metrics.scrollWidth>metrics.clientWidth+1||metrics.appTextLength<8||metrics.privateAssets.length>0;
      results.push({route:route.name,viewport:`${width}x${height}`,status:fail?'FAIL':'PASS',...metrics});
      if(route.name==='news'&&width===1440){newsListEvidence=await evaluate(`(() => ({categoryCount:document.querySelectorAll('.news-category').length,slotCount:document.querySelectorAll('.news-item').length,sourceLinks:document.querySelectorAll('.news-source-link').length,allSynthetic:[...document.querySelectorAll('.news-item')].every(x=>x.classList.contains('news-item--demo')),state:document.querySelector('#newsSnapshotState')?.textContent||''}))()`);}
      if(captureSet.has(`${route.name}:${width}`)){
        const file=path.join(screenshots,`${route.name.toUpperCase()}-${width}x${height}-FULL.png`);await captureFullPage(file);results[results.length-1].screenshot=path.relative(path.join(__dirname,'..'),file);
      }
    }
  }
  assert.ok(results.every(x=>x.status==='PASS'),`route/layout acceptance failed: ${JSON.stringify(results.filter(x=>x.status!=='PASS'))}`);
  assert.ok(newsListEvidence&&newsListEvidence.categoryCount===15&&newsListEvidence.slotCount===45&&newsListEvidence.sourceLinks===0&&newsListEvidence.allSynthetic,`News overview evidence failed: ${JSON.stringify(newsListEvidence)}`);
  await cdp.call('Emulation.setDeviceMetricsOverride',{width:1440,height:900,deviceScaleFactor:1,mobile:false});
  await evaluate(`location.hash='#/news'`);await waitFor(routes[2].ready,'News overview before category walkthrough');
  const categoryIds=await evaluate(`(() => [...document.querySelectorAll('#newsGrid .news-category a[href^="#/news/"]')].map(a=>decodeURIComponent(a.getAttribute('href').split('/').pop())))()`);
  const categoryChecks=[];for(const id of categoryIds){await evaluate(`location.hash=${JSON.stringify(`#/news/${id}`)}`);await waitFor(`!!document.querySelector('.news-category--detail')`,`News category ${id}`);const record=await evaluate(`({detail:!!document.querySelector('.news-category--detail'),items:document.querySelectorAll('.news-category--detail .news-item').length,invalid:!!document.querySelector('.news-route-error')})`);categoryChecks.push({id,...record});}
  await evaluate(`location.hash='#/news/not-a-real-category'`);await waitFor(routes[3].ready,'invalid News category guard');
  await evaluate(`location.hash='#/'`);await waitFor(routes[0].ready,'Home for keyboard focus test');await cdp.call('Input.dispatchKeyEvent',{type:'rawKeyDown',key:'Tab',code:'Tab',windowsVirtualKeyCode:9});await cdp.call('Input.dispatchKeyEvent',{type:'keyUp',key:'Tab',code:'Tab',windowsVirtualKeyCode:9});
  const focus=await evaluate(`({tag:document.activeElement?.tagName,href:document.activeElement?.getAttribute('href'),visible:!!document.activeElement?.matches(':focus-visible')})`);
  await cdp.call('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'reduce'}]});await pause(120);
  const reducedMotion=await evaluate(`({requested:matchMedia('(prefers-reduced-motion: reduce)').matches,homeAnimationDuration:getComputedStyle(document.querySelector('.demo-pod-art')||document.querySelector('.landing-page')).animationDuration})`);
  const externalRequests=await evaluate(`[...window.__previewExternalRequests]`);
  assert.equal(categoryIds.length,15,'all 15 News categories must expose detail links');assert.ok(categoryChecks.every(x=>x.detail&&x.items===3&&!x.invalid),`News category detail failed: ${JSON.stringify(categoryChecks.filter(x=>!x.detail||x.items!==3||x.invalid))}`);
  assert.ok(focus.tag&&focus.visible,'keyboard Tab must reach a visible focus target');assert.equal(reducedMotion.requested,true);assert.deepEqual(externalRequests,[],'Preview must not call external providers or feeds');
  process.stdout.write(JSON.stringify({suite:'preview-route-acceptance',status:'PASS',preview:baseUrl,viewports,routes:results,newsListEvidence,newsCategoryCount:categoryIds.length,newsCategoryDetailsPassed:categoryChecks.length,invalidNewsCategoryGuard:true,keyboardFocus:focus,reducedMotion,externalRequests,checks:{noHorizontalOverflow:results.every(x=>x.status==='PASS'),syntheticNewsOnly:newsListEvidence.allSynthetic,privateAssetsNeverRequested:results.every(x=>x.privateAssets.length===0),noExternalRequests:externalRequests.length===0,allNewsDetailsReachable:categoryChecks.length===15}},null,2)+'\n');
}
run().catch(error=>{process.stderr.write(`${error.stack||error}\n`);process.exitCode=1;}).finally(clean);
