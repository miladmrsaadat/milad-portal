"""Assemble clean private RC kits from staged, verified dependencies. No deployment."""
import os,shutil,subprocess,sys,zipfile
from pathlib import Path
base,dest=map(lambda v:Path(v).resolve(),sys.argv[1:3])
dest.mkdir(exist_ok=True, parents=True)
kit=base/'kit'
version='1.0.0-rc.4'
def create_commands(root,commands):
    for name,command in commands.items():
        (root/('Start-'+name+'.cmd')).write_text('@echo off\nsetlocal\ncd /d "%~dp0"\n'+command+'\n',newline='\r\n')
def write_zip(root,name):
    with zipfile.ZipFile(dest/f'MILAD-{name}-RC4.zip','w',compression=zipfile.ZIP_DEFLATED,compresslevel=2) as z:
        for f in sorted(root.rglob('*')):
            if f.is_file():
                assert not f.is_symlink() and f.name not in ('.env','v7-db.json','audit.jsonl') and f.suffix.lower() not in ['.p12','.key','.pem','.pdb','.jks']
                z.write(f,f.relative_to(root))
# Copy only tracked inputs. Never pick up runtime media or local drafts.
for name in subprocess.check_output(['git','ls-files','-z','--','v6','server'],text=True).split('\x00'):
    if not name:continue
    f=Path(name)
    if f.match('test-*.js') or f.suffix.lower()=='.mp3':continue
    if f.is_symlink():raise RuntimeError('unexpected source link')
    (kit/f.parent).mkdir(exist_ok=True,parents=True)
    shutil.copy2(f,kit/f)
(kit/'release').mkdir(exist_ok=True)
for name in ('acceptance.csv', 'legacy.csv'):
    shutil.copy2(Path('release')/name, kit/'release'/name)
shutil.copytree(base/'command/dist',kit/'v6/command')
commit = subprocess.check_output(['git', 'rev-parse', 'HEAD'], text=True).strip()
(kit/'VERSION.txt').write_text(version + '\n' + commit + '\n', encoding='utf-8')

for i in [Path('release/START-FA.md'),Path('release/DEVICE-FA.md'),Path('clients/LICENSE-SARA'),base/'net/LICENSE.txt',base/'net/ThirdPartyNotices.txt']:
    shutil.copy(i,kit)
for f in (kit/'Windows').glob('*.pdb'):f.unlink()
create_commands(kit,{'MILAD':'start "" "%~dp0Windows\\MiladHost.exe"','Sara':'start "" "%~dp0Windows\\MiladCompanion.exe"','Command':'start "" "%~dp0Windows\\MiladCompanion.exe"\nstart "" "http://127.0.0.1:3970/command/index.html"'})
studio=base/'studio-kit'
create_commands(studio,{'Studio':'set NODE_OPTIONS=\nset GEMINI_API_KEY=\nset NODE_ENV=production\nset PORT=3971\n"%~dp0node.exe" server.mjs\nif errorlevel 1 pause'})
for file in ['src','public','server.ts','package.json','package-lock.json','tsconfig.json','index.html','vite.config.ts','metadata.json','firebase-applet-config.json']:
    src=base/'studio'/file
    if src.is_dir():shutil.copytree(src,studio/file)
    else:shutil.copy(src,studio)
(studio/'.env.example').write_text('PORT=3971\nNODE_ENV=production\nGEMINI_API_KEY=\n')
(studio/'START-FA.txt').write_text('Start-Studio.cmd را باز نگه دارید. نشانی محلی http://localhost:3971/ است. برای بازگشت از دکمه پایین صفحه استفاده کنید. سرویس‌های بیرونی در این بسته غیرفعال‌اند. برای توقف پنجره را ببندید.',encoding='utf-8-sig')
write_zip(studio,'Studio')
# Explicit removal list. Preserve user-added files and working data.
with (base/'uninstall.nsh').open('w') as f:
    for item in reversed(sorted(kit.rglob('*'))):
        name=str(item.relative_to(kit)).replace('/','\\')
        assert '$' not in name and '"' not in name
        print(('RMDir' if item.is_dir() else 'Delete')+' "$INSTDIR\\'+name+'"',file=f)
write_zip(kit,'Portal')
subprocess.run([str(base/'nsis/usr/bin/makensis'),'-DSOURCE='+str(kit),'-DCLEANUP='+str(base/'uninstall.nsh'),'-DTARGET='+str(dest/'MILAD-Setup-RC4.exe'),'release/setup.nsi'],check=True,env={**os.environ,'NSISDIR':str(base/'nsis/usr/share/nsis')})
