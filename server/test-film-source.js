'use strict';
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {execFileSync}=require('node:child_process');
const assert=require('node:assert/strict');
const film=require('./film'),media=require('./film-source');
const digest=b=>require('node:crypto').createHash('sha256').update(b).digest('hex');
async function test(){
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'portal-source-'));
  const run=args=>execFileSync('ffmpeg',['-v','error',...args],{cwd:root});
  try{
    run(['-f','lavfi','-i','testsrc2=s=320x240:r=24:d=4','-threads','2','v.mp4']);
    run(['-display_rotation','90','-i','v.mp4','-c','copy','rotated.mp4']);
    const bytes=fs.readFileSync(path.join(root,'rotated.mp4'));
    const req=Object.assign([bytes],{headers:{}});
    const headers={'x-film-in':'0.5','x-film-out':'3.5','x-film-role':'production','x-film-rights':'confirmed','x-film-sha256':digest(bytes)};
    const info=media.metadata(headers);
    for(const override of [{'x-film-out':'0.1'},{'x-film-rights':'no'},{'x-film-sha256':'../bad'},{'x-film-in':'NaN'}]){
      assert.throws(()=>media.metadata({...headers,...override}));
    }
    await assert.rejects(media.inspect(req,{...info,end:20},root));
    await assert.rejects(media.inspect(req,{...info,hash:'b'.repeat(64)},root));
    const junk=Buffer.from('unsupported');
    await assert.rejects(media.inspect(Object.assign([junk],{headers:{}}),{...info,hash:digest(junk)},root));
    const item=await media.inspect(req,info,root);
    assert.equal(item.asset.audio,false);
    assert.equal(item.asset.fps,24);
    assert.equal(Math.abs(item.asset.rotation),90);
    assert.equal(item.asset.frames.length,6);
    assert.equal(new Set(item.asset.frames.map(x=>x.hash)).size,6);
    media.persist(root,item);
    const asset={...item.asset,type:'filmSource',id:'fixture'};
    const scene={id:'s_1',sourceId:asset.id,offset:0,title:'آزمون',caption:'',color:'#06091b',seconds:3,locked:true};
    const scenes=[scene,{...scene,id:'s_2',sourceId:'',seconds:1},{...scene,id:'s_3',seconds:3}];
    assert.throws(()=>film.timeline(scenes,null,[{...asset,role:'reference'}]));
    assert.throws(()=>film.timeline([{...scene,offset:.1}],null,[asset]));
    const timeline=film.timeline(scenes,null,[asset]);
    assert.throws(()=>film.timeline([{...scene,sourceId:''}],timeline,[asset]));
    const result=await film.render(timeline,root,true);
    assert.equal(result.duration,7);assert.equal(result.audio,false);
    const frame=t=>run(['-ss',String(t),'-i',result.files['movie.mp4']+'.blob','-frames:v','1','-vf','crop=400:180:0:0,scale=32:12','-pix_fmt','gray','-f','rawvideo','pipe:1']);
    const range=t=>{const b=frame(t);return Math.max(...b)-Math.min(...b)};
    assert(range(1)>40&&range(3.5)<10&&range(5)>40,'missing background or bad scene timing');
    fs.writeFileSync(path.join(root,info.hash+'.blob'),'tampered');
    await assert.rejects(film.render(timeline,root,true),/source_changed/);
    console.log('PASS source range, consent, format, six distinct frames, rotation, rights, locks, timed layers, missing audio and tamper');
  }finally{fs.rmSync(root,{recursive:true,force:true})}
}
test().catch(err=>{console.error(err);process.exitCode=1});
