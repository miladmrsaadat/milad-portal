'use strict';
const { inflateRawSync, crc32 } = require('node:zlib');
const { Readable } = require('node:stream');
const { createHash } = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const library = require('./library');
const { persist } = require('./film-source');
const digest = bytes => createHash('sha256').update(bytes).digest('hex');
const cap = 80 * 1024 ** 2;

// Deliberately narrow ZIP profile: flat regular files, known lengths, single disk.
function unpack(buf) {
  function check(value) { if (!value) throw Error('bad_zip'); }
  const short = i => buf.readUInt16LE(i), word = i => buf.readUInt32LE(i);
  const end = buf.length - 22;
  check(end > 0 && word(end) === 0x06054b50 && !word(end+4) && !short(end+20));
  const count = short(end+10), start = word(end+16);
  check(count >= 2 && count <= 17 && short(end+8) === count && start + word(end+12) === end);
  let p = start, total = 0, cursor = 0;
  const files = new Map();
  for (let n=0; n<count; n++) {
    check(word(p)===0x02014b50 && !short(p+34));
    const off=word(p+42), flags=short(p+8), method=short(p+10), mode=short(p+40)&0xf000;
    const compressed=word(p+20), size=word(p+24), len=short(p+28);
    check(off===cursor && word(off)===0x04034b50 && !(flags & ~2048) && [0,8].includes(method) &&
      (!mode || mode===0x8000) && buf.subarray(p+8,p+30).equals(buf.subarray(off+6,off+28)));
    const name=buf.subarray(p+46,p+46+len);
    check(name.equals(buf.subarray(off+30,off+30+len)));
    const key=new TextDecoder('utf-8',{fatal:true}).decode(name);
    check(/^[\p{L}\p{N}_ -]{1,140}\.(json|png|jpg|jpeg|webp|wav|mp3|ogg|flac|mp4|webm|m4a|vtt)$/iu.test(key) &&
      !files.has(key) && size>0 && (total+=size)<=cap && size<=compressed*150 && (key!=='manifest.json'||size<=65536));
    const from=off+30+len+short(off+28);
    cursor=from+compressed;
    check(cursor<=start);
    const raw=buf.subarray(from,cursor);
    const bytes=method===8?inflateRawSync(raw,{maxOutputLength:size}):raw;
    check(bytes.length===size && crc32(bytes)===word(p+16));
    files.set(key,bytes);
    p+=46+len+short(p+30)+short(p+32);
  }
  check(cursor===start && p===end && files.has('manifest.json'));
  return files;
}

module.exports = function createBatch({root, loadDb,persistDb,withWriteLock,json,fail,now,id,receipt,sources,types}) {
  return async function batch(req,res,preview) {
    if(req.headers['content-type']!=='application/zip'||req.headers['x-library-rights']!=='confirmed') fail('batch_rights_required',403);
    const chunks=[]; let size=0;
    for await(const chunk of req){ if((size+=chunk.length)>cap) fail('batch_limit',413); chunks.push(chunk); }
    const raw=Buffer.concat(chunks), hash=digest(raw);
    let files, manifest;
    try { files=unpack(raw); manifest=JSON.parse(files.get('manifest.json')); files.delete('manifest.json'); }
    catch {fail('invalid_output_zip');}
    const {schema,projectId,sourcePanel,items}=manifest||{};
    const valid=s=>typeof s==='string' && /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,79}$/.test(s);
    if(schema!==1||!valid(projectId)||projectId!==req.headers['x-project-id']||!Object.hasOwn(sources,sourcePanel)||
       !Array.isArray(items)||items.length!==files.size) fail('invalid_output_manifest');
    // ZIP timestamps and compression can change on retry. The manifest
    // binds every filename, length and content digest, verified again below.
    const manifestHash=digest(JSON.stringify(manifest));
    function context(db) {
      if(db.emergencyStop)fail('emergency_stop',423);
      const project=db.projects.find(p=>p.id===projectId);
      if(!project || (sourcePanel==='barbod'&&!/باربد|barbod/i.test(project.title)))fail('project_not_found',404);
      const previous=db.productionOutputs||[];
      const saved=previous.filter(x=>x.batchHash===hash||x.manifestHash===manifestHash);
      if(saved.length){
        if(saved.length!==items.length || saved.some(x=>x.projectId!==projectId))fail('batch_conflict',409);
        return saved;
      }
      const seen=[...previous];
      for(const row of items){
        if(!row||!valid(row.artifactId)||!valid(row.workId)||!sources[sourcePanel].includes(row.type)||
          !/^[a-zA-Z0-9_-]+$/.test(row.type)||
          !['draft','final'].includes(row.variant)||!['pending','approved','rejected'].includes(row.qa)||
          [row.parentArtifactId,row.originalVersionId,row.promptVersionId,row.jobId].some(v=>v!=null&&!valid(v))||
          !Number.isSafeInteger(row.version)||row.version<1)fail('invalid_output_metadata');
        if(row.promptVersionId&&!db.studioEntries?.some(e=>e.id===row.promptVersionId&&e.projectId===projectId&&e.type==='version'&&['approved','returned','confirmed_manual'].includes(e.status)))fail('invalid_output_prompt');
        const prior=seen.filter(x=>x.workId===row.workId);
        if(seen.some(x=>x.id===row.artifactId)||prior.some(x=>x.projectId!==projectId||x.sourcePanel!==sourcePanel)||
           (row.parentArtifactId?!prior.some(x=>x.id===row.parentArtifactId&&x.type===row.type&&x.version+1===row.version):row.version!==1)||
           prior.some(x=>x.version===row.version&&x.type===row.type&&row.type!=='stem'))fail('batch_conflict',409);
        seen.push({...row,id:row.artifactId,projectId,sourcePanel});
      }
    }
    context(loadDb().db);
    const verified=[];
    for(const row of items) {
      const bytes=files.get(row.filename);
      const mimeBySuffix={wav:'audio/wav',flac:'audio/flac',mp3:'audio/mpeg',ogg:'audio/ogg',m4a:'audio/mp4',
        mp4:'video/mp4',png:'image/png',jpg:'image/jpeg',jpeg:'image/jpeg',webp:'image/webp',vtt:'text/vtt'};
      const ext=String(row.filename).split('.').pop().toLowerCase();
      if(!(ext==='webm'?['audio/webm','video/webm'].includes(row.mime):mimeBySuffix[ext]===row.mime))fail('invalid_output_media');
      if(!bytes||bytes.length!==row.size||digest(bytes)!==row.hash||typeof row.mime!=='string'||!row.mime.startsWith(types[row.type]))fail('invalid_output_media');
      files.delete(row.filename);
      if(row.type==='subtitle'){
        if(row.mime!=='text/vtt'||bytes.length>1048576||!/^WEBVTT\s/.test(bytes.toString())||bytes.includes(0))fail('invalid_output_media');
        verified.push({bytes,asset:{hash:row.hash}});
      }else{
        const stream=Readable.from([bytes]);
        stream.headers={'x-library-mime':row.mime,'x-library-name':encodeURIComponent(row.filename),'x-library-rights':'confirmed','x-library-sha256':row.hash};
        try{ verified.push(await library.inspect(stream,root,{production:true})); }catch{fail('invalid_output_media');}
      }
    }
    if(preview)return json(res,200,{hash,projectId,sourcePanel,items:items.map(x=>({filename:x.filename,hash:x.hash,qa:x.qa,variant:x.variant}))});
    if(req.headers['x-batch-hash']!==hash)fail('batch_preview_required',409);
    const result=await withWriteLock(()=>{
      const {db}=loadDb(), prior=context(db);
      const created=[];
      try{
        fs.mkdirSync(root,{recursive:true,mode:0o700});
        for(const entry of verified){
          const file=path.join(root,entry.asset.hash+'.blob');
          const exists=fs.existsSync(file);
          persist(root,entry);
          if(!exists)created.push(file);
        }
        if(prior)return {receiptId:prior[0].receiptId,items:prior,replayed:true};
        const records=items.map((r,i)=>({
          projectId,sourcePanel,batchHash:hash,manifestHash,id:r.artifactId,workId:r.workId,type:r.type,
          title:r.filename,filename:r.filename,version:r.version,parentArtifactId:r.parentArtifactId,
          originalVersionId:r.originalVersionId,promptVersionId:r.promptVersionId,externalJobId:r.jobId,
          qa:r.qa,variant:r.variant,mimeType:r.mime,checksum:r.hash,sizeBytes:r.size,
          status:'archived',createdAt:now(),duration:verified[i].asset.duration
        }));
        db.revision++;
        const saved=receipt(db,{id:id('batch'),type:'production.batch.archive'},records,'completed');
        for(const item of records)item.receiptId=saved.id;
        (db.productionOutputs||=[]).push(...records);
        persistDb(db);
        return {items:records,receiptId:saved.id,replayed:false};
      }catch(err){
        for(const file of created)fs.rmSync(file,{force:true});
        throw err;
      }
    });
    return json(res,result.replayed?200:201,result);
  };
};
module.exports.unpack=unpack;
