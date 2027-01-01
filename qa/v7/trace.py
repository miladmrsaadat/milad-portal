"""Expand the supplied external R3 index by sentence without publishing its contents.
Status on a detail row is deliberately conservative until independently verified.
"""
import csv, hashlib, re, sys, subprocess
from pathlib import Path
src=Path(sys.argv[1])
brief=(src/'00-START-CODEX-EN.md').read_text().splitlines()
if len(brief)!=270 or 'MILAD AI TEAM V7' not in brief[0]:raise ValueError('Different brief, reconcile line mapping first')
index=list(csv.DictReader((src/'acceptance.csv').open()))
sha=subprocess.check_output(['git','rev-parse',sys.argv[2]],text=True).strip()
# Status | implementation paths | evidence/test | remaining work
data="""LOCAL_TESTED|qa/v7|git ls-remote origin refs/pull/7/head|Check remote again before publishing
PARTIAL|v6/assets/css/studio.css|visual.json + interaction.json|Portrait edges, reference lighting and owner review
PARTIAL|v6/assets/js/app.js|visual.json|Reference chart placement and owner review
PARTIAL|v6/assets/css/studio.css|interaction.json|Physical touch, TalkBack and reference review
PARTIAL|v6/assets/js/listening.js + v6/assets/js/folders.js|listening.json + studio.json|Authorized Suno artwork, full library and approved masters
LOCAL_TESTED|v6/assets/js/app.js|affairs.json|Check long names and owner approval
PARTIAL|server/index.js|test-owner-session + test-snapshot + studio.json + offline.json + test-quality-gate|Production TLS, runtime encryption, external key custody and offsite restore drill
PARTIAL|server/studio.js|test-interruption + test-studio + test-text-policy MOCK|Signed external callbacks and provider-side reconciliation
PARTIAL|server/client-contracts.js|test-studio|Live conversation, voice, STT and policy
BLOCKED|server/client-contracts.js|test-studio|Native client migration and hardware validation
PARTIAL|server/client-contracts.js|test-studio|Native orb, portable ZIP and share
PARTIAL|server/news-hub.js|test-news-hub + test-private-news-route + test-news-schedule + news.json|Licensed live feeds and recurring worker
PARTIAL|v6/assets/js/folders.js|studio.json + test-studio|Private historical mapping and reconciliation
PARTIAL|server/client-contracts.js + v6/assets/js/folders.js|python3 -B qa/v7/catalog.py|Licensed pilot, recommendation, compilation and independent review
PARTIAL|server/provider-registry.js|test-text-policy MOCK + test-audio-intelligence|Live entitlement and rate verification, media billing reconciliation
PARTIAL|server/songcraft.js|test-studio + studio.json|Individualized musical direction, import parity and supported settings
PARTIAL|server/songcraft.js|test-studio + studio.json|Provider credentials, verified live jobs and failure recovery
BLOCKED|server/studio.js|test-studio|Official Suno support, scoped jobs, returns and correction limits
PARTIAL|v6/assets/js/folders.js + server/dsp.js|studio.json + listening.json|Real microphone, lineage, mastering calibration and cross-device recording
PARTIAL|server/dsp.js + server/acoustics.js|test-acoustics + test-dsp + test-persian-music-intelligence|Native listening, style analysis, provenance and experiments
PARTIAL|server/cover-art-api.js|test-cover-art + test-cover-art-responsive|Official generation, remote apply and reconciliation
PARTIAL|server/film.js|test-film + test-film-source + test-interruption + studio.json|Licensed sources, dub and complete render QC
PARTIAL|server/delivery.js + v6/assets/js/folders.js|test-studio + routes.json|Inspect actual Studio exports, verify codecs and per-panel workflows
PARTIAL|server/delivery.js|test-studio|Role execution, independent QA and supported Codex transport
LOCAL_TESTED|qa/v7/notes-pilot.py|notes.json|No independent Manus score or blind comparison
LOCAL_TESTED|server/index.js + Dockerfile|test-public-demo + test-public-demo-browser|Public deployment not authorized, security scan unresolved
PARTIAL|Dockerfile|local demo build|Hostino current platform limits, OAuth, prices, private staging and rollback
PARTIAL|v6/assets/js/app.js|test-v6-regressions + interaction.json + offline.json|Full legacy browser set and migration rollback
PARTIAL|qa/v7|suite-results.json + visual.json|Remaining gates tracked separately""".splitlines()
assert len(data)==len(index)==29
groups={1:[3,4,5,56,57,58],2:[62,63,214,223],3:[64],4:[67],5:[65,154],6:[66],7:[70,87,88],8:[51,52,89],9:[71,91,107],10:[92,*range(110,117),*range(128,140)],11:[77],12:[76,225,227,229],13:[90],14:[94,125],15:[98,100,102,104,122,*range(243,254),255],16:[156,159,161],17:[42,43],18:[44,72],19:[74],20:[73,*range(164,174),*range(189,209)],21:[*range(176,187),216],22:[75,93,119,142,144,151,219],23:[10,11,15,47,48],24:[*range(19,39),148,149],25:[39],26:[59],27:[211],28:[*range(232,240),254]}
mapped={n:i for i,ns in groups.items() for n in ns}
rows=[]
for i,row in enumerate(index,1):
    row['status'],row['path'],row['evidence'],row['remaining']=data[i-1].split('|')
    row['sha']=sha
    row['test']='python3 qa/v7/run.py' if 'test-' in row['evidence'] else row['evidence']
    rows.append({**row,'source':'acceptance.csv','detail_hash':''})
private=[]
for n,line in enumerate(brief,1):
    if not line.strip() or line.startswith('#'):continue
    for j,s in enumerate(re.split(r'(?<=[.!?])\s+(?=[A-Z0-9])',line),1):
        parent=mapped.get(n,29)
        r=rows[parent-1].copy()
        r.update(id=f'{parent:02d}.{n:03d}.{j:02d}',source=f'00-START-CODEX-EN.md L{n} sentence {j}',detail_hash=hashlib.sha256(s.encode()).hexdigest(),
                 minimum_check='See exact clause in source',status='REVIEW_REQUIRED')
        if n in [56,57]:r.update(status='LOCAL_TESTED')
        if n in [62,63,64,65,66,67,70,71,73,74,75,76,77,87,88,89,90,94,98,102,104,154,214,223,236,237]:r.update(status='PARTIAL')
        if n in [92,110,111,112,113,114,115,116]:r.update(status='BLOCKED')
        if n in [148,149]:r.update(status='CLOSED_DISABLED',remaining='Keep Caveira disabled')
        if n in [122]:r.update(status='DEFERRED',remaining='No clinical scope')
        if n in range(243,254):r.update(status='BLOCKED',remaining='Official documentation host refused by proxy')
        if n in [35,36]:r.update(status='MANUAL_REQUIRED',remaining='Deferred in review-only mode')
        rows.append(r);private.append({**r,'minimum_check':s})
followups=[(5,'Glass cover folders with playback, comments and project history','PARTIAL'),(9,'One canonical task with a Sara watcher','LOCAL_TESTED'),(19,'Gapless dry/wet switch during playback, live meter','LOCAL_TESTED'),(19,'Five scored criteria, evidence, verdict and five assigned tasks','LOCAL_TESTED'),(19,'Verified Gemini listening and automated scoring','BLOCKED'),(2,'Only project categories behind the portraits','PARTIAL'),(22,'Starfield button on render and Suno export','PARTIAL'),
    (5,'Shared playhead on card, comparison stage and transport bar','LOCAL_TESTED'),
    (5,'Two independent covers with stereo peak pairs and section navigation','LOCAL_TESTED'),
    (5,'Automatic retrieval of approved Suno audio, artwork and structure','BLOCKED'),
    (2,'Projected key geometry, illumination and press interaction','PARTIAL'),
    (5,'Use authenticated render cover on movie sleeve','PARTIAL'),
    (20,'Audition suggested section boundaries and save only selected edits','LOCAL_TESTED'),
    (23,'Select each of seven destinations with GPT or Gemini without dispatch','LOCAL_TESTED'),
    (14,'Five private catalog kinds, filters, exact text and review per revision','LOCAL_TESTED'),
    (23,'Independent panel entry and separate browser storage on sibling host fixture','LOCAL_TESTED'),
    (23,'Load and test the actual standalone text-to-speech panel','BLOCKED'),
    (14,'Cross-panel task and prompt alignment and duplicate review after owner tests','DEFERRED')]
for section,title,status in followups:
    rows.append({**rows[section-1],'id':f'CHAT.{len(rows)+1}','minimum_check':title,'source':'Owner follow-up','status':status})
for offset,evidence,path,remaining in [
    (-6,'test-acoustics + qa/v7/listening.py','server/acoustics.js','Confirm boundaries by ear on licensed songs'),
    (-5,'qa/v7/routes.py','v6/assets/js/folders.js','No live dispatch or production approval'),
    (-4,'qa/v7/catalog.py','server/client-contracts.js','Private local sources only'),
    (-3,'qa/v7/independent.py','server/index.js','Browser isolation only, no real export tested'),
    (-2,'No export yet','qa/v7/README.md','Wait for the separate reviewed build'),
    (-1,'Owner follow-up','NEXT-AGENT-HANDOFF.md','No synchronization or deletion before a new owner request')]:
    rows[offset].update(path=path,evidence=evidence,test=evidence,remaining=remaining)
library_checks=[
 ('Optional prompt with private photo, video and HTTPS source','LOCAL_TESTED','No download from third-party links'),
 ('Tag search and four priority levels alongside topic selection','LOCAL_TESTED','Test with the owner collection'),
 ('Owner-only attachment playback, invalid attachments and restart','LOCAL_TESTED','Physical-device codecs unverified'),
 ('Sara Markdown, private links and duplicate referral guard','LOCAL_TESTED','Open relative links inside the authenticated portal'),
 ('Manual analysis confirmation and 25 percent project threshold','LOCAL_TESTED','Manual input is not provider verification'),
 ('Home priority chart and started projects at five viewport sizes','LOCAL_TESTED','Visual sign-off pending'),
 ('Separate analysis, discussion, category and supervision reports','LOCAL_TESTED','Synthetic inputs only'),
 ('Live GPT and Gemini analysis and visual attachment inspection','PARTIAL','Text policy and explicit consent required. Private media not dispatched'),
 ('Voice recording and local Persian dictation','PARTIAL','Synthetic capture tested. Local Persian voice support requires device verification'),
 ('Autonomous external delivery and remediation','BLOCKED','Real scoped execution approval and service evidence required'),
 ('Daily sticker shortcut on separate origin','LOCAL_TESTED','Fixture only. Await reviewed Studio export and route'),
 ('Convert stickers into tasks and reconcile duplicated prompts','DEFERRED','Only after owner review of both panels')]
for title,status,remaining in library_checks:
    sticker='sticker' in title.lower()
    evidence='qa/v7/independent.py' if sticker else 'qa/v7/library.py'
    rows.append({**rows[22 if sticker else 13],'id':f'CHAT.{len(rows)+1}','minimum_check':title,'source':'Owner follow-up','status':status,
                 'path':'server/index.js + v6/assets/js/app.js' if sticker else 'server/library.js + v6/assets/js/library.js',
                 'test':'python3 -B '+evidence,'evidence':evidence,'remaining':remaining})
def write(file,items):
    with open(file,'w',encoding='utf-8-sig',newline='') as f:
        w=csv.DictWriter(f,fieldnames=rows[0].keys(),lineterminator='\n');w.writeheader();w.writerows(items)
write('qa/v7/acceptance.csv',rows)
if len(sys.argv)>3:write(sys.argv[3],rows[:29]+private+rows[-len(followups)-len(library_checks):])
print(len(rows),'rows',len(private),'brief clauses')
