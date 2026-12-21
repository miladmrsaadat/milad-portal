// Non-exportable local origin key. Protects disk records, not an unlocked browser.
export type RecordData={iv:Uint8Array<ArrayBuffer>,data:ArrayBuffer}
const bytes=new TextEncoder()
function key(db:IDBDatabase){
  return crypto.subtle.generateKey({name:'AES-GCM',length:256},false,['encrypt','decrypt']).then(candidate=>
    new Promise<CryptoKey>((resolve,reject)=>{
      const tx=db.transaction('keys','readwrite'), table=tx.objectStore('keys')
      let chosen:CryptoKey
      const get=table.get(1)
      get.onsuccess=()=>{chosen=get.result??candidate;if(!get.result)table.add(chosen,1)}
      tx.oncomplete=()=>resolve(chosen)
      tx.onabort=()=>reject(Error('Key unavailable'))
    }))
}
export async function lockRecord(db:IDBDatabase,plain:string){
  const iv=crypto.getRandomValues(new Uint8Array(12))
  return {iv,data:await crypto.subtle.encrypt({name:'AES-GCM',iv},await key(db),bytes.encode(plain))}
}
export async function unlockRecords(db:IDBDatabase,records:RecordData[]){
  const k=await key(db)
  return Promise.all(records.map(async record=>new TextDecoder().decode(
    await crypto.subtle.decrypt({name:'AES-GCM',iv:record.iv},k,record.data))))
}
export function discard(id:string){
  return new Promise<void>((resolve,reject)=>{
    const open=indexedDB.open('milad-command-rc',1)
    open.onerror=()=>reject()
    open.onsuccess=()=>{
      const db=open.result,tx=db.transaction('outbox','readwrite')
      tx.objectStore('outbox').delete(id)
      tx.oncomplete=()=>{db.close();resolve()}
      tx.onabort=()=>{db.close();reject()}
    }
  })
}
