"""Fixture for the outer shell and browser boundary only, never the owner's export."""
import json, os, shutil, socket, subprocess, tempfile, time, urllib.request, threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from playwright.sync_api import sync_playwright
from common import output_dir

class Fixture(BaseHTTPRequestHandler):
    def do_GET(self):
        seen.append(dict(self.headers))
        self.send_response(200)
        self.send_header('Content-Type','text/html')
        self.end_headers()
        self.wfile.write(b'<h1>Independent test</h1><script>try{localStorage.setItem("partition","panel")}catch(e){document.body.dataset.blocked=e.name}</script>')

seen=[]
out=output_dir()
with tempfile.TemporaryDirectory() as runtime, sync_playwright() as pw, ThreadingHTTPServer(('127.0.0.1',0),Fixture) as fixture:
    threading.Thread(target=fixture.serve_forever,daemon=True).start()
    origin='http://127.0.0.1:'+str(fixture.server_port)
    sibling='http://panel.milad.test:'+str(fixture.server_port)
    browser=pw.chromium.launch(executable_path=shutil.which('chromium'),args=[
        '--no-proxy-server','--host-resolver-rules=MAP *.milad.test 127.0.0.1'])
    for target in ['', 'https://drive.google.com',origin+'/unreviewed',origin,sibling]:
        seen.clear()
        with socket.socket() as sock:
            sock.bind(('127.0.0.1',0))
            port=sock.getsockname()[1]
        base=('http://portal.milad.test:' if target==sibling else 'http://localhost:')+str(port)
        env={k:v for k,v in os.environ.items() if not k.startswith('MILAD_')}
        env.update(HOST='127.0.0.1',PORT=str(port),NODE_ENV='development',MILAD_V7_MODE='synthetic',
            MILAD_RUNTIME_DIR=runtime,MILAD_SYNTHETIC_TOKEN='qa-temporary-token',
            MILAD_PANEL_ORIGIN=target,MILAD_PANEL_STICKERS_PATH='/#/stickers',MILAD_PANEL_BUILD_SHA256='f'*64)
        proc=subprocess.Popen(['node','server/index.js'],env=env)
        try:
            for _ in range(80):
                try:
                    urllib.request.urlopen(f'http://127.0.0.1:{port}/api/v1/health').close()
                    break
                except OSError: time.sleep(.05)
            page=browser.new_page(viewport=dict(width=1440,height=900))
            page.set_default_timeout(5000)
            page.route('**/*',lambda r:r.continue_() if r.request.url.startswith((base+'/',origin+'/',sibling+'/')) else r.abort())
            page.goto(base+'/#/')
            page.evaluate('localStorage.setItem("partition","portal")')
            page.context.add_cookies([dict(name='portal_session',value='test',url=base)])
            assert not seen
            for w,h in [(1440,900),(360,800)]:
                page.set_viewport_size(dict(width=w,height=h))
                page.wait_for_selector('.panel-launch')
                assert page.evaluate('document.documentElement.scrollWidth<=innerWidth')
                if not target:
                    page.locator('.panel-launch').screenshot(path=out/f'launch-{w}.png')
            page.click('.panel-launch')
            if target in (origin,sibling):
                frame=page.frame_locator('.panel-stage iframe')
                frame.locator('h1').wait_for()
                assert all(not any(h in req for h in ['Cookie','Authorization','Referer']) for req in seen)
                assert frame.locator('h1').evaluate('()=>{try{return parent.document.title}catch(e){return e.name}}')=='SecurityError'
                storage=frame.locator('h1').evaluate('()=>document.body.dataset.blocked||localStorage.partition')
                print('child storage:',storage)
                assert storage in ('panel','SecurityError')
                if target==sibling:
                    assert storage=='panel'
                    frame.locator('h1').evaluate('()=>localStorage.setItem("siblingOnly","yes")')
                    assert page.evaluate('localStorage.getItem("siblingOnly")') is None
                assert page.evaluate('localStorage.partition')=='portal'
            else:
                page.wait_for_selector('.panel-wait')
                assert not seen and not page.locator('iframe').count()
            page.click('.independent-shell header a')
            page.wait_for_selector('.panel-launch')
            page.click('.sticker-launch')
            if target in (origin,sibling):
                frame=page.frame_locator('.panel-stage iframe')
                assert frame.locator('h1').evaluate('()=>location.hash')=='#/stickers'
                assert page.evaluate('localStorage.partition')=='portal'
            else:
                page.wait_for_selector('.panel-wait')
                assert not page.locator('iframe').count()
            page.close()
        finally:
            proc.terminate()
            proc.wait()
    fixture.shutdown()
    print('PASS',len(seen))
