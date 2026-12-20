'use strict';
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict');
const {execFileSync}=require('node:child_process');
const root=fs.mkdtempSync(path.join(os.tmpdir(),'portal-dsp-')),dir=path.join(root,'audio-assets');
const dsp=require('./dsp'),audio=require('./audio-intelligence');
async function run(){
 fs.mkdirSync(dir);
 const f=path.join(dir,'fixture.wav');
 execFileSync('ffmpeg',['-v','error','-f','lavfi','-i','sine=frequency=550:sample_rate=16000:duration=910','-af',"volume=enable='between(t,898,902)':volume=0",'-ac','1',f]);
 const sourceSha256=require('node:crypto').createHash('sha256').update(fs.readFileSync(f)).digest('hex');
 const blob=path.join(dir,sourceSha256+'.blob');fs.renameSync(f,blob);
 const a={sourceSha256,sampleRate:16000,channels:1,durationSec:910};
 a.segments=audio.planSegments(a);
 const r=await dsp.measure(a,root);
 assert.equal(r.segments.length,2);
 assert.equal(r.segments[1].start,900);
 assert.equal(r.silence.length,1);assert(Math.abs(r.silence[0][0]-898)<.2&&Math.abs(r.silence[0][1]-902)<.2);
 assert.notEqual(r.segments[0].pcmSha256,r.segments[1].pcmSha256);
 fs.appendFileSync(blob,'x');await assert.rejects(dsp.measure(a,root),/corrupt_audio/);
 console.log(JSON.stringify({silence:r.silence,segments:r.segments,seconds:r.seconds}));
}
run().catch(e=>{console.error(e);process.exitCode=1}).finally(()=>fs.rmSync(root,{recursive:true,force:true}));
