'use strict';
// Foreground, user-initiated bridge. No network configuration at module load.
const http = require('node:http');
const { execFile, spawn } = require('node:child_process');
const { promisify } = require('node:util');
const { once } = require('node:events');
const { setTimeout: delay } = require('node:timers/promises');
const route = '/api/v1/sara';
const cli = 'C:\\Program Files\\Tailscale\\tailscale.exe';

function identity(status) {
  const host = status.Self?.DNSName?.replace(/\.$/, '');
  const login = status.User?.[status.Self?.UserID]?.LoginName;
  if (status.BackendState !== 'Running' || !status.CurrentTailnet?.MagicDNSEnabled ||
      !host || !/^[a-z0-9-]+\.[a-z0-9-]+\.ts\.net$/i.test(host) ||
      !login || status.Self.Tags?.length) throw Error('identity');
  return { login, host };
}
function occupied(config) {
  // Never replace another Serve listener or accept a public route.
  return !!(config.TCP?.['8443'] || Object.keys(config.Web || {}).some(k => k.endsWith(':8443')) ||
    Object.values(config.AllowFunnel || {}).some(Boolean) ||
    Object.values(config.Foreground || {}).some(occupied));
}

function createRelay(login, port = 3970) {
  const server = http.createServer({requestTimeout:15000, headersTimeout:6000}, async (req, res) => {
    const h = req.headers;
    const fail = status => {
      if (res.headersSent) return res.destroy();
      res.writeHead(status, {'cache-control':'no-store',connection:'close'});
      res.end();
    };
    // Serve injects the verified user identity. Tagged devices aren't eligible.
    if (!login || h['tailscale-user-login'] !== login || h.origin || h.cookie ||
        h['sec-fetch-site'] || h['tailscale-funnel-request']) return fail(403);
    if (req.url !== route || !['GET','POST'].includes(req.method)) return fail(404);
    const isPost = req.method === 'POST';
    const pair = isPost && h['x-sara-pair'] === '1' && !h.authorization;
    if (!pair && (h['x-sara-pair'] || !/^Bearer sara_[a-f0-9]{64}$/.test(h.authorization))) return fail(403);
    const headers = pair ? {'x-sara-pair':'1'} : {authorization:h.authorization};
    if(!isPost&&h['x-sara-voice']==='1')headers['x-sara-voice']='1';
    let body;
    if (isPost) {
      if (!/^application\/json(?:;|$)/i.test(h['content-type'])) return fail(415);
      if (!/^[a-zA-Z0-9][\w.:-]{7,127}$/.test(h['idempotency-key'] || '')) return fail(400);
      headers['idempotency-key'] = h['idempotency-key'];
      headers['content-type'] = 'application/json';
      const chunks = [];
      let size = 0;
      try {
        for await (const chunk of req.iterator({destroyOnReturn:false})) {
          size += chunk.length;
          if (size > 65536) return fail(413);
          chunks.push(chunk);
        }
        body = Buffer.concat(chunks);
        const data = JSON.parse(body);
        if (pair ? data.action !== 'exchange' || !/^[a-f0-9]{20}$/.test(data.code)
                 : !['thread','message','task','edit','report','cancel','voiceStart','voiceStop'].includes(data.action)) return fail(403);
      } catch {return fail(400);}
    }
    const upstream = http.request({hostname:'127.0.0.1',port,path:route,method:req.method,headers,agent:false}, response => {
      if (!response.headers['content-type']?.startsWith('application/json')) {
        response.destroy();return fail(502);
      }
      res.writeHead(response.statusCode,{'content-type':'application/json; charset=utf-8','cache-control':'no-store'});
      response.on('error',()=>res.destroy());
      response.pipe(res);
    });
    upstream.on('error',()=>fail(502));
    res.on('close',()=>upstream.destroy());
    upstream.setTimeout(10000,()=>upstream.destroy());
    upstream.end(body);
  });
  server.maxConnections = 12;
  return server;
}

async function main() {
  let serve, relay;
  function stop(reason) {
    relay?.close();
    relay?.closeAllConnections();
    if (serve?.exitCode === null) serve.kill();
    if(reason) process.stdout.write(reason + '\n');
    process.exit(reason ? 1 : 0);
  }
  process.stdin.once('end',()=>stop());
  process.stdin.resume();
  process.stdout.on('error',()=>stop());
  const read = async (...args)=>JSON.parse((await promisify(execFile)(cli,[...args,'--json'],
    {windowsHide:true,timeout:5000,maxBuffer:4194304})).stdout);
  let step='cli';
  try {
    const status = await read('status');
    step='identity';
    const {host,login} = identity(status);
    step='config';
    if (occupied((await read('serve','status')) ?? {})) return stop('busy');
    step='relay';
    relay=createRelay(login);
    relay.listen(0,'127.0.0.1');
    await once(relay,'listening');
    const target = 'http://127.0.0.1:'+relay.address().port;
    step='serve';
    serve=spawn(cli,['serve','--https=8443',target],{windowsHide:true,stdio:'ignore'});
    serve.once('error',()=>stop('serve'));
    serve.once('exit',()=>stop('serve'));
    for(let n=0;n<12;n++){
      await delay(750);
      const state=(await read('serve','status')) ?? {};
      const configs=[state,...Object.values(state.Foreground || {})];
      if(configs.some(c=>Object.values(c.AllowFunnel||{}).some(Boolean))) return stop('busy');
      if(configs.some(c=>c.Web?.[host+':8443']?.Handlers?.['/']?.Proxy===target)){
        process.stdout.write('https://'+host+':8443\n');
        return;
      }
    }
    stop('serve');
  }catch {stop(step);}
}
module.exports={createRelay,identity,occupied};
if(require.main===module)main();
