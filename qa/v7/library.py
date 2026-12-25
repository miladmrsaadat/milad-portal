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
        api(dict(action='create',expectedRevision=0,projectId='qa_hub',project=dict(kind='prompt',title='Local catalog',specialtyId='tech')))
        browser=pw.chromium.launch(executable_path=shutil.which("chromium"),args=["--use-fake-device-for-media-stream","--use-fake-ui-for-media-stream"])
        p=browser.new_page(viewport=dict(width=1280,height=1600))
        p.set_default_timeout(6000)
        p.route('**/*',lambda r:r.continue_() if r.request.url.startswith(base+'/') else r.abort())
        errors=[]
        p.on('pageerror',lambda e:errors.append(str(e)))
        p.goto(base+'/#/prompt-hub')
        p.click('[data-folder=qa_hub]')
        form=p.locator('.catalog-form')
        p.on('response',lambda r: print(r.status,r.url,r.text()[:90]) if r.status>=400 and r.request.method=='POST' else None)
        form.screenshot(path=str(out/'library-form-after.png'))
        form.locator('[name=kind]').select_option('references')
        video=runtime+'/sample.mp4'
        image=runtime+'/sample.png'
        for file in [video,image]:
            subprocess.run(['ffmpeg','-v','error','-f','lavfi','-i','testsrc2=size=240x160:duration=2','-threads','1',*(['-frames:v','1'] if file==image else []),file],check=True)
        form.locator('[type=file]').set_input_files([video,image])
        for k,val in dict(title='حرکت نور',source='https://www.pinterest.com/pin/123/',tags='شب، پرتره، شب',description='نمونهٔ تصویری').items():
            form.locator('[name='+k+']').fill(val)
        form.locator('[name=priority]').select_option('urgent')
        form.locator('[name=topic]').select_option('video')
        form.locator('[type=checkbox]').check()
        form.locator('button').click()
        p.wait_for_selector('[data-revision]',state='attached')
        db=api()
        v=db['entries'][-1]
        assert v['tags']==['شب','پرتره'] and len(v['mediaIds'])==2 and not v['text']
        def reject(**kw):
            try:
                api(dict(projectId='qa_hub',expectedRevision=api()['revision'],**kw))
                raise AssertionError('accepted invalid input')
            except urllib.error.HTTPError as e:
                assert e.code in (403,409,422)
        reject(action='catalogRefer',catalogId=v['id'],hash=v['hash'],provider='gpt')
        reject(action='prompt',title='bad',source='local',kind='prompts',rights=True,revision='1',license='test',mediaIds=['bogus'],text='')
        try:
            urllib.request.urlopen(base+'/api/v1/studio/library/'+v['mediaIds'][0])
            raise AssertionError('unprotected media')
        except urllib.error.HTTPError as e:
            assert e.code in (401,403)
        p.reload()
        p.wait_for_selector('.catalog-matches article')
        p.fill('.catalog-filters input','پرتره')
        p.select_option('.catalog-filters [name=priority]','normal')
        assert not p.locator('.catalog-matches article').count()
        p.select_option('.catalog-filters [name=priority]','urgent')
        p.locator('.catalog-browser').screenshot(path=str(out/'library-results.png'))
        p.click('.catalog-matches [data-manager]')
        p.click('[data-action=review]')
        p.wait_for_selector('[data-lib=refer]')
        p.click('[data-media]')
        p.wait_for_function("document.querySelector('.library-flow video')?.duration>0")
        p.select_option('[data-provider]','gpt')
        def click(k):
            p.click('[data-lib='+k+']')
        click('refer')
        p.wait_for_selector('[data-lib=file]')
        db=api()
        assert len(db['tasks'])==1 and db['tasks'][0]['responsibleAgent']=='sara'
        assert v['source'] in db['entries'][-2]['markdown'] and v['mediaIds'][0] in db['entries'][-2]['markdown']
        reject(action='catalogRefer',catalogId=v['id'],hash=v['hash'],provider='gemini')
        reject(action='catalogAssign',catalogId=v['id'],hash=v['hash'],provider='gemini',category='music',text='premature')
        def answer(text):
            click('approve')
            p.fill('[data-version] textarea',text)
            click('import')
            p.wait_for_selector('[data-lib=confirm]')
            if text=='analysis':assert len(api()['projects'])==1
            click('confirm')
            p.wait_for_selector('[data-lib=confirm]',state='detached')
        answer('analysis')
        assert api()['projects'][-1]['progress']==25
        click('voice')
        p.wait_for_selector('[data-lib=voice]:text("توقف")')
        p.wait_for_timeout(850)
        click('voice')
        p.wait_for_selector('.lib-copy [data-media]')
        p.fill('[data-note]','راهنمایی')
        click('ask')
        answer('discussion')
        p.select_option('[data-provider]','gemini')
        p.select_option('[data-group]','graphic')
        p.fill('[data-note]','پوستر')
        click('assign')
        answer('execution')
        click('check')
        answer('supervision')
        db=api()
        assert [x['report'] for x in db['entries'] if x.get('report')]==['analysis','discussion','execution','supervision']
        assert db['tasks'][-1]['category']=='graphic' and db['tasks'][-1]['watchers']==['sara']
        assert len(db['tasks'][0]['reportIds'])==3 and len(db['tasks'][1]['reportIds'])==1
        proc.terminate();proc.wait();proc=start()
        p.goto(base+'/#/')
        p.reload()
        p.wait_for_selector('.library-board')
        for w,h in [(1440,900),(1920,1080),(1080,1920),(390,844),(360,800)]:
            p.set_viewport_size(dict(width=w,height=h))
            assert p.locator('.library-board').evaluate('e=>e.scrollWidth<=e.clientWidth+1')
            if w in (1440,390):p.locator('.library-board').screenshot(path=str(out/f'library-{w}.png'))
        p.click('.library-board a[href*="item="]')
        p.wait_for_selector('[data-stage=supervision]')
        for w,h in [(1440,900),(1920,1080),(1080,1920),(390,844),(360,800)]:
            p.set_viewport_size(dict(width=w,height=h))
            assert p.locator('.library-flow').evaluate('e=>e.scrollWidth<=e.clientWidth+1'),w
        for route,count,expected,absent in [('sara',3,'supervision','execution'),('specialty/graphic',1,'execution','supervision')]:
            p.goto(base+'/#/'+route)
            reports=p.locator('.library-board .library-reports')
            reports.locator('summary').click()
            assert reports.locator('section').count()==count
            assert expected in reports.inner_text() and absent not in reports.inner_text()
        assert not errors,errors
        print('PASS')
    finally:
        proc.terminate()
