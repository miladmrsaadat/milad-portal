"""Private Chromium. No plugin or provider network traffic is permitted."""
import os, secrets, socket, subprocess, tempfile, time, urllib.request
from playwright.sync_api import sync_playwright
from common import output_dir

out = output_dir()
with socket.socket() as sock:
    sock.bind(('127.0.0.1',0))
    port = str(sock.getsockname()[1])
base = 'http://127.0.0.1:'+port+'/'
with tempfile.TemporaryDirectory() as runtime, sync_playwright() as pw:
    token = secrets.token_hex(24)
    env = dict(PATH=os.environ['PATH'],HOME=runtime,MILAD_OWNER_TOKEN=token,
               HOST='127.0.0.1',PORT=port,MILAD_V7_MODE='private',
               NODE_ENV='production',MILAD_RUNTIME_DIR=runtime)
    proc = subprocess.Popen(['node','server/index.js'],env=env,cwd=os.getenv('KIT_DIR','.'))
    try:
        for i in range(100):
            try:
                urllib.request.urlopen(base+'api/v1/health').close()
                break
            except OSError:
                time.sleep(.1)
        browser = pw.chromium.launch(executable_path=os.getenv('CHROMIUM','/usr/bin/chromium'))
        ctx = browser.new_context(permissions=['clipboard-write','clipboard-read'],service_workers='block',reduced_motion='reduce')
        ctx.route('**/*',lambda r:r.continue_() if r.request.url.startswith(base) else r.abort())
        assert ctx.request.post(base+'api/v1/auth/login',headers={'Authorization':'Bearer '+token}).ok
        p = ctx.new_page()
        p.set_default_timeout(12000)
        errors=[]
        p.on('pageerror',lambda e: errors.append(str(e)))
        for width,height,path,project in [
            (390,844,'#/','operations'),(360,800,'#/music','m14'),(390,844,'#/film','m15'),(1080,1920,'#/ideas','research'),
            (1440,900,'#/specialty/medical','medical'),(1920,1080,'#/connections','engineering'),
            (390,844,'council.html','operations'),(360,800,'kami.html','operations'),
            (360,800,'team-chat.html','operations'),(390,844,'miladpass.html','operations')]:
            p.set_viewport_size(dict(width=width,height=height))
            p.goto(base+path,wait_until='domcontentloaded')
            p.click('.pt-trigger:visible')
            p.wait_for_function("id=>document.querySelector('#pt-project').value===id",arg=project)
            assert p.locator('#pt-tool').input_value()
            with p.expect_response('**/provider-registry/preflight') as result:
                p.click('#pt-check')
            data = result.value.json()
            assert not data['executed'] and data['connectionStatus']=='not_connected'
            p.click('#pt-copy')
            p.wait_for_function("()=>document.querySelector('#pt-state').textContent.includes('کپی شد')")
            assert p.evaluate('navigator.clipboard.readText()')==data['prompt']
            with p.expect_response('**/provider-registry/preflight') as replay:
                p.click('#pt-check')
            assert replay.value.json()==data
            p.locator('#pt-copy').wait_for()
            assert p.locator('#provider-tools').evaluate('d=>d.scrollWidth<=d.clientWidth+1')
            print(width,path,project,data['providerId'],data['correlationId'],'manual, exact clipboard, replay')
            p.locator('#provider-tools').evaluate('d=>d.scrollTop=0')
            p.screenshot(path=str(out/('tools-'+str(width)+'-'+(path.split('/')[-1] or 'home')+'.png')))
            p.keyboard.press('Escape')
            p.locator('#provider-tools').wait_for(state='hidden')
        assert not errors, errors
        browser.close()
        print('PASS private tools, no external execution')
    finally:
        proc.terminate()
        proc.wait(timeout=10)
