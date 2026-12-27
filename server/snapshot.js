'use strict';
// Offline owner utility. Operate on a stopped runtime. Never write into a live one.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const hash=b=>crypto.createHash('sha256').update(b).digest('hex');
const check=(condition,reason)=>{if(!condition)throw Error(reason)};
function seal(bytes,key,name){
  const iv=crypto.randomBytes(12);
  const c=crypto.createCipheriv('aes-256-gcm',key,iv);
  c.setAAD(Buffer.from(name));
  return Buffer.concat([iv,c.update(bytes),c.final(),c.getAuthTag()]);
}
function open(bytes,key,name){
  const c=crypto.createDecipheriv('aes-256-gcm',key,bytes.subarray(0,12));
  c.setAAD(Buffer.from(name));c.setAuthTag(bytes.subarray(-16));
  return Buffer.concat([c.update(bytes.subarray(12,-16)),c.final()]);
}
function read(root,name){
  const file=path.join(root,name);
  check(fs.realpathSync(file)===file&&fs.lstatSync(file).isFile(),'unsafe_path');
  return fs.readFileSync(file);
}
function catalog(bytes){
  const {schema,payload:db,checksum}=JSON.parse(bytes);
  check(schema==='milad-v7-server/2'&&db.schema===schema&&checksum===hash(JSON.stringify(db)),'bad_registry');
  const files=new Map([['v7-db.json',hash(bytes)]]);
  const add=(folder,id,suffix)=>{
    check(/^[0-9a-f]{64}$/.test(id)&&suffix,'invalid_asset');
    files.set(folder+'/'+id+'.'+suffix,id);
  };
  for(const a of db.audioAssets)add('audio-assets',a.sourceSha256,'blob');
  for(const c of db.coverAssets)add('cover-assets',c.sourceSha256,({'image/png':'png','image/webp':'webp','image/jpeg':'jpg'})[c.mimeType]);
  for(const output of db.productionOutputs||[]){
    add('film-assets',output.checksum,'blob');
    if(output.thumbnailChecksum)add('film-assets',output.thumbnailChecksum,'blob');
  }
  for(const e of db.studioEntries||[]){
    if(e.type==='filmSource'||e.type==='catalogMedia')add('film-assets',e.hash,'blob');
    if(e.type==='render'&&e.status==='rendered'){
      for(const file of ['movie.mp4','cover.png'])add('film-assets',e.output.files[file],'blob');
    }
    if(e.reservation){
      check(/^[0-9a-f]{64}$/.test(e.hash),'bad_claim');
      files.set('text-claims/'+e.hash,hash(e.id));
    }
  }
  for(const [id,b64] of Object.entries(db.captureFiles||{}))check(hash(Buffer.from(b64,'base64'))===id,'bad_capture');
  return {files,revision:db.revision};
}
function toopInventory(root) {
  const sources = ['items.json', 'categories.json', 'taxonomy.json', 'conversions.json', 'provider-status.json'];
  const files = [];
  for (const name of sources) {
    const relative = 'toop-box/' + name;
    if (!fs.existsSync(path.join(root, relative))) continue;
    const bytes = read(root, relative);
    files.push([relative, hash(bytes)]);
  }
  const blobs = path.join(root, 'toop-box', 'files');
  if (fs.existsSync(blobs)) {
    check(fs.realpathSync(blobs) === blobs, 'unsafe_path');
    for (const name of fs.readdirSync(blobs).sort()) {
      if (/^[a-f0-9]{64}$/.test(name)) files.push(['toop-box/files/' + name, name]);
    }
  }
  if (files.some(([name]) => name === 'toop-box/items.json')) {
    const items = JSON.parse(read(root, 'toop-box/items.json'));
    const found = new Set(files.map(([name]) => name));
    check(Array.isArray(items) && items.every(item => !item.file || found.has('toop-box/files/' + item.sha256)), 'missing_toop_file');
  }
  return files;
}
function validateToopInventory(entries) {
  check(Array.isArray(entries), 'bad_toop_inventory');
  const unique = new Set();
  for (const [name, digest] of entries) {
    check(/^toop-box\/(items\.json|categories\.json|taxonomy\.json|conversions\.json|provider-status\.json|files\/[a-f0-9]{64})$/.test(name) &&
      /^[a-f0-9]{64}$/.test(digest) && !unique.has(name), 'bad_toop_inventory');
    unique.add(name);
  }
  return entries;
}
function write(root,name,bytes){
  const target=path.join(root,name);
  fs.mkdirSync(path.dirname(target),{recursive:true,mode:0o700});
  fs.writeFileSync(target,bytes,{flag:'wx',mode:0o600,flush:true});
}
function snapshot(mode,source,destination,key){
  check(Buffer.isBuffer(key)&&key.length===32,'invalid_key');
  check(['backup','verify','restore'].includes(mode),'invalid_mode');
  const root=fs.realpathSync(source);
  const output=mode!=='verify';
  let tmp,dest;
  if(output){
    dest=path.join(fs.realpathSync(path.dirname(destination)),path.basename(destination));
    check(!fs.existsSync(dest)&&!dest.startsWith(root+path.sep),'new_destination_required');
    tmp=fs.mkdtempSync(path.join(path.dirname(dest),'.v7-'));
  }
  try{
    const backup=mode==='backup';
    const marker=backup?'v3-'+crypto.randomBytes(16).toString('hex'):read(root,'id').toString();
    const version3=marker.startsWith('v3-');
    const hasAudit=version3||marker.startsWith('v2-');
    const id=hasAudit?marker.slice(3):marker;
    check(/^[a-f0-9]{32}$/.test(id),'bad_id');
    const material=crypto.hkdfSync('sha256',key,Buffer.from(id),version3?'milad-snapshot/3':hasAudit?'milad-snapshot/2':'milad-snapshot/1',32);
    const get=(name,i)=>backup?read(root,name):open(read(root,i+'.enc'),material,name);
    const db=get('v7-db.json',0);
    const {files,revision}=catalog(db);
    if(backup){
      const claims=path.join(root,'text-claims');
      if(fs.existsSync(claims))for(const item of fs.readdirSync(claims))check(files.has('text-claims/'+item),'reconcile_claims_first');
      write(tmp,'id',marker);
    }
    if(hasAudit){
      const audit=backup?(fs.existsSync(path.join(root,'audit.jsonl'))?read(root,'audit.jsonl'):Buffer.alloc(0)):
        open(read(root,'audit.enc'),material,'audit.jsonl');
      if(backup)write(tmp,'audit.enc',seal(audit,material,'audit.jsonl'));
      if(mode==='restore')write(tmp,'audit.jsonl',audit);
    }
    if (version3) {
      const inventory = backup
        ? Buffer.from(JSON.stringify(toopInventory(root)))
        : open(read(root, 'toop.enc'), material, 'toop-inventory');
      if (backup) write(tmp, 'toop.enc', seal(inventory, material, 'toop-inventory'));
      for (const [name, expected] of validateToopInventory(JSON.parse(inventory))) files.set(name, expected);
    }
    let i=0;
    for(const [name,expected] of files){
      const bytes=i===0?db:get(name,i);
      check(hash(bytes)===expected,'digest_mismatch');
      if(backup)write(tmp,i+'.enc',seal(bytes,material,name));
      if(mode==='restore')write(tmp,name,bytes);
      i++;
    }
    // A snapshot cannot prove that no charges occurred after it was taken.
    if(mode==='restore'){
      write(tmp,'v7-db.json.bak',db);
      write(tmp,'reconcile-before-dispatch',Buffer.from(id));
    }
    if(backup){
      check(read(root,'v7-db.json').equals(db),'registry_changed');
      const originalToop = [...files].filter(([name]) => name.startsWith('toop-box/'));
      check(JSON.stringify(toopInventory(root)) === JSON.stringify(originalToop), 'toop_changed');
      snapshot('verify',tmp,null,key);
    }
    if(output){check(!fs.existsSync(dest),'destination_exists');fs.renameSync(tmp,dest);tmp=null}
    return {revision,files:i};
  }finally{if(tmp)fs.rmSync(tmp,{recursive:true,force:true})}
}
if(require.main===module){
  try{
    const key=fs.readFileSync(0,'utf8').trim();
    check(/^[a-f0-9]{64}$/i.test(key),'invalid_key');
    const [mode,src,dest]=process.argv.slice(2);
    console.log(snapshot(mode,src,dest,Buffer.from(key,'hex')));
  }catch{console.error('Snapshot failed. Check key, integrity, paths and outstanding holds.');process.exitCode=1}
}
module.exports={snapshot};
