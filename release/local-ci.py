"""Run QA on disposable private data. Requires Linux and the tools in ENGINEERING-FA.md."""
import os, sys, subprocess, time, tempfile, urllib.request, json
from pathlib import Path
from contextlib import ExitStack

os.chdir(Path(__file__).resolve().parents[1])
os.umask(0o077)
out = Path(tempfile.mkdtemp(prefix='milad-qa-'))
print('Private evidence', out, flush=True)
env = {k: os.environ[k] for k in ('PATH','HOME','LANG','AXE_JS','PLAYWRIGHT_BROWSERS_PATH') if k in os.environ}
env.update(PORTAL_QA_OUTPUT=str(out), HOST='127.0.0.1', MILAD_AUDIO_LIVE_APPROVED='false')
def stop(child):
    child.terminate()
    try:
        child.wait(timeout=5)
    except subprocess.TimeoutExpired:
        child.kill()
        child.wait()

with ExitStack() as stack:
    runtime = Path(stack.enter_context(tempfile.TemporaryDirectory()))
    for port, mode, node in [(3000,'public-demo','production'), (4188,'synthetic','development')]:
        settings = dict(env, PORT=str(port), NODE_ENV=node, MILAD_V7_MODE=mode,
                        MILAD_RUNTIME_DIR=str(runtime/mode))
        if port==4188:
            settings['MILAD_SYNTHETIC_TOKEN']='local-preview'
        log=stack.enter_context((out/f'{port}.log').open('w'))
        child=subprocess.Popen(['node','server/index.js'],stdout=log,stderr=log,env=settings)
        stack.callback(stop,child)
        for _ in range(100):
            if child.poll() is not None:
                raise RuntimeError(f'Cannot start isolated server. Check {log.name}')
            if 'server listening' in Path(log.name).read_text():
                break
            time.sleep(.1)
        else:
            raise TimeoutError(mode)
        with urllib.request.urlopen(f'http://127.0.0.1:{port}/api/v1/health',timeout=5) as response:
            assert json.load(response)['ok']
    if sys.argv[1:]:
        for name in sys.argv[1:]:
            if not name.replace('-','').isalnum():
                raise ValueError(name)
            subprocess.run([sys.executable,'-B',f'qa/v7/{name}.py'],check=True,env=env)
    else:
        subprocess.run(['bash','release/verify.sh'],env=env,check=True)
