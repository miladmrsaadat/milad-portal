"""Private reconciliation. Run from repository root with R3, QA output and destination CSV."""
import csv, hashlib, json, re, subprocess, sys
from collections import Counter
from pathlib import Path

src, qa, dest = map(Path, sys.argv[1:])
if dest.resolve().is_relative_to(Path.cwd()):
    raise ValueError('Keep owner clauses outside Git')
brief = (src/'00-START-CODEX-EN.md').read_text().splitlines()
rows = list(csv.DictReader(Path('qa/v7/acceptance.csv').open(encoding='utf-8-sig')))
assert len(brief)==270 and len(rows)==len(set(r['id'] for r in rows))==957
sha = subprocess.check_output(['git','rev-parse','HEAD'],text=True).strip()
nodes = json.loads((qa/'suite-results.json').read_text())
tests = {name:int(code) for name,code in (s.split() for s in (qa/'status').read_text().splitlines())}
tests.update({k:v['exit'] for k,v in nodes.items()})
# Stable source IDs are preserved even where the old parent was a catch-all.
groups = {
 1:[*range(3,10),*range(56,59)], 2:[10,15,16,62,63,214,223], 3:[64], 4:[67],
 5:[65,154],6:[66],7:[85,87,88],8:[51,52,89],9:[91,107],10:[*range(110,117),*range(128,140)],
 12:[225,227,229],13:[90],14:[125],15:[*range(98,106),*range(243,256)],16:[*range(155,163)],
 17:[42,43],18:[44],20:[*range(163,175),*range(188,210)],21:[*range(175,188),216],
 22:[93,119,120,*range(142,146),151],23:[47,48],24:[*range(19,39),148,149],25:[39],
 26:[59],27:[211],28:[*range(232,241)]}
lookup = {n:k for k,lines in groups.items() for n in lines}
area = {r['area']:i for i,r in enumerate(rows[:29],1)}
areas = {i:r.copy() for i,r in enumerate(rows[:29],1)}
areas[10].update(path='server/client-contracts.js + v6/assets/js/app.js',remaining='Native pairing, live heartbeat, Android and Windows hardware tests')
areas[22].update(path='server/film.js + v6/assets/js/folders.js',remaining='Arbitrary subtitle timestamps, dubbing, native sources, final sync QA')
areas[23].update(remaining='Owner Studio export and live provider tests')
areas[24].update(path='server/delivery.js + v6/assets/js/folders.js', remaining='Specialist execution, external receipts and independent QA')
suites = dict(enumerate(['','visual interaction','visual panels','visual pages','listening studio','affairs',
 'test-owner-session test-snapshot offline','test-interruption test-studio','test-studio library','panels test-studio',
 'test-studio','news test-news-schedule','test-studio','catalog library','test-text-policy','test-studio studio',
 'test-studio routes','test-studio','studio listening','test-acoustics test-dsp','test-cover-art',
 'test-film studio panels','routes independent','test-studio panels','notes-pilot','test-public-demo-browser',
 'test-public-demo','test-v6-regressions interaction','visual pages'],1))
deps = {2:'Owner visual review',3:'Owner visual review',4:'Touch hardware',5:'Authorized archive',7:'Production environment',
 8:'Provider receipts',9:'Voice service and permission',10:'Native devices',11:'Native client',
 12:'Approved feeds',13:'Historical archive',14:'Authorized providers',15:'Current rate cards',
 16:'Provider entitlement',17:'Provider credentials',18:'Official supported Suno integration',
 19:'Physical microphone',20:'Listening evidence',21:'Artwork provider',22:'Licensed media and dubbing',
 23:'Studio exports',24:'Authorized manual handoff',25:'Independent QA',27:'Hosting details'}
areas[11].update(path='server/client-contracts.js + v6/assets/js/folders.js',remaining='Native overlay and device sharing. Test OS permissions and DPI.')
areas[12].update(path='server/news-hub.js + server/index.js',remaining='Approved dated inputs, real licensed sources and live time verification')
suites[11]='toop test-studio'
suites[12]+=' test-news-worker'
suites[9]+=' toop'
# Owner amendments that repeat a narrower earlier condition. The source IDs remain visible.
repeats={'29.257.01':'01.003.01','18.044.04':'01.005.04','28.239.03':'01.005.04',
         '08.052.04':'01.005.01','02.223.08':'06.066.01','06.066.02':'12.227.01',
         '29.266.06':'01.003.01','29.007.06':'01','29.008.06':'01.056.04'}
checked={'17.042.04':(17,'studio'),'17.042.05':(17,'test-studio'),'17.042.06':(17,'test-studio'),
         '06.066.01':(6,'affairs'),'11.077.04':(11,'toop'),'23.047.04':(23,'routes'),
         '01.057.06':(26,'test-public-demo-browser'),'01.057.07':(26,'test-public-demo')}
git_checks={'01.004.05','01.056.01','01.056.03','01.056.04','01.056.05','01.056.06','01.005.07','01.004.03'}
prior={'01.003.02','01.004.04','01.056.02','01.057.02','01.057.03','01.057.04','12.076.02','10.128.01','22.142.03'}
manual_area={'23.015.06':3,'02.223.08':6,'02.223.09':6,'02.223.11':4,'02.223.12':5,
             '06.066.02':12,'01.057.07':26,'01.057.06':26,'23.015.07':23,'23.015.08':23,
             '23.015.09':23,'23.015.13':23,'23.015.14':24}
seen={}
for r in rows:
    id=r['id']
    n=0
    kind='area' if id.isdigit() else 'owner follow-up'
    idx=area[r['area']]
    old=r['status']
    if r['detail_hash']:
        kind='source clause'
        parent,n,j=map(int,id.split('.'))
        s=re.split(r'(?<=[.!?])\s+(?=[A-Z0-9])',brief[n-1])[j-1]
        assert hashlib.sha256(s.encode()).hexdigest()==r['detail_hash'],id
        idx=lookup.get(n,parent)
        idx=manual_area.get(id,idx)
        if n==72 and 'Suno' in s: idx=18
        r.update(area=areas[idx]['area'],minimum_check=s)
        if old=='REVIEW_REQUIRED': r['status']='OPEN'
        if n in (56,57): r['status']='OPEN' # Git ancestry is only one part of these clauses.
    if id=='23':r['minimum_check']='Seven paired destinations per provider with project-aware navigation'
    if kind!='owner follow-up':
        r.update(path=areas[idx]['path'],remaining=areas[idx]['remaining'])
    if id=='10':r['status']='PARTIAL'
    if id=='01':r['remaining']='Recheck remote after every push'
    if id=='24':r['remaining']=areas[24]['remaining']
    s=r['minimum_check'].strip()
    key=re.sub(r'\s+',' ',s).casefold().rstrip('.')
    duplicate=''
    if id in repeats:
        tag='Duplicate'
        duplicate=repeats[id]
        r.update(status='DUPLICATE',remaining='Track under '+duplicate)
    elif id in prior:
        tag='Historical evidence'
        r.update(status='REFERENCE',remaining='Compare to current evidence')
    elif id in checked or id in git_checks or id=='29.007.03':
        tag='Existing verified implementation'
        r.update(status='LOCAL_TESTED',remaining='Repeat after relevant changes')
    elif re.fullmatch(r'(?:\d+|[A-H])\.',s):
        tag='Not applicable'
        r.update(minimum_check='List marker '+s+' in '+r['area'],status='STRUCTURE',remaining='Read adjacent clause')
    elif key in seen and len(key)>12:
        tag='Duplicate'
        duplicate=seen[key]
        r.update(status='DUPLICATE',remaining='Track under '+duplicate)
    elif r['status']=='LOCAL_TESTED':tag='Existing verified implementation'
    elif old=='DEFERRED':
        tag='Intentionally deferred requirement'
        r['remaining']='No clinical scope' if n else r['remaining']
    elif old=='CLOSED_DISABLED':
        tag='Security constraint'
        r['remaining']='Keep disabled'
    elif n in range(243,255):
        tag='External dependency'
        r.update(status='REFERENCE',minimum_check='Reverify official reference '+s.lstrip('- '),remaining='Check current official contract before live use')
    elif old=='BLOCKED':tag='External dependency'
    elif n and (re.search(r'^(?:Historical|Previously|The previous|The original|Existing .*? evidence|Film source review|Recovered historical)',s,re.I) or n==139 and j==1):
        tag='Historical evidence'
        r.update(status='REFERENCE',remaining='Check current behavior separately')
    elif re.search(r'\b(secret|credentials?|tokens?|privacy|unauthorized|private|security|destructive|permission|consent|do not expose|never expose|allowlist|redact)\b',s,re.I):
        tag='Security constraint'
    elif idx in (2,3,4,6) or re.search(r'\b(typography|spacing|viewport|visual fidelity|layout|geometry|responsive|composition)\b',s,re.I):
        tag='Design constraint'
    elif re.search(r'\b(requires? (?:owner|credentials|hardware)|if supplied|when supplied|if provided|awaiting|third.party license)\b',s,re.I):
        tag='External dependency'
    else:tag='Actionable requirement'
    seen.setdefault(key,id)
    if n and r['status']=='OPEN':
        r['remaining']='Verify clause against '+r['area']+' and close any gap. '+r['remaining']
    names=suites[idx].split()
    if id in ('CHAT.943','CHAT.956'): names=['independent']
    if id=='CHAT.940': names=['listening']
    if n==77 and j==11: tag='Historical evidence';r.update(status='REFERENCE',remaining='Read with TOOP requirements')
    if id in checked:
        idx,test=checked[id]
        names=[test]
        r['path']=areas[idx]['path']
    if id=='29.007.03':
        assert tests.get('package')==0
        r.update(test='sha256sum --quiet -c SHA256SUMS',evidence='R3 package checksum PASS')
    elif id=='01' or id in git_checks:
        r.update(test='git merge-base --is-ancestor 16507a4 HEAD',evidence='git ls-remote origin refs/heads/integration/manus-unified-v7 refs/pull/7/head')
    else:
        r.update(test=' && '.join('python3 -B qa/v7/'+('run.py '+t if t.startswith('test-') else t+'.py') for t in names),
                 evidence='Module only: '+', '.join(t+' '+{0:'PASS',None:'NOT RUN'}.get(tests.get(t),'FAIL') for t in names) if names else 'Manual repository check')
        if r['status']=='LOCAL_TESTED' and (not names or any(tests.get(t)!=0 for t in names)):
            r['status']='OPEN'
            tag='Actionable requirement'
    r.update(sha=sha,scope=kind,classification=tag,priority='P2' if idx==27 else 'P0' if idx<=9 or 15<=idx<=21 else 'P1',
             dependency=deps.get(idx,'Local review'),duplicate_of=duplicate,previous_status=old)
    for path in r['path'].split(' + '):assert Path(path).exists(),path
    for field,val in r.items():
        if val.lstrip().startswith(('=','+','-','@')):r[field]="'"+val
assert all('See exact clause' not in r['minimum_check'] and r['status']!='REVIEW_REQUIRED' for r in rows)
with dest.open('w',encoding='utf-8-sig',newline='') as f:
    writer=csv.DictWriter(f,fieldnames=rows[0].keys())
    writer.writeheader()
    writer.writerows(rows)
for field in ['classification','status']:print(field, Counter(r[field] for r in rows))
