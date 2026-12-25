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
        browser=pw.chromium.launch(executable_path=shutil.which("chromium"))
        p=browser.new_page()
        p.set_default_timeout(6000)
        p.route('**/*',lambda r:r.continue_() if r.request.url.startswith(base+'/') else r.abort())
        errors=[]
        p.on('pageerror',lambda e:errors.append(str(e)))
        p.goto(base+'/#/prompt-hub')
        p.click('[data-folder=qa_hub]')
        form=p.locator('.catalog-form')
        form.locator('[name=title]').fill('Demo')
        form.locator('[name=revision]').fill('1')
        form.locator('[name=license]').fill('Test fixture')
        text='  version 1 <em>text</em>  '
        form.locator('[name=text]').fill(text)
        form.locator('input[type=checkbox]').check()
        form.locator('button').click()
        p.click('.adapters [data-revision] summary')
        assert p.locator('.adapters [data-revision] pre').text_content()==text
        assert not p.locator('.adapters [data-action=copy]').count()
        p.click('.adapters [data-action=review]')
        p.wait_for_selector('.adapters [data-action=copy]',state='attached')
        p.click('.adapters [data-revision] summary')
        p.click('.adapters [data-action=revise]')
        form.locator('[name=revision]').fill('2')
        form.locator('[name=text]').fill('new revision')
        form.locator('input[type=checkbox]').check()
        form.locator('button').click()
        p.wait_for_selector('.adapters details:nth-last-child(2)')
        db=api()
        assert db['entries'][-1]['parent']==next(v['id'] for v in db['entries'] if v['type']=='catalog')
        for bad in [dict(action='catalogReview',entryId=next(v['id'] for v in db['entries'] if v['type']=='catalog'),hash='x',status='reviewed',confirmed=True),
                    dict(action='prompt',kind='prompts',title='Demo',revision='1',text='collision',rights=True,license='test',source='local')]:
            try:
                api(dict(expectedRevision=db['revision'],projectId='qa_hub',**bad))
                raise AssertionError('invalid write')
            except urllib.error.HTTPError as e:
                assert e.code in (409,422)
        p.reload()
        p.wait_for_selector('.catalog-matches article')
        assert p.locator('.catalog-matches article').count()==2
        p.select_option('.catalog-filters [name=state]','yes')
        assert p.locator('.catalog-matches article').count()==1
        p.fill('.catalog-filters input','new revision')
        assert p.locator('.catalog-matches article').count()==0
        p.select_option('.catalog-filters [name=state]','no')
        for w,h in [(1440,900),(1920,1080),(1080,1920),(390,844),(360,800)]:
            p.set_viewport_size(dict(width=w,height=h))
            assert p.locator('.catalog-browser').evaluate('e=>e.scrollWidth<=e.clientWidth+1')
            assert p.evaluate('document.documentElement.scrollWidth<=innerWidth')
        with p.expect_download() as receipt:
            p.click('#v7CatalogExport')
        with open(receipt.value.path()) as stream:
            items=json.load(stream)['items']
        assert [item['reviewed'] for item in items]==[True,False] and all('text' not in item for item in items)
        p.click('.catalog-matches button')
        assert p.locator('.adapters details[open] pre').text_content()=='new revision'
        assert not errors,errors
        print('PASS')
    finally:
        proc.terminate()
        proc.wait()
