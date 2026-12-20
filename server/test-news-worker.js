'use strict';
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const assert=require('node:assert/strict');
const root=fs.mkdtempSync(path.join(os.tmpdir(),'news-clock-'));
const inbox=path.join(root,'news-inbox');
fs.mkdirSync(inbox);
const at='2026-12-18T19:30:00Z';
const file=path.join(inbox,'2026-12-18.json');
const row={category:'ai',originalUrl:'https://example.org/article',source:'QA',title:'آزمون',summary:'آزمایشی',publishedAt:'2026-12-18T12:00:00Z'};
Object.assign(process.env,{MILAD_RUNTIME_DIR:root,MILAD_V7_MODE:'synthetic',MILAD_SYNTHETIC_TOKEN:'local-qa',NODE_ENV:'development',MILAD_NEWS_HOSTS:'example.org'});
const app=require('./index');
async function run(){
  assert.equal(await app.scheduledNews(at),null);
  process.env.MILAD_NEWS_SCHEDULE='reviewed-files';
  assert.equal(await app.scheduledNews(at),null);
  fs.writeFileSync(file,'invalid');
  assert.equal(await app.scheduledNews('2026-12-18T19:29:59Z'),null);
  assert.equal((await app.scheduledNews(at)).state,'failed');
  fs.writeFileSync(file,JSON.stringify([row]));
  assert.equal(await app.scheduledNews(at),null);
  const retry='2026-12-18T19:35:00Z';
  const results=await Promise.all([app.scheduledNews(retry),app.scheduledNews(retry)]);
  assert.equal(results[0].state,'partial');
  assert.equal(results[1],null);
  const child=require('node:child_process').spawnSync(process.execPath,['-e',`
    const a=require('./server/index');
    a.scheduledNews('2026-12-18T22:00:00Z').then(x=>{
      const db=a.loadDb().db;
      if(x||db.newsReceipts.length!==2||db.newsSnapshot.generatedBy!=='reviewed-schedule')process.exitCode=1;
    });
  `],{cwd:path.dirname(__dirname)});
  assert.equal(child.status,0);
  assert.equal(app.loadDb().db.revision,2);
  console.log('PASS news worker, late input, invalid feed, retry, deduplication and restart');
}
run().finally(()=>fs.rmSync(root,{recursive:true,force:true}));
