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
    proc=start()
    try:
        browser=pw.chromium.launch(executable_path=shutil.which("chromium"))
        p=browser.new_page(reduced_motion='reduce',has_touch=True)
        p.set_default_timeout(10000)
        p.route('**/*',lambda r:r.continue_() if r.request.url.startswith(base+'/') else r.abort())
        errors=[]
        p.on('pageerror',lambda e: errors.append(str(e)))
        def shoot(name,selector):
            el=p.locator(selector).first
            el.wait_for()
            for w,h in [(1920,1080),(1440,900),(1080,1920),(390,844),(360,800)]:
                p.set_viewport_size(dict(width=w,height=h))
                p.wait_for_timeout(120)
                el.scroll_into_view_if_needed()
                assert p.evaluate("document.documentElement.scrollWidth<=innerWidth+1"),(name,w)
                assert el.evaluate("e=>e.scrollWidth<=e.clientWidth+2"),(name,w,selector)
                p.screenshot(path=out/f'{name}-{w}-view.png')
                p.screenshot(path=out/f'{name}-{w}-full.png',full_page=True)
        p.goto(base+'/#/command')
        p.wait_for_selector('.command-vitals b')
        p.fill('#qTitle','آزمون کار مشترک')
        p.locator('#qTitle').press('Enter')
        p.wait_for_timeout(500)
        p.locator('#quickList .qtask').filter(has_text='آزمون کار مشترک').first.wait_for()
        shoot('command-work','.command-room')
        p.goto(base+'/#/dashboard')
        slider=p.locator('[data-trend]')
        p.wait_for_timeout(500)
        slider.press('Home')
        assert slider.input_value()=='0' and p.locator('.trend-card circle').get_attribute('cx')=='0'
        slider.press('End')
        assert p.locator('.trend-card circle').get_attribute('cx')=='290'
        for page in ['analysis','film']:
            p.goto(base+'/#/'+page)
            shoot(page+'-empty','.engineering-start')
            p.fill('.new-folder input','پروژهٔ آزمون')
            p.locator('.new-folder button').tap()
            if page=='analysis':
                p.wait_for_selector('.evidence-line button')
                assert p.locator('.evidence-line button').count()==14
                assert p.locator('.evidence-line button:disabled').count()==2
                p.locator('.evidence-line button').first.tap()
                p.fill('[name=stage0]','بررسی مجاز نمونهٔ محلی')
                assert p.locator('.evidence-line .documented').count()==1
                p.select_option('.re-form [name=mode]','build')
                assert p.locator('.evidence-line button:disabled').count()==0
                p.locator('.re-form .btn--ghost').first.click()
                p.wait_for_selector(".evidence-line .documented")
                p.wait_for_selector('.re-form details:not([open]) [name=stage0]',state='attached')
                assert p.locator('[name=stage0]').input_value()=='بررسی مجاز نمونهٔ محلی'
                shoot('analysis-work','.analysis-editor')
            else:
                p.fill('.scene-form [name=title]','قاب آغاز')
                p.locator('.edit-strip button').first.tap()
                assert p.locator('.scene-form [name=caption]').evaluate('e=>e===document.activeElement')
                for ext,cue,expected in [('srt','1\n00:00:00,000 --> 00:00:07,000\nسلام','سلام'),('vtt','WEBVTT\n\n00:00.000 --> 00:07.000\nآغاز','آغاز'),('srt','1\n00:00:00,000 --> 00:00:08,000\nرد','آغاز')]:
                    p.set_input_files('.cue-file input',dict(name='test.'+ext,mimeType='text/plain',buffer=cue.encode()))
                    p.wait_for_function("!document.querySelector('.cue-file input').disabled")
                    assert p.input_value('.scene-form [name=caption]')==expected
                assert 'تغییری' in p.inner_text('.cue-file output')
                p.set_input_files('.cue-file input',dict(name='free.vtt',mimeType='text/plain',buffer='WEBVTT\n\n00:00.500 --> 00:02.450\nآزاد'.encode()))
                p.wait_for_selector('.free-cues input')
                assert p.input_value('.free-cues input')=='0.5'
                shoot('film-work','.film-editor')
            p.keyboard.press('Escape')
        assert not errors,errors
        print('PASS')
    finally:
        proc.terminate()
        proc.wait()
