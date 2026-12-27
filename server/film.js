'use strict';
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const exec=require('node:util').promisify(require('node:child_process').execFile);
const digest=b=>crypto.createHash('sha256').update(b).digest('hex');
const media=require('./film-source');
function timeline(data,previous,sources=[],cues=null){
  if(!Array.isArray(data)||data.length<1||data.length>12)throw Error('invalid_scenes');
  let duration=0;
  const ids=new Set();
  const scenes=data.map(s=>{
    if(!s||!/^s_[\w-]{1,48}$/.test(s.id)||ids.has(s.id)||!Number.isFinite(s.seconds)||s.seconds<.5||
        typeof s.title!=='string'||!s.title.trim()||[...s.title].length>52||/[\r\n\x00]/.test(s.title)||
        !/^#[\da-f]{6}$/i.test(s.color)||typeof s.caption!=='string'||s.caption.length>160||/[\r\n\x00]/.test(s.caption))throw Error('invalid_scene');
    ids.add(s.id);
    const start=duration;duration+=s.seconds;
    const clip=media.clip(s,sources);
    return {...(clip?{clip}:{}),id:s.id,seconds:s.seconds,title:s.title,caption:s.caption,color:s.color,locked:s.locked===true,start,end:duration};
  });
  if(duration>90)throw Error('duration_limit');
  for(const old of previous?.scenes||[])if(old.locked&&JSON.stringify(old)!==JSON.stringify(scenes.find(x=>x.id===old.id)))throw Error('locked_scene');
  if(cues==null)return {scenes,duration};
  if(!Array.isArray(cues)||!cues.length||cues.length>100)throw Error('invalid_subtitles');
  let last=0;
  const track=cues.map(({start,end,caption})=>{
    if(!Number.isFinite(start)||!Number.isFinite(end)||start<last||end<=start||end>duration+1e-6||
      typeof caption!=='string'||!caption.trim()||caption.length>160||/[\r\n\x00]/.test(caption))throw Error('invalid_subtitles');
    last=end;
    return {start,end,caption};
  });
  return {scenes,duration,cues:track};
}
function subtitles(t,vtt=false){
  const stamp=sec=>new Date(Math.round(sec*1000)).toISOString().slice(11,23).replace('.',vtt?'.':',');
  return (vtt?'WEBVTT\n\n':'')+(t.cues||t.scenes).filter(s=>s.caption).map((s,i)=>[i+1,stamp(s.start)+' --> '+stamp(s.end),s.caption.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;')].join('\n')).join('\n\n')+'\n';
}
function soundtrack(input,db,duration){
  if(!input)return null;
  const {projectId,assetId,hash,offset,volume}=input;
  const project=db.projects.find(x=>x.id===projectId&&x.kind==='music'&&x.selectedLocalAudioId===assetId);
  const asset=db.audioAssets.find(x=>x.projectId===projectId&&x.id===assetId&&x.sourceSha256===hash);
  if(!project||!asset||input.rights!==true||!/^([a-f0-9]{64})$/.test(hash)||
    !Number.isFinite(offset)||offset<0||!Number.isFinite(asset.durationSec)||offset+duration>asset.durationSec||
    !Number.isFinite(volume)||volume<.01||volume>1)throw Error('invalid_soundtrack');
  return {projectId,assetId,hash,offset,volume,rights:true};
}
function voiceTracks(input, db, projectId, duration) {
  if (!Array.isArray(input) || input.length > 12) throw Error('invalid_voice_tracks');
  return input.map(track => {
    const { assetId, hash, speaker, start, end, offset, volume, rights } = track || {};
    const asset = db.audioAssets.find(row => row.projectId === projectId && row.id === assetId && row.sourceSha256 === hash);
    if (!asset || rights !== true || !/^[a-f0-9]{64}$/.test(hash) ||
        typeof speaker !== 'string' || !speaker.trim() || speaker.length > 60 ||
        ![start,end,offset,volume,asset.durationSec].every(Number.isFinite) ||
        start < 0 || end > duration + 1e-6 || end - start < .02 ||
        offset < 0 || offset + end - start > asset.durationSec + 1e-6 ||
        volume < .01 || volume > 1) throw Error('invalid_voice_track');
    return { assetId, hash, speaker: speaker.trim(), start, end, offset, volume, rights };
  });
}
async function render(t,root,preview,signal){
  fs.mkdirSync(root,{recursive:true,mode:0o700});
  const cwd=fs.mkdtempSync(path.join(root,'render-'));
  const opts={cwd,signal,timeout:120000,maxBuffer:2**20};
  const duration=Math.min(preview?7:90,t.duration);
  const w=preview?540:1080,h=w*16/9;
  const filters=[],layers=[],clips=[];
  let base='[0:v]';
  try{
    fs.copyFileSync(path.resolve(__dirname,'../v6/assets/fonts/Vazirmatn.ttf'),path.join(cwd,'font.ttf'));
    for(const [i,s] of t.scenes.entries()){
      if(s.start>=duration)break;
      const enabled=`enable='gte(t,${s.start})*lt(t,${s.end})'`;
      if(s.clip){
        const index=layers.length/2+1;
        clips.push(...media.inputFor(s.clip,root,cwd,Math.min(s.seconds,duration-s.start)));
        layers.push(`[${index}:${s.clip.stream}]fps=30,scale=${w}:${h}:force_original_aspect_ratio=increase,crop=${w}:${h},setsar=1,setpts=PTS-STARTPTS+${s.start}/TB[c${index}]`);
        layers.push(`${base}[c${index}]overlay=eof_action=pass:${enabled}[bg${index}]`);
        base=`[bg${index}]`;
        filters.push(`drawbox=color=black@0.33:t=fill:${enabled}`);
      }else filters.push(`drawbox=color=0x${s.color.slice(1)}:t=fill:${enabled}`);
      filters.push(`drawbox=x=iw/8:y=ih*0.56:w=iw*0.75:h=4:color=0x50FBD0:t=fill:${enabled}`);
      for(const [k,value,y,limit] of [['title',s.title,.42,22],['caption',t.cues?'':s.caption,.70,34]]){
        if(!value)continue;
        const file=k+i+'.txt',lines=[''];
        for(const word of value.split(' ')){
          if([...word].length>limit)throw Error('line_too_long');
          if([...lines.at(-1)+' '+word].length>limit)lines.push(word);
          else lines[lines.length-1]=(lines.at(-1)+' '+word).trim();
        }
        fs.writeFileSync(path.join(cwd,file),lines.join('\n'));
        filters.push(`drawtext=fontfile=font.ttf:textfile=${file}:expansion=none:text_shaping=1:fontsize=${Math.round(w/(k==='title'?21:35))}:fontcolor=white:shadowx=2:shadowy=2:shadowcolor=black:line_spacing=8:x=(w-text_w)/2:y=h*${y}-text_h/2+12*exp(-5*(t-${s.start})):${enabled}`);
      }
    }
    for(const [i,cue] of (t.cues||[]).entries()){
      if(cue.start>=duration)break;
      const file='cue'+i+'.txt';
      fs.writeFileSync(path.join(cwd,file),Array.from(cue.caption).reduce((str,ch,j)=>str+(j&&j%32===0?'\n':'')+ch,''));
      filters.push(`drawtext=fontfile=font.ttf:textfile=${file}:expansion=none:text_shaping=1:fontsize=${Math.round(w/35)}:fontcolor=white:shadowx=2:shadowy=2:shadowcolor=black:line_spacing=8:x=(w-text_w)/2:y=h*.72-text_h/2:enable='gte(t,${cue.start})*lt(t,${cue.end})'`);
    }
    const input=[],audioFilters=[],audio=['-an'];
    const voices=(t.voices||[]).filter(track=>track.start<duration);
    const tracks=t.soundtrack?[{...t.soundtrack,start:0,end:duration},...voices]:voices;
    for(const [i,track] of tracks.entries()){
      const {hash,offset,volume,start,end}=track;
      if(!/^[a-f0-9]{64}$/.test(hash))throw Error('invalid_soundtrack');
      const bytes=fs.readFileSync(path.join(root,'..','audio-assets',hash+'.blob'));
      if(digest(bytes)!==hash)throw Error('soundtrack_changed');
      const file='track-'+i+'.blob';
      fs.writeFileSync(path.join(cwd,file),bytes,{mode:0o600});
      input.push('-protocol_whitelist','file','-format_whitelist','wav,mp3,flac,ogg,aac,mov,matroska,webm','-ss',String(offset),'-i',file);
      const index=layers.length/2+1+i, seconds=Math.min(duration,end)-start;
      audioFilters.push(`[${index}:a:0]atrim=duration=${seconds},asetpts=PTS-STARTPTS,aresample=48000,aformat=channel_layouts=stereo,volume=${volume},adelay=${Math.round(start*1000)}:all=1[a${i}]`);
    }
    if(tracks.length){
      const mix=tracks.map((_,i)=>`[a${i}]`).join('');
      audioFilters.push(`${mix}amix=inputs=${tracks.length}:duration=longest:normalize=0,alimiter=limit=0.95:level=0:latency=1,apad,atrim=duration=${duration}[mix]`);
      audio.splice(0,1,'-map','[mix]','-c:a','aac','-b:a','192k','-ar','48000','-t',String(duration));
    }
    const graph=[...layers,base+filters.join(',')+'[out]',...audioFilters].join(';');
    await exec('ffmpeg',['-v','error','-nostdin','-f','lavfi','-i',`color=c=black:s=${w}x${h}:r=30:d=${duration}`,...clips,...input,'-filter_complex_threads','2','-filter_complex',graph,'-map','[out]',...audio,'-vcodec','libx264','-threads','2','-preset','veryfast','-pix_fmt','yuv420p','-movflags','+faststart','movie.mp4'],opts);
    const streams=JSON.parse((await exec('ffprobe',['-v','error','-show_streams','-of','json','movie.mp4'],opts)).stdout).streams;
    const probe=streams.find(x=>x.codec_type==='video'),music=streams.find(x=>x.codec_type==='audio');
    if(!!tracks.length!==!!music||(music&&(music.codec_name!=='aac'||!Number.isFinite(+music.duration)||Math.abs(+music.duration-duration)>.05)))throw Error('invalid_soundtrack_render');
    if(probe.width!==w||probe.height!==h||probe.r_frame_rate!=='30/1'||Math.abs(+probe.duration-duration)>.05)throw Error('invalid_render');
    await exec('ffmpeg',['-v','error','-nostdin','-i','movie.mp4','-frames:v','1','-threads','1','cover.png'],opts);
    const files={};
    for(const name of ['movie.mp4','cover.png']){
      const file=path.join(cwd,name),sha=digest(fs.readFileSync(file));
      fs.renameSync(file,path.join(root,sha+'.blob'));files[name]=sha;
    }
    return {files,sourceHashes:t.scenes.filter(s=>s.clip&&s.start<duration).map(s=>s.clip.hash),width:w,height:h,fps:30,duration:+probe.duration,audio:!!music,...(music?{audioCodec:music.codec_name}:{}),...(t.soundtrack?{soundtrackHash:t.soundtrack.hash}:{}),...(voices.length?{voiceHashes:voices.map(track=>track.hash)}:{})};
  }finally{fs.rmSync(cwd,{recursive:true,force:true})}
}
module.exports={timeline,render,subtitles,soundtrack,voiceTracks};
