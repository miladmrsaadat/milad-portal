'use strict';
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const exec=require('node:util').promisify(require('node:child_process').execFile);
const digest=b=>crypto.createHash('sha256').update(b).digest('hex');
const formats=['-protocol_whitelist','file','-format_whitelist','mov,matroska,webm','-threads','1'];
function metadata(headers){
  const n=key=>headers[key]?.trim()?Number(headers[key]):NaN;
  const start=n('x-film-in'),end=n('x-film-out'),hash=headers['x-film-sha256'],role=headers['x-film-role'];
  if(headers['x-film-rights']!=='confirmed'||!['reference','production'].includes(role)||
    !Number.isFinite(start)||!Number.isFinite(end)||start<0||end-start<.5||end-start>90||
    !/^[a-f0-9]{64}$/.test(hash))throw Error('invalid_source');
  return {start,end,hash,role,rights:true};
}
async function inspect(req,source,root){
  const max=64*1024*1024;
  const chunks=[];let size=0;
  if(+req.headers['content-length']>max)throw Error('too_large');
  for await(const part of req){
    if((size+=part.length)>max)throw Error('too_large');
    chunks.push(part);
  }
  const bytes=Buffer.concat(chunks);
  if(!size||digest(bytes)!==source.hash)throw Error('invalid_source');
  fs.mkdirSync(root,{recursive:true,mode:0o700});
  const cwd=fs.mkdtempSync(path.join(root,'inspect-'));
  const opts={cwd,timeout:20000,maxBuffer:1024*1024};
  try{
    fs.writeFileSync(path.join(cwd,'source'),bytes,{mode:0o600});
    const probe=JSON.parse((await exec('ffprobe',['-v','error',...formats,'-show_streams','-show_format','-of','json','source'],opts)).stdout);
    const v=probe.streams.find(x=>x.codec_type==='video'&&!x.disposition?.attached_pic);
    if(!v||!['h264','hevc','vp8','vp9','av1'].includes(v.codec_name))throw Error('unsupported_codec');
    const duration=Number(v.duration??probe.format.duration);
    const [num,den]=v.avg_frame_rate.split('/').map(Number),fps=num/den;
    const rotation=Number(v.side_data_list?.find(x=>x.rotation!=null)?.rotation??v.tags?.rotate??0);
    if(!Number.isFinite(duration)||duration>3600||source.end>duration+.001||!Number.isFinite(fps)||fps<=0||fps>120||
      !Number.isFinite(rotation)||v.width*v.height>9000000||!v.width||!v.height)throw Error('invalid_media');
    const count=Math.max(1,Math.min(6,Math.floor((source.end-source.start)*fps)));
    const frames=[];
    for(let i=0;i<count;i++){
      const second=source.start+(source.end-source.start)*i/count;
      const result=await exec('ffmpeg',['-v','error','-nostdin',...formats,'-ss',String(second),'-i','source','-map','0:'+v.index,
        '-vf','scale=224:160:force_original_aspect_ratio=decrease','-frames:v','1','-threads','1','-f','image2pipe','-c:v','mjpeg','pipe:1'],{...opts,encoding:'buffer'});
      if(!result.stdout.length)throw Error('empty_frame');
      frames.push({second,hash:digest(result.stdout),image:result.stdout.toString('base64')});
    }
    const asset={...source,size,duration,width:v.width,height:v.height,rotation,fps,stream:v.index,
      aspect:Math.abs(rotation)%180===90?v.height/v.width:v.width/v.height,
      audio:probe.streams.some(x=>x.codec_type==='audio'),frames};
    return {asset,bytes};
  }finally{fs.rmSync(cwd,{recursive:true,force:true})}
}
function persist(root,item){
  const name=path.join(root,item.asset.hash+'.blob');
  if(fs.existsSync(name)){
    if(digest(fs.readFileSync(name))!==item.asset.hash)throw Error('source_changed');
    return;
  }
  const tmp=path.join(root,crypto.randomUUID()+'.tmp');
  try{
    fs.writeFileSync(tmp,item.bytes,{mode:0o600,flag:'wx',flush:true});
    fs.renameSync(tmp,name);
  }finally{fs.rmSync(tmp,{force:true})}
}
function clip(scene,sources){
  if(!scene.sourceId)return null;
  const asset=sources.find(x=>x.id===scene.sourceId&&x.type==='filmSource'&&x.role==='production'&&x.rights);
  if(!asset||!Number.isFinite(scene.offset)||scene.offset<0||scene.offset+scene.seconds>asset.end-asset.start+.0001)throw Error('invalid_clip');
  return {sourceId:asset.id,hash:asset.hash,offset:scene.offset,start:asset.start+scene.offset,stream:asset.stream};
}
function inputFor(clip,root,cwd,seconds){
  if(!/^[a-f0-9]{64}$/.test(clip.hash)||!Number.isInteger(clip.stream))throw Error('invalid_clip');
  const name=clip.hash+'.blob',copy=path.join(cwd,name);
  if(!fs.existsSync(copy)){
    const bytes=fs.readFileSync(path.join(root,name));
    if(digest(bytes)!==clip.hash)throw Error('source_changed');
    fs.writeFileSync(copy,bytes,{mode:0o600});
  }
  return [...formats,'-ss',String(clip.start),'-t',String(seconds),'-i',name];
}
module.exports={metadata,inspect,persist,clip,inputFor};
