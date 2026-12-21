'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const film=require('./film');
const seq=[{id:'s_1',title:'شب و آسمان',caption:'آزمون تصویر',color:'#073344',seconds:3,locked:true},
  {id:'s_2',title:'طلوع',caption:'صحنهٔ دوم',color:'#390f36',seconds:4,locked:false}];
const first=film.timeline(seq);
assert.throws(()=>film.timeline(seq.slice(1),first),/locked/);
assert.throws(()=>film.timeline([{...seq[0],id:'../file'}]));
assert.match(film.subtitles(first),/00:00:03,000 --> 00:00:07,000/);
assert.match(film.subtitles(first,true),/^WEBVTT/);
const track={projectId:'music',assetId:'version',hash:'a'.repeat(64),offset:1,volume:.8,rights:true};
const db={projects:[{id:'music',kind:'music',selectedLocalAudioId:'version'}],
  audioAssets:[{projectId:'music',id:'version',sourceSha256:track.hash,durationSec:8}]};
assert.deepEqual(film.soundtrack(track,db,7),track);
for(const invalid of [{hash:'b'.repeat(64)},{projectId:'wrong'},{rights:false},{offset:1.2},{volume:1.2},{assetId:'other'}])
  assert.throws(()=>film.soundtrack({...track,...invalid},db,7));
const timed=film.timeline(seq,null,[],[{start:1.125,end:4.2,caption:'متن فارسی'}]);
assert.match(film.subtitles(timed,true),/00:00:01.125 --> 00:00:04.200/);
assert.throws(()=>film.timeline(seq,null,[],[...timed.cues,...timed.cues]),/invalid_subtitles/);
assert.throws(()=>film.timeline(seq,null,[],[{start:6,end:8,caption:'end'}]),/invalid_subtitles/);
async function test(){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'portal-film-'));
 try{
   const preview=await film.render(timed,dir,true);
   const second=film.timeline([seq[0],{...seq[1],title:'شروع یک روز تازه'}],first);
   assert.deepEqual(first.scenes[0],second.scenes[0]);
   const final=await film.render(second,dir,false);
   assert.equal(final.width,1080);assert.equal(final.height,1920);assert.equal(final.duration,7);
   assert.equal(preview.width,540);
   const c=new AbortController();c.abort();
   await assert.rejects(film.render(second,dir,true,c.signal));
   if(process.env.PORTAL_SYNTHETIC_EVIDENCE){
     for(const [k,v] of Object.entries({preview,final}))for(const [file,hash] of Object.entries(v.files))
       fs.copyFileSync(path.join(dir,hash+'.blob'),path.join(process.env.PORTAL_SYNTHETIC_EVIDENCE,k+'-'+file));
   }
   console.log(JSON.stringify({preview,final,second},null,2));
 }finally{fs.rmSync(dir,{recursive:true,force:true})}
}
test().catch(e=>{console.error(e);process.exitCode=1});
