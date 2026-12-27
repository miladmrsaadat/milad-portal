'use strict';
// A studio record always belongs to an existing registry project. Commands share
// the registry's write lock, revision, receipt log, backup and emergency stop.
const crypto = require('node:crypto');
const rates=require('./provider-registry').text;
const routes = {
  gpt: ['MILAD_OPENAI_RESPONSES_API_KEY','MILAD_GPT_MODEL'],
  gemini: ['MILAD_GEMINI_API_KEY','MILAD_GEMINI_MODEL']
};
function config(provider) {
  const [keyName,modelName]=routes[provider];
  const model=process.env[modelName]||'';
  const policy=rates.textPolicy(provider,model);
  const budgetVerified=!!policy && process.env.MILAD_V7_MODE==='private';
  const enabled=budgetVerified && process.env.NODE_ENV==='production' && process.env.MILAD_V7_MODE!=='public-demo'
    && process.env.MILAD_STUDIO_DISPATCH==='authorized' && !!process.env[keyName]
    && /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,99}$/.test(model);
  return {model,enabled,policy:enabled?policy:null};
}
async function send(job, transport=fetch) {
  const {provider,model,text}=job;
  if(!job.reservation)throw Error('missing_reservation');
  const gpt=provider==='gpt';
  const key=process.env[routes[provider][0]];
  const response=await transport(gpt?'https://api.openai.com/v1/responses':
    'https://generativelanguage.googleapis.com/v1beta/models/'+encodeURIComponent(model)+':generateContent',{
    method:'POST',redirect:'error',signal:AbortSignal.timeout(60000),
    headers:{'content-type':'application/json',...(gpt?{authorization:'Bearer '+key}:{'x-goog-api-key':key})},
    body:JSON.stringify(gpt?{model,input:text,store:false,max_output_tokens:job.reservation.outputTokens}:{generationConfig:{maxOutputTokens:job.reservation.outputTokens},contents:[{role:'user',parts:[{text}]}]})
  });
  if(!response.ok)throw Error('provider_error');
  const data=await response.json();
  const report=gpt?data.output?.flatMap(o=>o.content||[]).filter(v=>v.type==='output_text').map(v=>v.text).join('\n'):
    data.candidates?.[0]?.content?.parts?.filter(p=>!p.thought).map(p=>p.text).join('\n');
  const remoteId=gpt?data.id:data.responseId;
  const actualModel=gpt?data.model:data.modelVersion;
  if((gpt?data.status!=='completed':data.candidates?.[0]?.finishReason!=='STOP')||typeof remoteId!=='string'||!remoteId.trim()||remoteId.length>300||!actualModel||
     !report?.trim()||report.length>100000||actualModel!==model)throw Error('unverified_response');
  return {report,remoteId,actualModel,usage:rates.usageReceipt(job,data)};
}
const kinds=['music','film','analysis','prompt','sara','toop','command','project','news'];
const panels=['brief','lyrics','style','reference','master','suno','storyboard','scenes','edit','subtitles','fa_dubbing','idea-lab','idea-studio','evidence','engineering','visual','codex','qa','conversation','prompt','handoff','report'];
const agents=['sara','gpt','gemini','claude','suno','gravity','muse','manus','kimi','pinterest','codex','work'];
function createStudio({runtime,loadDb,persistDb,withWriteLock,readJsonBody,requireIdempotency,expectedRevision,
  stringField,safeId,json,error,now,id,sha,audit,receipt,validateTaskInput,validateProjectInput}) {
  const fail=(code,status=422)=>{throw error(code,code,status)};
  const library=require('./library');
  const clients=require("./client-contracts");
  const delivery=require("./delivery");
  const film=require('./film'),fs=require('node:fs'),path=require('node:path');
  const filmRoot=path.join(runtime,'film-assets'),running=new Map();
  // A rollback must not reopen an authorized paid operation. Preserve only a
  // one-way reference outside the rolling database backup and never retry it.
  function claim(entries,record){
    if(fs.existsSync(path.join(runtime,'reconcile-before-dispatch')))fail('reconcile_required',409);
    const folder=path.join(runtime,'text-claims');
    fs.mkdirSync(folder,{recursive:true,mode:0o700});
    const wanted=new Set(entries.filter(x=>x.reservation&&x!==record).map(x=>x.hash));
    const prior=fs.readdirSync(folder);
    if(wanted.size!==prior.length||prior.some(key=>!wanted.has(key))||wanted.has(record.hash))fail('reconcile_required',409);
    const fd=fs.openSync(path.join(folder,record.hash),'wx',0o600);
    try{fs.writeFileSync(fd,record.id);fs.fsyncSync(fd)}finally{fs.closeSync(fd)}
  }
  async function produce(job){
    const controller=new AbortController();running.set(job.projectId,controller);
    let output=null;
    try{
      if(!loadDb().db.emergencyStop)output=await film.render(job.timeline,filmRoot,job.preview,controller.signal);
    }catch{ /* Persist an unsuccessful attempt without logging asset paths. */ }
    finally{running.delete(job.projectId)}
    await withWriteLock(()=>{
      const {db}=loadDb(),entry=db.studioEntries.find(x=>x.id===job.id);
      if(!entry||entry.status!=='rendering')return;
      entry.status=controller.signal.aborted||db.emergencyStop?'cancelled':output?'rendered':'failed';
      if(entry.status==='rendered')entry.output=output;
      entry.finishedAt=now();db.revision++;
      receipt(db,{id:entry.id,type:'film.result'},{hash:entry.hash,output:entry.output},entry.status);
      persistDb(db);
    });
  }
  function snapshot(db){
    const commandDevices=[...(db.devices||[]),...(db.sara?.devices||[])].filter(d=>d.client==='command'&&!d.revoked&&d.expires>Date.now()).length;
    return {commandDevices,stages:delivery.stages,revision:db.revision,projects:db.projects,entries:db.studioEntries||[],tasks:db.tasks,
      audio:db.audioAssets,stopped:db.emergencyStop,panels,agents,
      providers:Object.fromEntries(Object.keys(routes).map(k=>[k,config(k)]))};
  }
  async function finish(job){
    let result=null;
    try{
      const current=config(job.provider);
      if(!loadDb().db.emergencyStop&&current.enabled&&current.policy.policyHash===job.policyHash)result=await send(job);
    }catch{/* No blind retry on uncertain delivery. */}
    return withWriteLock(()=>{
      const {db}=loadDb();
      const entry=db.studioEntries.find(x=>x.id===job.id);
      if(!entry||entry.status!=='dispatching')fail('state_changed',409);
      if(db.emergencyStop||db.studioEntries.some(x=>x.provider===entry.provider&&x.remoteId&&x.remoteId===result?.remoteId))result=null;
      entry.status=result?'returned':'needs_review';
      entry.reservation.state=result?.usage?'usage_observed':'needs_review';
      entry.returnedAt=now();
      if(result){
        Object.assign(entry,result,{resultHash:sha(result.report)});
        library.advance(db,entry,now,id);
      }
      db.revision++;
      receipt(db,{id:entry.id,type:'studio.return'},{input:entry.hash,result:entry.resultHash||null},entry.status);
      audit('studio.return',{id:entry.id,status:entry.status});
      persistDb(db);
    });
  }
  const envelopes=new Map();
  let measuring=Promise.resolve();
  return async function handle(req,res,user) {
    const device=user.role==='device';
    if(device&&(req.method!=='POST'||req.url!=='/api/v1/studio'))fail('forbidden',403);
    if(!device&&!['owner','synthetic-tester'].includes(user.role))fail('forbidden',403);
    if(req.url.startsWith('/api/v1/studio/library/'))return library.serve(req,res,loadDb().db,filmRoot,fail);
    if(req.url.startsWith('/api/v1/studio/wave/')){
      const db=loadDb().db;
      const asset=db.audioAssets.find(x=>x.id===req.url.split('/').pop());
      if(!asset||req.method!=='GET')fail('missing_audio',404);
      const hash=asset.sourceSha256;
      if(!envelopes.has(hash)){
        const job=measuring.then(async()=>{
          const {seconds,peaks}=await require('./dsp').measure(asset,runtime);
          return {seconds,peaks,hash};
        });
        measuring=job.catch(()=>envelopes.delete(hash));
        if(envelopes.size>=48)envelopes.delete(envelopes.keys().next().value);
        envelopes.set(hash,job);
      }
      try{return json(res,200,await envelopes.get(hash))}catch{fail('audio_unavailable')}
    }
    if(req.url.startsWith('/api/v1/studio/file/')){
      const hash=req.url.split('/').pop();
      if(req.method!=='GET'||!/^[a-f0-9]{64}$/.test(hash))fail('invalid_target');
      const value=loadDb().db.captureFiles?.[hash];if(!value)fail('missing_file',404);
      const bytes=Buffer.from(value,'base64');
      if(crypto.createHash('sha256').update(bytes).digest('hex')!==hash)fail('corrupt',409);
      res.writeHead(200,{'content-type':'application/octet-stream','cache-control':'private, no-store','content-disposition':'attachment'});return res.end(bytes);
    }
    if(req.url.startsWith('/api/v1/studio/package/')){
      const e=loadDb().db.studioEntries?.find(v=>v.type==='engineering'&&v.packageHash&&v.id===req.url.split('/').pop());
      if(!e||req.method!=='GET')fail('package_missing',404);
      const bytes=delivery.exportReview(e.data);
      if(crypto.createHash('sha256').update(bytes).digest('hex')!==e.packageHash)fail('package_changed',409);
      res.writeHead(200,{'content-type':'application/zip','cache-control':'private, no-store'});return res.end(bytes);
    }
    if(req.url.startsWith('/api/v1/studio/film/')){
      const m=/^\/api\/v1\/studio\/film\/([a-z0-9_-]+)\/(movie\.mp4|cover\.png)$/.exec(req.url);
      const entry=m&&loadDb().db.studioEntries?.find(v=>v.type==='render'&&v.id===m[1]&&v.status==='rendered');
      if(req.method!=='GET'||!entry)fail('not_found',404);
      const hash=entry.output.files[m[2]],file=path.join(filmRoot,hash+'.blob');
      if(!fs.existsSync(file))fail('missing_render',404);
      const bytes=fs.readFileSync(file);
      if(crypto.createHash('sha256').update(bytes).digest('hex')!==hash)fail('asset_mismatch',409);
      res.writeHead(200,{'content-type':m[2]==='movie.mp4'?'video/mp4':'image/png','cache-control':'private, no-store'});return res.end(bytes);
    }
    if(req.method==='GET')return json(res,200,snapshot(loadDb().db));
    if(req.method!=='POST')fail('method',405);
    const key=requireIdempotency(req);
    const media=require('./film-source');
    let input,inspection;
    if(req.headers['content-type']==='application/octet-stream'){
      if(device)fail('scope_denied',403);
      const projectId=safeId(req.headers['x-project-id'],'projectId');
      const {db}=loadDb();
      if(db.emergencyStop)fail('emergency_stop',423);
      if(req.headers['x-library-mime']){
        if(!db.projects.some(x=>x.id===projectId&&x.kind==='prompt'))fail('wrong_kind');
        try{inspection=await library.inspect(req,filmRoot)}catch{fail('invalid_library_media')}
        input={action:'catalogMedia',projectId,expectedRevision:Number(req.headers['x-expected-revision']),hash:inspection.asset.hash,name:inspection.asset.name,mime:inspection.asset.mime};
      }else{
      if(!db.projects.some(x=>x.id===projectId&&x.kind==='film'))fail('wrong_kind');
      try{
        input={action:'filmSource',projectId,expectedRevision:Number(req.headers['x-expected-revision']),...media.metadata(req.headers)};
        inspection=await media.inspect(req,input,filmRoot);
      }catch{fail('invalid_film_source')}
      }
    }else input=await readJsonBody(req);
    if(!input||typeof input!=='object'||Array.isArray(input))fail('invalid_body');
    const fingerprint=sha({actor:user.id,input});
    let measurement,validated;
    if(!device&&['measure','chooseAudio'].includes(input.action)){
      if(input.projectId==null)fail('missing_project');
      const {db}=loadDb();
      if(db.emergencyStop)fail('emergency_stop',423);
      const asset=db.audioAssets.find(x=>x.projectId===input.projectId&&x.id===input.assetId&&x.sourceSha256===input.hash);
      if(!asset)fail('unknown_asset');
      const dsp=require('./dsp');
      try{
        if(input.action==='measure'){
          const file=await dsp.verify(asset,runtime);
          measurement=db.studioEntries?.findLast(v=>v.type==='measure'&&v.assetId===asset.id&&v.hash===input.hash&&v.measurement?.acoustics)?.measurement;
          if(!measurement){
            const {peaks,...summary}=await dsp.measure(asset,runtime);
            const acoustics=await require('./acoustics').analyse(file,asset.durationSec);
            measurement={...summary,acoustics};
          }
        }else await dsp.verify(asset,runtime);
        validated=asset;
      }catch{fail('audio_unavailable',422)}
    }
    const result=await withWriteLock(()=>{
      const {db}=loadDb();
      if(device){
        const access=db.devices?.find(d=>d.digest===user.digest&&!d.revoked&&d.expires>Date.now());
        if(!access||input.project||access.projectId!==input.projectId||input.action!=='captureBatch'||input.batch?.client!==access.client)fail('scope_denied',403);
      }
      db.studioEntries??=[];db.studioRequests??={};
      const entries=db.studioEntries;
      const previous=db.studioRequests['op:'+key];
      if(previous){
        if(previous.fingerprint!==fingerprint)fail('idempotency_conflict',409);
        return {ids:previous.ids,jobs:[],replay:true};
      }
      expectedRevision(input,db);
      if(db.emergencyStop)fail('emergency_stop',423);
      const projectId=safeId(input.projectId,'projectId');
      let project=db.projects.find(p=>p.id===projectId);
      if(!project&&input.project&&projectId){
        const {title,kind,specialtyId}=input.project;
        if(!kinds.includes(kind))fail('invalid_project_kind');
        project={...validateProjectInput({title,kind,specialtyId,id:projectId},db),createdAt:now(),updatedAt:now(),source:'studio'};
        db.projects.push(project);
      }
      if(!project)fail('project_not_found',404);
      const ids=[],jobs=[];
      function add(type,fields){
        const entry={id:id('item'),projectId,type,at:now(),author:user.id,...fields};
        entries.push(entry);ids.push(entry.id);return entry;
      }
      const text=()=>stringField(input,'text',32000,true);
      const taskTitle=()=>stringField(input,'text',300,true);
      const target=()=>entries.find(e=>e.id===input.entryId&&e.projectId===projectId);
      const latest=e=>entries.findLast(v=>v.projectId===projectId&&v.type==='version'&&v.provider===e.provider&&v.panel===e.panel&&v.catalogId===e.catalogId&&v.stage===e.stage);
      switch(input.action){
        case 'pair':case 'revoke':clients.registerDevice({db,project,input,add,fail});break;
        case 'catalogMedia':{
          if(!inspection||project.kind!=='prompt')fail('invalid_library_media');
          const asset=inspection.asset;
          const prev=entries.find(x=>x.type==='catalogMedia'&&x.projectId===projectId&&x.hash===asset.hash);
          media.persist(filmRoot,inspection);
          if(prev)ids.push(prev.id);else add('catalogMedia',asset);
          break;
        }
        case 'catalogRefer':case 'catalogAssign':case 'catalogConsult':case 'catalogDiscuss':case 'catalogSupervise':
          library.flow({input,project,entries,db,add,fail,config,sha,now,id,validateTaskInput,stringField});break;
        case 'catalogConfirm':{
          const v=target();
          const response=entries.find(e=>e.type==='import'&&e.entryId===v?.id&&e.projectId===projectId);
          if(!v?.catalogId||v.status!=='imported'||v!==latest(v)||input.confirmed!==true||!response||input.hash!==response.hash||input.responseId!==response.id)fail('unverified_response',409);
          if(entries.findLast(e=>e.type==='catalogReview'&&e.entryId===v.catalogId)?.status!=='reviewed')fail('review_required',409);
          Object.assign(v,{report:response.text,resultHash:response.hash,status:'confirmed_manual'});
          add('manualConfirmation',{catalogId:v.catalogId,entryId:v.id,responseId:response.id,hash:response.hash});
          library.advance(db,v,now,id);break;
        }
        case 'catalogReview':case 'prompt':clients.prompt({input,project,entries,add,fail,stringField});break;
        case 'previewBatch':case 'captureBatch':{
          const preview=input.action==='previewBatch';
          const summary=clients.capture({db,project,input,add,validateTaskInput,fail,now,agents},preview);
          if(preview)return {preview:summary};
          break;
        }
        case 'newsImport':{
          if(input.rights!==true||project.kind!=='news')fail('rights_required');
          const hosts=(process.env.MILAD_NEWS_HOSTS||'').split(',').filter(Boolean);
          try{if(!require('./news-hub').ingest(db,input.rows,hosts,now()))fail('empty_feed')}catch{fail('invalid_feed')}
          add('newsImport',{hash:sha(input.rows),count:input.rows.length});break;
        }
        case 'engineering':delivery.engineering({input,entries,project,add,fail});break;
        case 'registerManifest':delivery.register({input,entries,project,add,fail});break;
        case 'filmSource':{
          if(!inspection||project.kind!=='film')fail('invalid_film_source');
          const asset=inspection.asset;
          const previous=entries.find(x=>x.projectId===projectId&&x.type==='filmSource'&&x.hash===asset.hash&&
            x.start===asset.start&&x.end===asset.end&&x.role===asset.role);
          if(previous)fail('duplicate_source',409);
          media.persist(filmRoot,inspection);
          add('filmSource',asset);break;
        }
        case 'timeline':case 'render':case 'cancelFilm':{
          if(project.kind!=='film')fail('wrong_kind');
          const log=entries.filter(x=>x.projectId===projectId),prev=log.findLast(x=>x.type==='timeline');
          if(input.action==='cancelFilm'){
            const active=log.findLast(x=>x.type==='render'&&x.status==='rendering');
            if(!active)fail('not_running',409);
            active.status='cancelled';running.get(projectId)?.abort();add('cancelled',{entryId:active.id});break;
          }
          if((prev?.hash??null)!==input.hash)fail('stale_timeline',409);
          if(input.action==='timeline'){
            let timeline;
            try{timeline=film.timeline(input.scenes,prev?.timeline,log,input.cues)}catch(e){fail(e.message)}
            if(input.voices!=null){
              try{
                const voices=film.voiceTracks(input.voices,db,projectId,timeline.duration);
                if(voices.length)timeline.voices=voices;
              }catch(e){fail(e.message)}
            }
            if(input.soundtrack){
              try{timeline.soundtrack=film.soundtrack(input.soundtrack,db,timeline.duration)}catch{fail('invalid_soundtrack')}
              const track=timeline.soundtrack;
              add('musicHandoff',{...track,musicProjectId:track.projectId,projectId,text:'Music → Film',timelineHash:sha(timeline)});
              add('filmHandoff',{...track,filmProjectId:projectId,text:'Music → Film',timelineHash:sha(timeline)});
            }
            add('timeline',{timeline,hash:sha(timeline),srt:film.subtitles(timeline),vtt:film.subtitles(timeline,true),version:(prev?.version||0)+1});break;
          }
          if(!prev||input.confirmed!==true||typeof input.preview!=='boolean')fail('approval_required');
          if(log.some(e=>e.type==='render'&&(e.status==='rendering'||(e.status==='rendered'&&e.hash===prev.hash&&e.preview===input.preview))))fail('already_rendered',409);
          if(prev.timeline.soundtrack)try{film.soundtrack(prev.timeline.soundtrack,db,prev.timeline.duration)}catch{fail('stale_soundtrack',409)}
          if(prev.timeline.voices)try{film.voiceTracks(prev.timeline.voices,db,projectId,prev.timeline.duration)}catch{fail('stale_voice_tracks',409)}
          const job=add('render',{entryId:prev.id,hash:prev.hash,preview:input.preview,status:'rendering'});
          jobs.push({...job,timeline:prev.timeline});break;
        }
        case 'songStart':case 'songEdit':case 'songLyrics':case 'songDirection':case 'songApprove':case 'songExport':case 'songLink':
          require('./songcraft').songcraft({input,project,entries,add,fail,db});break;
        case 'create':
          if(entries.some(e=>e.projectId===projectId&&e.type==='created'))fail('already_created',409);
          add('created',{text:project.title});break;
        case 'note': {
          const asset=input.assetId?db.audioAssets.find(x=>x.id===input.assetId&&x.projectId===projectId):null;
          if(input.assetId&&!asset)fail('unknown_asset');
          if(input.second!=null&&(!asset||!Number.isFinite(input.second)||input.second<0||input.second>asset.durationSec+1))fail('invalid_time');
          add('note',{text:text(),assetId:asset?.id||null,second:input.second??null});break;
        }
        case 'progress':
          if(!Number.isInteger(input.value)||input.value<0||input.value>100)fail('invalid_percent');
          project.manualProgress=input.value;
          add('progress',{value:input.value});break;
        case 'takeMap':{
          const asset=db.audioAssets.find(x=>x.projectId===projectId&&x.id===input.assetId&&x.sourceSha256===input.hash);
          if(!asset||project.kind!=='music')fail('wrong_asset');
          const old=entries.findLast(v=>v.type==='takeMap'&&v.assetId===asset.id);
          if((old?.id??null)!==input.parent)fail('stale_map',409);
          if(!Array.isArray(input.sections)||input.sections.length>64)fail('invalid_sections');
          let prior=-1;
          const sections=input.sections.map(part=>{
            if(!Number.isFinite(part?.second)||part.second<0||part.second>=asset.durationSec||part.second<=prior)fail('invalid_section_time');
            prior=part.second;
            return {second:part.second,label:stringField(part,'label',48,true)};
          });
          const artwork=input.artwork??old?.artwork??null;
          if(artwork!==null){
            if(typeof artwork!=='string'||artwork.length>600000||!/^data:image\/webp;base64,[a-zA-Z0-9+/]+=*$/.test(artwork))fail('invalid_cover');
            const b=Buffer.from(artwork.split(',')[1],'base64');
            if(b.toString('ascii',0,4)!=='RIFF'||b.toString('ascii',8,12)!=='WEBP')fail('invalid_cover');
          }
          add('takeMap',{assetId:asset.id,hash:asset.sourceSha256,sections,artwork,parent:old?.id??null,
            version:(old?.version||0)+1,text:stringField(input,'text',120,true),status:'manual_unverified'});
          break;
        }
        case 'cover':{
          const data=stringField(input,'data',750000,true);
          if(!/^data:image\/webp;base64,[a-zA-Z0-9+/]+=*$/.test(data))fail('invalid_cover');
          const bytes=Buffer.from(data.split(',')[1],'base64');
          if(bytes.toString('ascii',0,4)!=='RIFF'||bytes.toString('ascii',8,12)!=='WEBP')fail('invalid_cover');
          project.folderCover=data;
          add('cover',{hash:crypto.createHash('sha256').update(bytes).digest('hex')});break;
        }
        case 'measure':
        case 'chooseAudio':{
          if(!validated||validated.projectId!==projectId||project.kind!=='music')fail('wrong_asset');
          const assetId=validated.id,hash=validated.sourceSha256;
          if(input.action==='measure'){
            const existing=entries.find(x=>x.type==='measure'&&x.assetId===assetId&&x.hash===hash&&x.measurement?.acoustics);
            if(existing)ids.push(existing.id);else add('measure',{assetId,hash,measurement});
          }else{
            if(input.confirmed!==true)fail('approval_required');
            project.selectedLocalAudioId=assetId;project.selectedLocalAt=now();
            add('chooseAudio',{assetId,hash,status:'local_selection'});
          }
          break;
        }
        case 'reviewTasks':
        case 'review':{
          const asset=db.audioAssets.find(x=>x.id===input.assetId&&x.projectId===projectId&&x.sourceSha256===input.hash);
          if(!asset||!['gemini','gpt'].includes(input.provider))fail('invalid_review_target');
          const criteria=['وضوح و تعادل وکال','تفکیک سازها و باس','دامنهٔ دینامیک و ضربه‌ها','پهنای استریو و سازگاری مونو','بلندی، اعوجاج و انسجام نهایی'];
          const binding={provider:input.provider,assetId:asset.id,hash:asset.sourceSha256,audioVersionId:asset.audioVersionId};
          if(input.action==='review'){
            if(!Array.isArray(input.data)||input.data.length!==5)fail('invalid_scores');
            const data=input.data.map(({score,evidence},i)=>{
              if(!Number.isFinite(score)||score<0||score>10)fail('invalid_scores');
              return {criterion:criteria[i],score,evidence:stringField({evidence},'evidence',500,true)};
            });
            add('review',{...binding,data,text:text(),status:'manual_unverified'});break;
          }
          if(entries.some(v=>v.type==='reviewTasks'&&v.assetId===asset.id&&v.provider===binding.provider))fail('already_queued',409);
          const tasks=criteria.map(label=>{
            const t=validateTaskInput({title:'ارزیابی مستر · '+label+' · '+asset.filename.slice(0,120),projectId,responsibleAgent:input.provider,status:'assigned',category:'mastering'},db);
            Object.assign(t,binding,{watchers:['sara'],createdAt:now(),updatedAt:now(),revision:db.revision+1});
            db.tasks.push(t);return t.id;
          });
          add('reviewTasks',{...binding,tasks,status:'listening_pending'});break;
        }
        case 'task':{
          const agent=input.agent;
          if(!agents.includes(agent))fail('invalid_agent');
          const task=validateTaskInput({title:taskTitle(),projectId,responsibleAgent:agent,status:'assigned',
            priority:input.priority||'normal',dueDate:input.dueDate||null},db);
          Object.assign(task,{watchers:['sara'],createdAt:now(),updatedAt:now(),referredAt:now(),revision:db.revision+1});
          db.tasks.push(task);add('assigned',{taskId:task.id,agent,text:task.title});break;
        }
        case 'draft':{
          if(!panels.includes(input.panel))fail('invalid_panel');
          if(project.kind==='analysis'&&input.authorized!==true)fail('authorization_required',403);
          if(!Array.isArray(input.providers)||input.providers.length<1||input.providers.length>2||
            new Set(input.providers).size!==input.providers.length)fail('invalid_routes');
          for(const provider of input.providers){
            if(!['gpt','gemini','local'].includes(provider))fail('invalid_provider');
            const panel=input.panel;
            const prev=latest({panel,provider});
            const route=provider==='local'?null:config(provider);
            const model=route?route.model:'manual';
            const draft={panel,provider,model,policyHash:route?.policy?.policyHash||null,text:text(),version:(prev?.version||0)+1,authorized:input.authorized===true};
            add('version',{...draft,status:'draft',hash:sha({projectId,...draft})});
          }
          break;
        }
        case 'approve':{
          const record=target();
          if(!record||record.type!=='version'||record!==latest(record)||record.hash!==input.hash||record.status!=='draft')fail('stale_approval',409);
          if(record.catalogId&&entries.findLast(e=>e.type==='catalogReview'&&e.entryId===record.catalogId)?.status!=='reviewed')fail('review_required',409);
          const dispatch=input.dispatch===true;
          if(dispatch){
            if(record.provider==='local'||!config(record.provider).enabled||config(record.provider).model!==record.model||
               user.role!=='owner'||input.consent!==true)fail('dispatch_blocked',403);
            if(!rates.reserve(entries,record,config(record.provider).policy,input))fail('budget_blocked',403);
            claim(entries,record);
            jobs.push(structuredClone(record));
          }
          record.status=dispatch?'dispatching':'approved';
          add('approval',{entryId:record.id,hash:record.hash,provider:record.provider,dispatch});break;
        }
        case 'import':{
          const record=target();
          if(!record||record.type!=='version'||record!==latest(record)||record.status!=='approved'||record.hash!==input.hash)fail('unapproved_target',409);
          const packet=input.packet;
          if(packet?.schema!=='milad-return/1'||packet.projectId!==projectId||packet.provider!==record.provider||
             packet.entryId!==record.id||packet.inputHash!==record.hash||typeof packet.text!=='string'||
             !packet.text.trim()||packet.text.length>100000||sha(packet.text)!==packet.sha256)fail('invalid_return');
          add('import',{entryId:record.id,provider:record.provider,panel:record.panel,hash:packet.sha256,text:packet.text,status:'manual_unverified'});
          record.status='imported';break;
        }
        default:fail('invalid_action');
      }
      project.updatedAt=now();db.revision++;
      db.studioRequests['op:'+key]={fingerprint,ids};
      const r=receipt(db,{id:id('op'),type:'studio.'+input.action},{fingerprint,projectId,ids},jobs.length?'dispatching':'completed');
      if(input.action==='chooseAudio')entries.find(e=>e.id===ids[0]).receiptId=r.id;
      audit('studio.'+input.action,{projectId,actor:user.id,entryIds:ids,receiptId:r.id});
      persistDb(db);
      return {ids,jobs};
    });
    if(result.preview)return json(res,200,{preview:result.preview});
    if(device)return json(res,result.replay?200:201,{ids:result.ids,replayed:!!result.replay,fingerprint,revision:loadDb().db.revision});
    for(const job of result.jobs){
      if(job.type==='render')await produce(job);else await finish(job);
    }
    return json(res,result.replay?200:201,{...snapshot(loadDb().db),ids:result.ids,replayed:!!result.replay});
  };
}
module.exports={createStudio,send};
