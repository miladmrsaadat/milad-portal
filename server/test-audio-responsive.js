'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const net = require('node:net');
const { spawn } = require('node:child_process');

const baseUrl = process.env.PORTAL_PREVIEW_URL || 'http://127.0.0.1:4188';
const screenshotDir = process.env.ASTRA_SCREENSHOT_DIR || '';
const viewports = [
  [1920, 1080], [1440, 900], [1080, 1920], [390, 844], [360, 800]
];
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));

async function freePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const port = server.address().port;
      server.close(error => error ? reject(error) : resolve(port));
    });
  });
}

async function getJson(url) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${response.status} ${url}`);
  return response.json();
}

async function waitForCdp(port) {
  for (let i = 0; i < 100; i++) {
    try { return await getJson(`http://127.0.0.1:${port}/json/version`); }
    catch { await pause(100); }
  }
  throw new Error('Chromium CDP did not become ready');
}

function createCdp(webSocketDebuggerUrl) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(webSocketDebuggerUrl);
    const pending = new Map();
    let nextId = 0;
    ws.onerror = () => reject(new Error('Chromium CDP WebSocket failed'));
    ws.onopen = () => resolve({
      call(method, params = {}) {
        return new Promise((ok, fail) => {
          const id = ++nextId;
          pending.set(id, { ok, fail });
          ws.send(JSON.stringify({ id, method, params }));
        });
      },
      close() { ws.close(); }
    });
    ws.onmessage = event => {
      const message = JSON.parse(event.data);
      if (!message.id) return;
      const callbacks = pending.get(message.id);
      if (!callbacks) return;
      pending.delete(message.id);
      if (message.error) callbacks.fail(new Error(JSON.stringify(message.error)));
      else callbacks.ok(message.result || {});
    };
  });
}

async function run() {
  const cdpPort = await freePort();
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'portal-astra-responsive-'));
  const browser = spawn('chromium', [
    '--headless=new', '--no-sandbox', '--disable-gpu', '--disable-dev-shm-usage',
    `--remote-debugging-port=${cdpPort}`, '--remote-allow-origins=*',
    `--user-data-dir=${profile}`, '--no-first-run', 'about:blank'
  ], { stdio: 'ignore', detached: true });
  let cdp;

  try {
    await waitForCdp(cdpPort);
    const targets = await getJson(`http://127.0.0.1:${cdpPort}/json/list`);
    const target = targets.find(item => item.type === 'page');
    if (!target) throw new Error('Chromium page target was not found');
    cdp = await createCdp(target.webSocketDebuggerUrl);
    await cdp.call('Page.enable');
    await cdp.call('Runtime.enable');
    if (screenshotDir) fs.mkdirSync(screenshotDir, { recursive: true });

    const results = [];
    for (const [width, height] of viewports) {
      await cdp.call('Emulation.setDeviceMetricsOverride', {
        width, height, deviceScaleFactor: 1, mobile: width <= 600
      });
      await cdp.call('Page.navigate', { url: `${baseUrl.replace(/\/$/, '')}/#/music` });

      let ready = false;
      for (let i = 0; i < 100; i++) {
        const probe = await cdp.call('Runtime.evaluate', {
          expression: `!!document.querySelector('.audio-intel')`, returnByValue: true
        });
        if (probe.result.value) { ready = true; break; }
        await pause(100);
      }
      if (!ready) throw new Error(`Astra panel did not render at ${width}x${height}`);
      await pause(250);

      const inspected = await cdp.call('Runtime.evaluate', {
        expression: `(() => {
          const root = document.documentElement;
          const panel = document.querySelector('.audio-intel');
          const rect = panel.getBoundingClientRect();
          return {
            innerWidth, innerHeight,
            clientWidth: root.clientWidth,
            scrollWidth: root.scrollWidth,
            panelLeft: Math.round(rect.left),
            panelRight: Math.round(rect.right),
            panelWidth: Math.round(rect.width),
            panelClientWidth: panel.clientWidth,
            panelScrollWidth: panel.scrollWidth
          };
        })()`, returnByValue: true
      });
      const metrics = inspected.result.value;
      const fail = metrics.scrollWidth > metrics.clientWidth + 1
        || metrics.panelLeft < -1
        || metrics.panelRight > metrics.clientWidth + 1
        || metrics.panelScrollWidth > metrics.panelClientWidth + 1;
      results.push({ viewport: `${width}x${height}`, status: fail ? 'FAIL' : 'PASS', ...metrics });

      if (screenshotDir) {
        await cdp.call('Runtime.evaluate', {
          expression: `(() => {
            document.documentElement.style.scrollBehavior='auto';
            const panel=document.querySelector('.audio-intel');
            window.scrollTo({top:panel.getBoundingClientRect().top+window.scrollY,behavior:'instant'});
          })()`
        });
        await pause(350);
        const image = await cdp.call('Page.captureScreenshot', {
          format: 'png', fromSurface: true, captureBeyondViewport: false
        });
        fs.writeFileSync(path.join(screenshotDir, `ASTRA-panel-${width}x${height}.png`), Buffer.from(image.data, 'base64'));
      }
    }

    const consentCheck = await cdp.call('Runtime.evaluate', {
      expression: `(() => {
        const input=document.querySelector('#audioSourceFile'),storage=document.querySelector('#audioStorageConsent'),external=document.querySelector('#audioExternalConsent');
        const choose=name=>{const dt=new DataTransfer();dt.items.add(new File([new Uint8Array([1,2,3])],name,{type:'audio/wav',lastModified:Date.now()}));input.files=dt.files;input.dispatchEvent(new Event('change',{bubbles:true}));};
        choose('consent-first.wav');storage.checked=true;storage.dispatchEvent(new Event('change',{bubbles:true}));const storageConsentAccepted=storage.checked;
        choose('consent-second.wav');const storageConsentClearedOnFileChange=!storage.checked;
        external.checked=true;external.dispatchEvent(new Event('change',{bubbles:true}));const providerConsentRejectedWithoutAsset=!external.checked;
        return {storageConsentAccepted,storageConsentClearedOnFileChange,providerConsentRejectedWithoutAsset};
      })()`, returnByValue: true
    });
    const consent = consentCheck.result.value;
    console.log(JSON.stringify({ viewports: results, consent }, null, 2));
    if (!consent.storageConsentAccepted || !consent.storageConsentClearedOnFileChange || !consent.providerConsentRejectedWithoutAsset) process.exitCode = 3;
    if (results.some(result => result.status !== 'PASS')) process.exitCode = 2;
    else console.log('ASTRA_RESPONSIVE_PASS');
  } finally {
    if (cdp) cdp.close();
    try { process.kill(-browser.pid, 'SIGTERM'); } catch {}
    await new Promise(resolve => {
      if (browser.exitCode !== null) return resolve();
      const timeout = setTimeout(resolve, 2500);
      browser.once('exit', () => { clearTimeout(timeout); resolve(); });
    });
    try { fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); }
    catch (error) { if (error.code !== 'ENOTEMPTY') throw error; }
  }
}

run().catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
