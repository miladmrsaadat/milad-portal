"""One loopback cold start, health check and clean stop, no user database."""
import json,os,resource,secrets,subprocess,tempfile,time,urllib.request
from common import output_dir
with tempfile.TemporaryDirectory() as runtime:
    env={k:v for k,v in os.environ.items() if not k.startswith('MILAD_')}
    env.update(HOST='127.0.0.1',PORT='3970',NODE_ENV='production',MILAD_V7_MODE='private',
               MILAD_OWNER_TOKEN=secrets.token_hex(24),MILAD_RUNTIME_DIR=runtime,
               MILAD_LOOPBACK_ONLY='1',MILAD_MANAGED='1')
    start=time.monotonic()
    host=subprocess.Popen(['node','server/index.js'],stdin=subprocess.PIPE,env=env,cwd=os.environ['KIT_DIR'])
    try:
        for i in range(120):
            assert host.poll() is None
            try:
                with urllib.request.urlopen('http://127.0.0.1:3970/api/v1/health',timeout=.5) as r:
                    assert json.load(r)['ok']
                break
            except OSError:time.sleep(.02)
        else:raise RuntimeError('No healthy listener')
        health=time.monotonic()
        duplicate=subprocess.run(['node','server/index.js'],stdin=subprocess.DEVNULL,env=env,cwd=os.environ['KIT_DIR'],capture_output=True,timeout=10)
        assert duplicate.returncode and b'EADDRINUSE' in duplicate.stderr
    finally:
        stop=time.monotonic()
        host.communicate(b'stop\n',timeout=10)
    assert host.returncode==0
    usage=resource.getrusage(resource.RUSAGE_CHILDREN)
    result=dict(platform='Linux',node=subprocess.check_output(['node','-v'],text=True).strip(),
                startup_ms=round((health-start)*1000),stop_ms=round((time.monotonic()-stop)*1000),
                both_processes_cpu_sec=round(usage.ru_utime+usage.ru_stime,3),
                peak_child_rss_kib=usage.ru_maxrss,duplicate='EADDRINUSE')
    print(result)
    (output_dir()/'host-resources.json').write_text(json.dumps(result,indent=2))
