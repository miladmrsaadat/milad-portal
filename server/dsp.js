'use strict';
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),{spawn}=require('node:child_process');
async function verify(asset,runtime){
 if(!asset||!/^[a-f0-9]{64}$/.test(asset.sourceSha256))throw Error('missing_audio');
 const file=path.join(runtime,'audio-assets',asset.sourceSha256+'.blob');
 const h=crypto.createHash('sha256');
 for await(const b of fs.createReadStream(file))h.update(b);
 if(h.digest('hex')!==asset.sourceSha256)throw Error('corrupt_audio');
 return file;
}
function db(x){return x?Math.round(2000*Math.log10(x))/100:null}
async function measure(asset,runtime){
 const file=await verify(asset,runtime);
 const {sampleRate,channels,durationSec,segments}=asset;
 if(![1,2].includes(channels)||sampleRate>192000||durationSec>1800)throw Error('unsupported_format');
 const child=spawn('ffmpeg',['-nostdin','-v','error','-protocol_whitelist','file,pipe','-i',file,'-map','0:a:0','-t',String(durationSec+.1),'-f','f32le','pipe:1'],{timeout:90000,stdio:['ignore','pipe','ignore']});
 const result=new Promise(resolve=>{
   child.once('error',()=>resolve(false));child.once('close',code=>resolve(code===0));
 });
 const states=segments.map(s=>({start:s.offsetSec,hash:crypto.createHash('sha256'),count:0,sum:0,peak:0,clipped:0}));
 let rest=Buffer.alloc(0),idx=0,n=0,bin=0,energy=0,silent=null;
 const wave=[],silence=[];
 const buckets=Math.min(1800,Math.ceil(durationSec*120));
 const peaks=Array.from({length:channels},()=>new Uint16Array(buckets));
 const frame=Math.round(sampleRate*.1)*channels;
 for await(const chunk of child.stdout){
   const b=Buffer.concat([rest,chunk]);let i=0;
   while(i+4<=b.length){
     const x=b.readFloatLE(i);i+=4;
     if(!Number.isFinite(x)){child.kill();throw Error('invalid_pcm')}
     const s=states[idx];
     s.sum+=x*x;s.peak=Math.max(s.peak,Math.abs(x));s.count++;if(Math.abs(x)>=1)s.clipped++;
     const channel=peaks[n%channels],column=Math.min(buckets-1,Math.floor(Math.floor(n/channels)*buckets/(sampleRate*durationSec)));
     channel[column]=Math.max(channel[column],Math.round(Math.min(1,Math.abs(x))*65535));
     energy+=x*x;n++;
     if(n%frame===0){
       const rms=Math.sqrt(energy/frame),at=n/channels/sampleRate;
       wave.push(Math.round(1000*rms));energy=0;
       if(rms<.001&&silent===null)silent=at-.1;
       if(rms>=.001&&silent!==null){if(at-.1-silent>.29)silence.push([+silent.toFixed(2),+(at-.1).toFixed(2)]);silent=null}
     }
     if(idx+1<states.length&&n>=Math.round(states[idx+1].start*sampleRate)*channels){s.hash.update(b.subarray(bin,i));bin=i;idx++}
   }
   states[idx].hash.update(b.subarray(bin,i));bin=0;rest=b.subarray(i);
 }
 const seconds=n/channels/sampleRate;
 if(silent!==null&&seconds-silent>=.3)silence.push([+silent.toFixed(2),+seconds.toFixed(2)]);
 if(!await result||!n||rest.length||Math.abs(seconds-durationSec)>.25)throw Error('incomplete_audio');
 return {method:'ffmpeg-pcm-f32le/1',seconds,sampleRate,channels,peaks:peaks.map(row=>Array.from(row)),silence,windowMs:100,wave,
   segments:states.filter(s=>s.count).map(s=>({start:s.start,duration:s.count/channels/sampleRate,peakDbfs:db(s.peak),rmsDbfs:db(Math.sqrt(s.sum/s.count)),clippedSamples:s.clipped,pcmSha256:s.hash.digest('hex')}))};
}
module.exports={verify,measure};
