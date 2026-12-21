"""Build a disposable copy of the pinned Command tree. Run from portal root."""
import sys,subprocess,shutil
from pathlib import Path
root=Path(sys.argv[1])
assert (root/'package.json').is_file() and not (root/'.git').exists()
for name in ['bridge.ts','core.ts']:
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
p.write_text(s)
p=root/'src/storage.ts'
p.write_text(p.read_text().replace('"http://127.0.0.1:8765/#/"','location.origin + "/#/"'))
subprocess.run(['npm','run','build'],cwd=root,check=True)
