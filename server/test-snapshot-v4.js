'use strict';
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),crypto=require('node:crypto'),assert=require('node:assert/strict');
const {snapshot}=require('./snapshot');
const root=fs.mkdtempSync(path.join(os.tmpdir(),'snapshot-offline-'));
const sha=b=>crypto.createHash('sha256').update(b).digest('hex');
const key=crypto.randomBytes(32);
try{
  const src=path.join(root,'src'),dest=path.join(root,'backup'),out=path.join(root,'restored');
  process.env.MILAD_RUNTIME_DIR=src;
  const {emptyDb,persistDb}=require('./index');
  const db=emptyDb();
  db.revision=7;
  persistDb(db);
  const pdf=Buffer.from('%PDF-1.4 synthetic confidential fixture');
  const data={revision:3,sources:[{id:sha(pdf)}]};
  const files={
    ['accounting-private/'+sha(pdf)+'.pdf']:pdf,
    'accounting-private/ledger.json':JSON.stringify({data,hash:sha(JSON.stringify(data))}),
    'kami.json':'{"jobs":[],"agents":[]}',
    'team-chat-v1.json':'{"messages":[]}',
    'council-v1.json':'{"tasks":[],"posts":[]}',
    'news-inbox/2027-01-01.json':'[]'
  };
  for (const [name,bytes] of Object.entries(files)){
    fs.mkdirSync(path.dirname(path.join(src,name)),{recursive:true});
    fs.writeFileSync(path.join(src,name),bytes);
  }
  fs.writeFileSync(path.join(src,'MiladPass.json'),'synthetic excluded private');
  const release=require('./runtime-guard').advertise(src,'host');
  assert.throws(()=>snapshot('backup',src,dest,key),/stop_runtime/);
  release();
  const result=snapshot('backup',src,dest,key);
  assert.equal(result.version,4);
  assert.equal(result.files,7);
  assert.deepEqual(snapshot('verify',dest,null,key),result);
  for(const name of fs.readdirSync(dest)){
    const bytes=fs.readFileSync(path.join(dest,name));
    assert(!bytes.includes('synthetic')&&!bytes.includes('kami.json'));
  }
  assert.throws(()=>snapshot('restore',dest,out,crypto.randomBytes(32)));
  snapshot('restore',dest,out,key);
  assert(!fs.existsSync(path.join(out,'MiladPass.json')));
  for(const [name,bytes] of Object.entries(files)){
    assert.equal(sha(fs.readFileSync(path.join(out,name))),sha(bytes));
    if(process.platform!=='win32')assert.equal(fs.statSync(path.join(out,name)).mode&0o777,0o600);
    console.log(name,sha(bytes),'restored=true');
  }
  assert(fs.existsSync(path.join(out,'reconcile-before-dispatch')));
  assert.throws(()=>snapshot('restore',dest,out,key),/new_destination/);
  const manifest=path.join(dest,'manifest.enc'),original=fs.readFileSync(manifest);
  fs.appendFileSync(manifest,'x');
  assert.throws(()=>snapshot('verify',dest,null,key));
  fs.writeFileSync(manifest,original);
  fs.unlinkSync(path.join(dest,'2.enc'));
  assert.throws(()=>snapshot('restore',dest,out+'2',key),/2.enc/);
  assert(!fs.existsSync(out+'2'));
  fs.unlinkSync(path.join(src,'accounting-private',sha(pdf)+'.pdf'));
  assert.throws(()=>snapshot('backup',src,dest+'2',key),/missing_statement/);
  fs.unlinkSync(path.join(src,'kami.json'));fs.symlinkSync(path.join(src,'team-chat-v1.json'),path.join(src,'kami.json'));
  assert.throws(()=>snapshot('backup',src,dest+'2',key),/unsafe_path/);
  // Build minimal historical archives independently using their original format.
  for(const v of [1,2,3]){
    const dir=path.join(root,'legacy'+v), id=crypto.randomBytes(16).toString('hex');
    fs.mkdirSync(dir);
    fs.writeFileSync(path.join(dir,'id'),(v>1?'v'+v+'-':'')+id);
    const k=crypto.hkdfSync('sha256',key,Buffer.from(id),'milad-snapshot/'+v,32);
    function seal(name,label,bytes){
      const iv=crypto.randomBytes(12), c=crypto.createCipheriv('aes-256-gcm',k,iv);
      c.setAAD(Buffer.from(label));
      fs.writeFileSync(path.join(dir,name),Buffer.concat([iv,c.update(bytes),c.final(),c.getAuthTag()]));
    }
    seal('0.enc','v7-db.json',fs.readFileSync(path.join(src,'v7-db.json')));
    if(v>1)seal('audit.enc','audit.jsonl','');
    if(v>2)seal('toop.enc','toop-inventory','[]');
    assert.equal(snapshot('restore',dir,dir+'-copy',key).revision,7);
  }
  console.log('PASS v1–3 compatibility, offline guard, v4 manifest integrity, missing files, restore isolation',result);
}finally{fs.rmSync(root,{recursive:true,force:true})}
