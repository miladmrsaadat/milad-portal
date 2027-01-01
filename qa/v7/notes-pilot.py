"""Owned offline Notes reference and separate candidate, tested with the same input.
No network, user files, or Manus results. Pass --reference or --candidate with
a fresh path to exercise JSON commands on stdin, one request per process.
"""
import json, sqlite3, sys, tempfile, subprocess, hashlib, time, resource
from pathlib import Path

def reference(path,cmd):
    with sqlite3.connect(path) as db:
        db.execute('create table if not exists note(id text primary key,title text,category text)')
        i=cmd.get('id')
        if cmd['op']=='search':
            return [x[0] for x in db.execute('select id from note where instr(title,?) and (? is null or category=?) order by id',(cmd.get('q',''),cmd.get('category'),cmd.get('category')))]
        if cmd['op']=='delete':
            return bool(db.execute('delete from note where id=?',(i,)).rowcount)
        title=cmd['title'].strip()
        if not title:return 'empty'
        if cmd['op']=='edit':
            return bool(db.execute('update note set title=?,category=? where id=?',(title,cmd['category'],i)).rowcount)
        try:
            db.execute('insert into note values(?,?,?)',(i,title,cmd['category']))
            return True
        except sqlite3.IntegrityError:return False

def candidate(path,cmd):
    rows=json.loads(path.read_text()) if path.exists() else {}
    key=cmd.get('id')
    action=cmd['op']
    if action=='search':
        return sorted(k for k,v in rows.items() if cmd.get('q','') in v['title'] and cmd.get('category',v['category'])==v['category'])
    if action=='delete':
        if rows.pop(key,None) is None:return False
    else:
        if not cmd.get('title','').strip():return 'empty'
        if (key in rows)!=(action=='edit'):return False
        rows[key]={'title':cmd['title'].strip(),'category':cmd['category']}
    temp=path.with_suffix('.tmp')
    temp.write_text(json.dumps(rows,ensure_ascii=False))
    temp.replace(path)
    return True

if len(sys.argv)>1:
    print(json.dumps({'--reference':reference,'--candidate':candidate}[sys.argv[1]](Path(sys.argv[2]),json.load(sys.stdin))))
else:
    base=dict(op='create',id='n1',title='آوای شب',category='موسیقی')
    cases=[dict(base,title='  '),base,base,dict(op='search',q='شب'),dict(op='search',category='فیلم'),
           dict(base,op='edit',title='آفتاب',category='فیلم'),dict(op='search',category='فیلم',q='آفتاب'),
           dict(op='delete',id='n1'),dict(op='search'),dict(op='delete',id='n1'),dict(base,op='edit')]
    expected=['empty',True,False,['n1'],[],True,['n1'],True,[],False,False]
    report={'inputSha256':hashlib.sha256(json.dumps(cases,sort_keys=True).encode()).hexdigest(),'calls':0,'costUSD':0,'Manus':None,'score':None}
    with tempfile.TemporaryDirectory() as d:
        for mode in ('reference','candidate'):
            file=Path(d)/mode
            start=time.monotonic()
            results=[json.loads(subprocess.check_output([sys.executable,__file__,'--'+mode,str(file)],input=json.dumps(cmd).encode())) for cmd in cases]
            assert results==expected
            report[mode]={'passed':len(results),'elapsed':time.monotonic()-start,'bytes':file.stat().st_size}
    report['childrenPeakKiB']=resource.getrusage(resource.RUSAGE_CHILDREN).ru_maxrss
    print(json.dumps(report,indent=2))
