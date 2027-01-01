'use strict';
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),assert=require('node:assert/strict');
const {execFileSync}=require('node:child_process');
const {analyse}=require('./acoustics');
const root=fs.mkdtempSync(path.join(os.tmpdir(),'portal-acoustics-'));
async function fixture(expr,seconds=24){
 const filename=path.join(root,'track.wav');
 execFileSync('ffmpeg',['-y','-loglevel','error','-f','lavfi','-i','aevalsrc='+expr+':s=16000:d='+seconds,filename]);
 return analyse(filename,seconds);
}
async function run(){
 const silent=await fixture('0',16);
 assert.equal(silent.integratedLUFS,null);assert.equal(silent.truePeakDbTP,null);
 assert.deepEqual(silent.estimates.sections,[]);assert.equal(silent.estimates.bpm,null);
 const tone=await fixture('0.125*sin(2*PI*440*t)');
 assert.equal(tone.estimates.key,null);assert.deepEqual(tone.estimates.sections,[]);
 assert(Math.abs(tone.truePeakDbTP+18.1)<.2);assert(Math.abs(tone.integratedLUFS+21.8)<.2);
 const beat=await fixture("0.45*sin(2*PI*220*t)*lt(mod(t\\,0.5)\\,0.1)");
 assert.equal(beat.estimates.bpm,120);
 const mix=await fixture('0.04*sin(2*PI*180*t)+0.4*sin(2*PI*1000*t)*(between(t\\,6\\,12)+between(t\\,18\\,24))');
 console.log(mix);
 assert.deepEqual(mix.estimates.sections.map(x=>x.second),[0,6,12,18]);
 assert.equal(mix.estimates.sections.filter(x=>x.label==='Chorus').length,2);
 const chord=await fixture('0.34*sin(2*PI*261.63*t)+0.17*sin(2*PI*329.63*t)+0.22*sin(2*PI*392*t)+0.07*sin(2*PI*349.23*t)+0.1*sin(2*PI*293.66*t)');
 assert.equal(chord.estimates.key,'C major');
 console.log('PASS');
}
run().catch(e=>{console.error(e);process.exitCode=1}).finally(()=>fs.rmSync(root,{recursive:true,force:true}));
