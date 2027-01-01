'use strict';
// Local, opt-in analysis. EBU R128 is measured on the original channel layout.
// The separate 8 kHz mono stream is only used for suggestions, never playback.
const {spawn}=require('node:child_process');
const RATE=8000,N=2048,HOP=2000;
const windowFn=Float64Array.from({length:N},(_,i)=>.5-.5*Math.cos(2*Math.PI*i/(N-1)));
const cos=Float64Array.from(windowFn,(_,i)=>Math.cos(2*Math.PI*i/N));
const sin=Float64Array.from(windowFn,(_,i)=>-Math.sin(2*Math.PI*i/N));
function spectrum(buffer){
  const re=new Float64Array(N),im=new Float64Array(N);
  for(let i=0,j=0;i<N;i++){
    re[j]=buffer[i]*windowFn[i];
    let bit=N>>1;
    while(j&bit){j^=bit;bit>>=1}
    j^=bit;
  }
  for(let step=2;step<=N;step*=2){
    for(let i=0;i<N;i+=step)for(let j=0;j<step/2;j++){
      const a=i+j,b=a+step/2,k=j*N/step;
      const r=re[b]*cos[k]-im[b]*sin[k],t=re[b]*sin[k]+im[b]*cos[k];
      re[b]=re[a]-r;im[b]=im[a]-t;re[a]+=r;im[a]+=t;
    }
  }
  const pitch=Array(12).fill(0),bands=Array(6).fill(0);
  let total=0;
  for(let k=1;k<N/2;k++){
    const f=k*RATE/N,p=re[k]**2+im[k]**2;
    total+=p;bands[Math.min(5,Math.max(0,Math.floor(Math.log2(f/60))))]+=p;
    re[k]=p;
  }
  for(let k=21;k<380;k++){
    if(re[k]<=re[k-1]||re[k]<=re[k+1]||re[k]<total*.01)continue;
    const delta=.5*(re[k-1]-re[k+1])/(re[k-1]-2*re[k]+re[k+1]);
    const note=Math.round(69+12*Math.log2((k+delta)*RATE/N/440));
    pitch[note%12]+=Math.sqrt(re[k]);
  }
  return {db:10*Math.log10(Math.max(1e-8,total*16/(3*N*N))),bands:bands.map(v=>Math.sqrt(v/(total||1))),pitch};
}
function tempo(energy){
  if(energy.length<1200)return null;
  const flux=energy.map((v,i)=>Math.max(0,v-(energy[i-1]??v)));
  const power=flux.reduce((a,x)=>a+x*x,0);
  if(!power||Math.max(...flux)<.004)return null;
  let best=.24,period=null;
  for(let lag=33;lag<=100;lag++){
    let corr=0;
    for(let i=lag;i<flux.length;i++)corr+=flux[i]*flux[i-lag];
    const score=corr/power;
    if(score>best){best=score;period=lag}
  }
  return period?Math.round(6000/period):null;
}
function keyEstimate(frames){
  const pitch=Array(12).fill(0);
  for(const f of frames)if(f.db>-55)f.pitch.forEach((x,i)=>pitch[i]+=x);
  const total=pitch.reduce((a,b)=>a+b,0);
  if(!total||pitch.filter(v=>v>total*.035).length<4||frames.length<48)return null;
  const ranks=[];
  const profiles={major:[6.35,2.23,3.48,2.33,4.38,4.09,2.52,5.19,2.39,3.66,2.29,2.88],minor:[6.33,2.68,3.52,5.38,2.60,3.53,2.54,4.75,3.98,2.69,3.34,3.17]};
  for(const [mode,profile] of Object.entries(profiles)){
    const mean=profile.reduce((a,b)=>a+b)/12;
    for(let root=0;root<12;root++){
      let dot=0,u=0,v=0;
      profile.forEach((x,i)=>{
        const a=x-mean,b=pitch[(root+i)%12]-total/12;
        dot+=a*b;u+=a*a;v+=b*b;
      });
      ranks.push({name:'C C♯ D E♭ E F F♯ G A♭ A B♭ B'.split(' ')[root]+' '+mode,score:dot/Math.sqrt(u*v)});
    }
  }
  ranks.sort((a,b)=>b.score-a.score);
  return ranks[0].score>.65&&ranks[0].score-ranks[1].score>.07?ranks[0].name:null;
}
function sections(frames){
  if(frames.length<48)return [];
  const summary=(a,b)=>{
    let level=0;const shape=Array(6).fill(0);
    for(let i=a;i<b;i++){
      level+=Math.max(-60,frames[i].db);
      frames[i].bands.forEach((v,k)=>shape[k]+=v);
    }
    return {level:level/(b-a),shape:shape.map(v=>v/(b-a))};
  };
  const distance=(a,b)=>Math.hypot(...a.shape.map((v,i)=>v-b.shape[i]),(a.level-b.level)/24);
  const candidates=[];
  for(let i=12;i<frames.length-12;i++){
    const score=distance(summary(i-10,i),summary(i,i+10));
    if(score>.44)candidates.push({i,score});
  }
  const cuts=[0,frames.length];
  for(const {i} of candidates.sort((a,b)=>b.score-a.score)){
    if(cuts.every(j=>Math.abs(j-i)>=16))cuts.push(i);
    if(cuts.length===49)break;
  }
  if(cuts.length===2)return [];
  cuts.sort((a,b)=>a-b);
  const blocks=cuts.slice(0,-1).map((a,i)=>({...summary(a,cuts[i+1]),second:a/4}));
  // A recurring, louder texture is only a possible chorus. No lyric alignment.
  const levels=blocks.map(b=>b.level).sort((a,b)=>a-b);
  let verse=0;
  return blocks.map((b,i)=>{
    const repeated=blocks.some((other,j)=>Math.abs(j-i)>1&&distance(b,other)<.24);
    let label='Part '+(i+1);
    if(b.level<-52)label='Break';
    else if(repeated&&b.level>levels[0]+4&&b.level>=levels.at(-1)-3)label='Chorus';
    else if(i===0&&b.level<levels.at(-1)-4)label='Intro';
    else if(i===blocks.length-1&&b.level<levels.at(-1)-4)label='Outro';
    else if(repeated)label='Verse '+(++verse);
    else if(i>1&&i<blocks.length-1&&blocks.length>=5)label='Bridge';
    return {second:b.second,label};
  });
}
async function analyse(file,seconds){
  const child=spawn('ffmpeg',['-nostdin','-nostats','-hide_banner','-protocol_whitelist','file,pipe','-i',file,
    '-map','0:a:0','-t',String(seconds),'-ac','1','-ar',String(RATE),'-f','f32le','pipe:1',
    '-map','0:a:0','-t',String(seconds),'-af','ebur128=peak=true:framelog=verbose','-f','null','-'],
    {stdio:['ignore','pipe','pipe'],timeout:90000});
  const closed=new Promise(resolve=>{child.once('error',()=>resolve(false));child.once('close',code=>resolve(code===0))});
  let log='',rest=Buffer.alloc(0),count=0,sum=0,index=0,maximum=0;
  child.stderr.on('data',b=>{log=(log+b.toString()).slice(-8192)});
  const frames=[],energy=[],buffer=new Float32Array(N);
  for await(const bytes of child.stdout){
    const b=Buffer.concat([rest,bytes]);let i=0;
    for(;i+4<=b.length;i+=4){
      const x=b.readFloatLE(i);
      if(!Number.isFinite(x)||count>(seconds+1)*RATE){child.kill();throw Error('invalid_pcm')}
      buffer[index++]=x;sum+=x*x;count++;
      if(count%80===0){
        const rms=Math.sqrt(sum/80);maximum=Math.max(maximum,rms);energy.push(rms);sum=0;
      }
      if(index===N){frames.push(spectrum(buffer));buffer.copyWithin(0,HOP);index=N-HOP}
    }
    rest=b.subarray(i);
  }
  if(!await closed||rest.length||!count||Math.abs(count/RATE-seconds)>.25)throw Error('incomplete_audio');
  const report=log.slice(log.lastIndexOf('Summary:'));
  const read=re=>{const x=Number(report.match(re)?.[1]);return Number.isFinite(x)?x:null};
  const lufs=read(/I:\s+(-?[\d.]+) LUFS/),peak=read(/Peak:\s+(-?[\d.]+) dBFS/);
  return {method:'ffmpeg-ebur128/1',integratedLUFS:lufs!=null&&lufs>-70?lufs:null,truePeakDbTP:peak,
    estimates:{method:'mono-8k-fft2048-novelty/1',bpm:maximum?tempo(energy):null,key:keyEstimate(frames),sections:sections(frames)}};
}
module.exports={analyse};
