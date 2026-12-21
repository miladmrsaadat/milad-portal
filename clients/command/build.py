"""Build a disposable copy of the pinned Command tree. Run from portal root."""
import sys,subprocess,shutil
from pathlib import Path
root=Path(sys.argv[1])
assert (root/'package.json').is_file() and not (root/'.git').exists()
for name in ['bridge.ts','core.ts','vault.ts']:
    shutil.copy(Path('clients/command/src')/name,root/'src'/name)
p=root/'src/main.tsx'
s=p.read_text()
a=s.index('              session.current = String(')
b=s.index('              ev.currentTarget.reset();',a)
s=s[:a]+'              session.current = "owner-session";\n'+s[b:]
a=s.index('            <input\n              autoComplete="off"\n              type="password"',a)
b=s.index('            <button',a)
s=s[:a]+s[b:]
s=s.replace('onClick={() => toggle("Sara")}','onClick={() => location.assign("/#/command")}').replace('navigator.serviceWorker.register("./sw.js").catch(() => {});','void 0;')
s=s.replace('const receipt = await retry(item);','const receipt = await retry(item); if (!("serverId" in receipt)) throw Error("invalid receipt");').replace('snapshotSet(await retry());','const next = await retry(); if (!("projects" in next)) throw Error("invalid snapshot"); snapshotSet(next as Snapshot);')
s='import {discard} from "./vault";\n'+s
s=s.replace('  const session = useRef("");','''  const session = useRef("owner-session");
  useEffect(()=>{if(ready)void sync()},[ready]);''')
s=s.replace('problemSet("");\n    try {','problemSet("");\n    let delivered=false;\n    try {').replace('settings({ receipts:', 'delivered=true; settings({ receipts:')
s=s.replace('err instanceof Error && err.message === "409"', '''delivered ? local("Saved on server. Refresh failed.","ثبت قطعی، تازه‌سازی ناموفق") :
        err instanceof Error && err.message === "409"''')
s=s.replace('Check the session code and open portal.','Check the host and owner session. If the receipt is unknown, retry this draft.').replace('کد نشست و باز بودن پورتال را بررسی کنید.','میزبان و نشست مالک را بررسی کنید. اگر رسید نامشخص است همین مورد را دوباره بفرستید.')
s=s.replace('maxLength={8000}','maxLength={2000}').replace('1,000','2,000').replace('هزار نویسه','دو هزار نویسه').replace('.length > 1000','.length > 2000')
s=s.replace('base + "inbox"','base + "tasks"').replace('Portal inbox','Portal tasks').replace('صندوق پورتال','تسک‌های پورتال')
s=s.replace('Delivered to inbox','Registered task').replace('تحویل به صندوق','ثبت قطعی').replace('Send to portal inbox','Send to portal tasks')
s=s.replace('  {x.projectId} {x.dueAt}', '''  {x.projectId} {x.dueAt}
                <button onClick={async()=>{
                  if(!confirm(local("Remove the local copy only? Delivery may already have succeeded.","فقط از این دستگاه حذف شود؟ ممکن است قبلاً ثبت شده باشد.")))return;
                  try{await discard(x.operationId);setQ(old=>old.filter(r=>r.operationId!==x.operationId))}catch{failure()}
                }}>{local("Remove locally","حذف از دستگاه")}</button>''')
s=s.replace('<p>{t("Studio route unavailable")}</p>','{panel==="Film Studio" && open("Film Studio",base+"film")}')
s=s.replace('const agents = snapshot ? snapshot.agents : offlineAgents;','const agents = snapshot?.agents?.length ? snapshot.agents : offlineAgents;')
s=s.replace('  {p.receipts[x.operationId].revision.slice(0, 8)}','''  <a href={"/#/tasks?focus="+encodeURIComponent(p.receipts[x.operationId].serverId)}>{p.receipts[x.operationId].serverId}</a>''')
p.write_text(s)
p=root/'src/storage.ts'
s='import {lockRecord,unlockRecords,type RecordData} from "./vault";\n'+p.read_text()
s=s.replace('"http://127.0.0.1:8765/#/"','location.origin + "/#/"').replace('"dashboard", "inbox"','"dashboard", "tasks","film"')
s=s.replace('fa: false','fa: true').replace('milad-command-v1','milad-command-rc')
s=s.replace('req.result.createObjectStore("settings");','req.result.createObjectStore("settings"); req.result.createObjectStore("keys");')
s=s.replace('  await new Promise<void>((resolve, reject) => {','  const sealed=preferences?null:await lockRecord(db,payload);\n  await new Promise<void>((resolve, reject) => {',1)
s=s.replace('const req = table.get(item.operationId);','const count=table.count();count.onsuccess=()=>{if(count.result>=200)tx.abort()};const req = table.get(item.operationId);')
s=s.replace('table.add(payload, item.operationId)','table.add(sealed, item.operationId)')
s=s.replace('items = await read("outbox");','items=await unlockRecords(db,await read("outbox") as unknown as RecordData[]);')
p.write_text(s)
subprocess.run(['npm','run','build'],cwd=root,check=True)
