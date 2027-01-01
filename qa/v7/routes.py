"""Independent synthetic fixture. No external providers, accounts or real microphones."""
import json, os, shutil, socket, subprocess, tempfile, time, urllib.request
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright
from common import output_dir

out=output_dir()
with tempfile.TemporaryDirectory() as runtime, sync_playwright() as pw:
    with socket.socket() as sock:
        sock.bind(("127.0.0.1",0))
        port=sock.getsockname()[1]
    base=f"http://127.0.0.1:{port}"
    env={k:v for k,v in os.environ.items() if not k.startswith('MILAD_')}
    env.update(HOST="127.0.0.1",PORT=str(port),NODE_ENV='development',MILAD_V7_MODE='synthetic',MILAD_RUNTIME_DIR=runtime,MILAD_SYNTHETIC_TOKEN='qa-temporary-token')
    def start():
        process=subprocess.Popen(['node','server/index.js'],env=env)
        for _ in range(60):
            try:
                urllib.request.urlopen(base+'/api/v1/health').close()
                return process
            except OSError: time.sleep(.05)
        process.terminate()
        raise RuntimeError('server')
    def api(data=None):
        headers={'Authorization':'Bearer qa-temporary-token','Content-Type':'application/json','Idempotency-Key':str(__import__('uuid').uuid4())}
        req=urllib.request.Request(base+'/api/v1/studio',data=None if data is None else json.dumps(data).encode(),headers=headers)
        return json.load(urllib.request.urlopen(req))
    proc=start()
    try:
        for i,kind in enumerate(['film','music','command']):
            api(dict(action='create',expectedRevision=i,projectId='qa_'+kind,project=dict(kind=kind,title='Test '+kind,specialtyId='music' if kind=='music' else 'tech')))
        browser=pw.chromium.launch(executable_path=shutil.which("chromium"))
        p=browser.new_page()
        p.set_default_timeout(6500)
        p.route('**/*',lambda r:r.continue_() if r.request.url.startswith(base+'/') else r.abort())
        errors=[]
        p.on('pageerror',lambda e: errors.append(str(e)))
        p.goto(base+'/#/production')
        p.wait_for_selector('#production')
        p.wait_for_timeout(500)
        tested=[]
        for lane in ['gpt','gemini']:
            for kind,module,panel in [('film','video','scenes'),('film','storyboard','storyboard'),('film','timeline','edit'),('film','subtitles','subtitles'),('film','fa_dubbing','fa_dubbing'),('music','suno_music','suno'),('command','handoff','handoff')]:
                p.click(f'#production a[href="#/{kind}?lane={lane}&module={module}"]')
                p.wait_for_selector('.lane-route')
                p.click(f'[data-folder=qa_{kind}]')
                p.wait_for_selector('.folder-modal')
                assert p.input_value('#folderVersion [name=panel]')==panel
                assert p.locator('#folderVersion [name=provider]:checked').evaluate_all('xs=>xs.map(x=>x.value)')==[lane]
                if kind=='music':
                    assert p.input_value('.song-start [name=selection]')==lane
                else:
                    p.fill('#folderVersion textarea',module+' '+lane)
                    p.click('#folderVersion button')
                    p.wait_for_selector('.folder-log article:has-text("'+module+' '+lane+'")')
                    entry=api()['entries'][-1]
                    assert entry['provider']==lane and entry['panel']==panel and entry['status']=='draft'
                tested.append([lane,module,panel])
                p.evaluate('location.hash="#/production"')
                p.wait_for_selector('#production')
        assert not errors,errors
        assert api()['revision']==15
        (out/'routes.json').write_text(json.dumps(tested))
        print('PASS',len(tested))
    finally:
        proc.terminate()
        proc.wait()
