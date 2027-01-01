"""Private offline build. Run from a clean portal checkout with the pinned staging cache."""
from datetime import datetime, timezone
from pathlib import Path
import hashlib, json, os, re, shutil, subprocess, sys, tempfile, zipfile

VERSION = '1.0.0-rc.5'
BRANCH = 'integration/manus-unified-v7'
DEPENDENCIES = dict(node='22.16.0', dotnet='8.0.25', sdk='8.0.419', ffmpeg='9.1',
                    android='35.0.0', nsis='3.11', studio='9476c79f387566651649413a79708d1775c45185',
                    command='af530b85db184af5b80dbdfe2fbbb43fd4582607')
PINS = {'node.exe':'c5ff4c736112dd483c750fd4149d30c8a116db1a49b8b3ec88be4b65e6c86c19',
        'Tools/ffmpeg.exe':'ed8f66cb877087a96f5bbb40a2944f0e764f2ad8870d5cb647360d912e62bc07',
        'Tools/ffprobe.exe':'df0199f606faa88e9ad192732a7c3987acfb647663534c297772e17730611a08',
        'server.mjs':'76cf859a8f2ae68f8edb12d48d3179c388fc5a5d36b66fad2448788ffbbe53a1'}
def digest(file):
    with file.open('rb') as f:
        return hashlib.file_digest(f,'sha256').hexdigest()

def files(root):
    for f in sorted(root.rglob('*')):
        if f.is_symlink() or f.name in {'.env','v7-db.json','audit.jsonl','.git','node_modules'} or f.suffix.lower() in {'.p12','.key','.pem','.jks','.pdb','.sqlite'}:
            raise ValueError(f'Unexpected file {f}')
        if f.is_file():
            yield f

def write_json(path, data):
    path.write_text(json.dumps(data,ensure_ascii=False,indent=2)+'\n')

def listing(root):
    return [dict(path=f.relative_to(root).as_posix(),sha256=digest(f),bytes=f.stat().st_size) for f in files(root)]

def launcher(root,role,build,pin,mode='MILAD',parts='',archive=''):
    code=Path('release/launcher.cmd.in').read_text()+Path('release/launcher.ps1').read_text()
    for k,v in dict(ROLE=role,SHA=build['sourceSHA'],VERSION=VERSION,PIN=pin,MODE=mode,PARTS=parts,ZIP=archive).items():
        code=code.replace('@'+k+'@', v)
    (root/f'Start-{mode}.cmd').write_text(code,newline='\r\n')

def seal(root,role,build,children=None):
    meta=root/'VERSION.json'
    write_json(meta,dict(build,component=role,artifacts=listing(root),children=children or {}))
    pin=digest(meta)
    for mode in {'Portable':['MILAD','Sara','Command'],'Studio':['Studio'],'Bundle':['MILAD']}[role]:
        launcher(root,role,build,pin,mode)
    return pin

def pack(root,dest,compression=zipfile.ZIP_DEFLATED):
    with zipfile.ZipFile(dest,'w',compression=compression,compresslevel=2) as z:
        for f in files(root): z.write(f,f.relative_to(root).as_posix())
    with zipfile.ZipFile(dest) as z:
        for f in files(root):
            with z.open(f.relative_to(root).as_posix()) as stream:
                if hashlib.file_digest(stream,'sha256').hexdigest()!=digest(f): raise ValueError(f)
    print('ZIP verified',dest.name,digest(dest),flush=True)

def git(*args):
    return subprocess.check_output(['git',*args],text=True).strip()

def native(base,kit,bundle,sha):
    tools=base/'tools'
    env=dict(os.environ,DOTNET_CLI_TELEMETRY_OPTOUT='1',SOURCE_SHA=sha,BUILD_TOOLS=str(tools/'android-15'),
             ANDROID_JAR=str(tools/'android-35/android.jar'),ECJ=str(base/'downloads/ecj.jar'))
    apk=bundle/'MILAD-Sara-RC5.apk'
    subprocess.run(['bash','clients/android/build.sh',apk],env=env,check=True)
    Path(str(apk)+'.idsig').unlink(missing_ok=True)
    for module in ['host','windows']:
        with tempfile.TemporaryDirectory(dir=kit.parent) as tmp:
            subprocess.run([tools/'dotnet/dotnet','publish','clients/'+module,'-r','win-x64','-c','Release',
                            '--self-contained','true','-p:NuGetAudit=false','-p:RestoreSources='+str(Path.home()/'.nuget/packages'),
                            '-p:SourceRevisionId='+sha,'-p:BaseIntermediateOutputPath='+tmp+'/obj/',
                            '-p:BaseOutputPath='+tmp+'/bin/','-p:CreateHardLinksForPublishFilesIfPossible=true',
                            '-o',tmp+'/publish'],env=env,check=True)
            out=Path(tmp)/'publish'
            for f in out.rglob('*'):
                if not f.is_file() or f.suffix=='.pdb': continue
                target=kit/'Windows'/f.relative_to(out)
                target.parent.mkdir(parents=True,exist_ok=True)
                if target.exists():
                    if digest(f)!=digest(target):raise ValueError(target)
                else: os.link(f,target)

def setup(base,kit,bundle):
    nsis=base/'stage/nsis/usr'
    cleanup=kit.parent/'uninstall.nsh'
    with cleanup.open('w') as stream:
        for item in reversed(sorted(kit.rglob('*'))):
            name=str(item.relative_to(kit)).replace('/','\\')
            if '$' in name or '"' in name:raise ValueError(name)
            print(('RMDir' if item.is_dir() else 'Delete')+' "$INSTDIR\\'+name+'"',file=stream)
    installer=bundle/'MILAD-Setup-RC5.exe'
    subprocess.run([nsis/'bin/makensis','-V2','-DSOURCE='+str(kit),'-DCLEANUP='+str(cleanup),
                    '-DTARGET='+str(installer),'release/setup.nsi'],check=True,
                   env={**os.environ,'NSISDIR':str(nsis/'share/nsis')})
    with tempfile.TemporaryDirectory(dir=kit.parent) as temp:
        subprocess.run([base/'tools/7zip/usr/lib/7zip/7z','x','-y','-o'+temp,installer],check=True,stdout=subprocess.DEVNULL)
        for f in files(kit):
            if digest(Path(temp)/f.relative_to(kit))!=digest(f):raise ValueError(f)
        print('Setup payload matches Portable',len(list(files(kit))),flush=True)

def distribute(out,bundle,build,pin):
    archive=out/'MILAD-Private.zip'
    pack(bundle,archive,zipfile.ZIP_STORED)
    archive_hash=digest(archive)
    # Keep one copy of the large artifacts, as verified Drive parts.
    for f in list(files(bundle)):
        if f.suffix.lower() in ['.zip','.exe']:f.unlink()
    drive=out/'drive'
    drive.mkdir()
    with archive.open('rb') as stream:
        n=0
        while piece:=stream.read(32 * 1024 * 1024):
            n+=1
            (drive/f'MILAD-RC5.part{n:02d}').write_bytes(piece)
    parts=sorted(drive.glob('*.part*'))
    check=hashlib.sha256()
    for part in parts:check.update(part.read_bytes())
    if check.hexdigest()!=archive_hash:raise ValueError('Part mismatch')
    archive.unlink()
    launcher(drive,'Parts',build,pin,parts=','.join(map(digest,parts)),archive=archive_hash)
    shutil.copy(bundle/'START-FA.md',drive)
    write_json(drive/'VERSION.json',dict(build,component='Parts',artifacts=listing(drive),zipSHA256=archive_hash,
                                         bundleManifestSHA256=pin))
    print('Verified parts',len(parts),'Launcher SHA256',digest(drive/'Start-MILAD.cmd'),flush=True)

def main(base,out):
    os.umask(0o077)
    if git('status','--porcelain'): raise RuntimeError('Use a clean checkout')
    sha=git('rev-parse','HEAD')
    build=dict(schema='milad-private/1',sourceSHA=sha,releaseId=VERSION,branch=BRANCH,dependencies=DEPENDENCIES,
               ledgerSHA256=digest(Path('release/acceptance.csv')),builtAt=datetime.now(timezone.utc).isoformat(),
               publisherSignature='unsigned',androidSignature='ephemeral test key')
    kit,studio,bundle=out/'kit',out/'studio',out/'payload'
    out.mkdir()
    kit.mkdir()
    bundle.mkdir()
    stage=base/'stage'
    native(base,kit,bundle,sha)
    for name in ['node.exe','Tools','Node-LICENSE.txt','ThirdPartyNotices.txt','LICENSE.txt','v6/command']:
        src,dest=stage/'kit'/name,kit/name
        if src.is_dir():shutil.copytree(src,dest,copy_function=os.link)
        else:os.link(src,dest)
    shutil.copytree(stage/'studio-kit',studio,copy_function=os.link)
    for name,pin in PINS.items():
        if digest((studio if name=='server.mjs' else kit)/name)!=pin:raise ValueError(name)
    if digest(studio/'node.exe')!=PINS['node.exe']:raise ValueError('studio node')
    for f in map(Path,git('ls-files','-z','--','v6','server').strip('\0').split('\0')):
        if f.name.startswith('test-') or f.suffix.lower()=='.mp3': continue
        if f.is_symlink() or (kit/f).exists():raise ValueError(f)
        (kit/f.parent).mkdir(exist_ok=True,parents=True)
        shutil.copy(f,kit/f)
    (kit/'release').mkdir()
    for name in ['acceptance.csv','open.csv','legacy.csv','ledger-v1.json']:
        shutil.copy(Path('release')/name,kit/'release')
    for name in ['clients/LICENSE-SARA','release/DEVICE-FA.md']:shutil.copy(name,kit)
    stamp=f'{VERSION} · {sha}'
    guide=Path('release/PRIVATE-FA.md').read_text().replace('@STAMP@',stamp)
    guide+='\n'+Path('release/START-FA.md').read_text().replace('MILAD-Studio-RC4.zip','MILAD-Studio.zip').replace('RC4','RC5')
    for root in [kit,bundle]: (root/'START-FA.md').write_text(guide,encoding='utf-8-sig')
    (kit/'VERSION.txt').write_text(VERSION+'\n'+sha+'\n')
    index=kit/'v6/index.html'
    index.write_text(index.read_text().replace('id="portal-build">development','id="portal-build">'+stamp))
    (studio/'Start-Studio.cmd').unlink()
    index=studio/'dist/index.html'
    html=index.read_text()
    index.unlink() # Break staging hard link before branding the independent distribution.
    index.write_text(html.replace('بازگشت به خانه پورتال','بازگشت به خانه پورتال · '+sha[:10]).replace('id="homePortal"','id="homePortal" title="'+stamp+'"'))
    children={}
    for root,role in [(kit,'Portable'),(studio,'Studio')]:
        children[role]=seal(root,role,build)
        pack(root,bundle/('MILAD-'+role+'.zip'))
    setup(base,kit,bundle)
    pin=seal(bundle,'Bundle',build,children)
    if git('rev-parse','HEAD')!=sha or git('status','--porcelain'):raise RuntimeError('Source changed during build')
    distribute(out,bundle,build,pin)

if __name__=='__main__':main(*[Path(arg).resolve() for arg in sys.argv[1:]])
