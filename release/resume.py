"""Read-only release handoff and ledger consistency check."""
import csv, subprocess, os
from pathlib import Path
from collections import Counter
os.chdir(Path(__file__).resolve().parents[1])
def read(name):
    with open('release/'+name+'.csv',encoding='utf-8-sig',newline='') as f:
        return list(csv.DictReader(f))
rows=read('acceptance')
pending=read('open')
if len({r['id'] for r in rows})!=len(rows) or pending!=[r for r in rows if r['status']!='verified']:
    raise SystemExit('Reconcile open.csv against acceptance.csv before delivery')
for row in pending:
    if not all(row.get(k) for k in ('blocker','responsible','input','next')):
        raise SystemExit('Missing recovery details '+row['id'])
subprocess.run(['git','status','-sb'],check=True)
subprocess.run(['git','log','-1','--format=%H %s'],check=True)
print(dict(Counter(r['status'] for r in rows)))
for priority in sorted({r['priority'] for r in pending}):
    print(priority,*(r['id'] for r in pending if r['priority']==priority))
print(Path('.codex/NEXT-ACTION.md').read_text())
