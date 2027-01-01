"""Run the generated PowerShell body in verify-only mode against synthetic files."""
from pathlib import Path
import tempfile, os, shutil, subprocess
from package_private import VERSION, distribute, seal, pack

def verify(script,expected=True):
    env=dict(os.environ,MILAD_SELF=str(script),MILAD_VERIFY_ONLY='1')
    code=script.read_text().split('#--LAUNCH--#',2)[2]
    result=subprocess.run([os.environ.get('PWSH','pwsh'),'-NoProfile','-NonInteractive','-Command',code],
                          env=env,capture_output=True,text=True)
    if (result.returncode==0)!=expected or expected and 'Integrity OK' not in result.stdout:
        raise AssertionError((result.stdout,result.stderr))
    print(script.parent.name,'OK' if expected else 'BLOCKED',result.stderr.strip())

with tempfile.TemporaryDirectory() as tmp:
    out=Path(tmp)
    build=dict(releaseId=VERSION,sourceSHA='f'*40,dependencies=dict(node='22.16.0'))
    bundle=out/'payload'
    bundle.mkdir()
    (bundle/'START-FA.md').write_text('آزمون')
    children={}
    for role in ['Portable','Studio']:
        root=out/role
        root.mkdir()
        (root/'node.exe').write_text('fixture')
        (root/'پوشه').mkdir()
        (root/'پوشه/file.txt').write_text('آزمون')
        children[role]=seal(root,role,build)
        verify(next(root.glob('*.cmd')))
        pack(root,bundle/('MILAD-'+role+'.zip'))
    pin=seal(bundle,'Bundle',build,children)
    distribute(out,bundle,build,pin)
    drive=out/'drive'
    launch=drive/'Start-MILAD.cmd'
    verify(launch)
    verify(launch)
    verify(drive/'Bundle/Start-MILAD.cmd')
    for name in ['Bundle/Portable/node.exe','Bundle/Studio/node.exe','Bundle/Portable/VERSION.json',
                 'Bundle/VERSION.json','Bundle/MILAD-Portable.zip','MILAD-Private.zip','MILAD-RC5.part01']:
        f=drive/name
        data=f.read_bytes()
        f.write_bytes(data+b'changed')
        verify(launch,False)
        f.write_bytes(data)
    dll=drive/'Bundle/Portable/extra.dll'
    dll.touch()
    verify(launch,False)
    dll.unlink()
    node=drive/'Bundle/Studio/node.exe'
    node.unlink()
    verify(launch,False)
    node.symlink_to(drive/'Bundle/Portable/node.exe')
    verify(launch,False)
    shutil.rmtree(drive/'Bundle')
    verify(launch)
