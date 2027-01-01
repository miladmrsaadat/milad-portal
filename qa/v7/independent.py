"""Exercise both packaged local origins. Uses a new temporary private portal."""
import json,os,secrets,shutil,subprocess,tempfile,time,urllib.request,uuid
from pathlib import Path
from playwright.sync_api import sync_playwright
from common import output_dir
out=output_dir()
portal='http://127.0.0.1:3970/'
studio='http://localhost:3971/'
env={k:v for k,v in os.environ.items() if not k.startswith('MILAD_')}
env.update(HOST='127.0.0.1',PORT='3970',NODE_ENV='production',MILAD_V7_MODE='private',
           MILAD_LOOPBACK_ONLY='1',MILAD_MANAGED='1',MILAD_OWNER_TOKEN=secrets.token_hex(24))
def await_cipher(page):
    return page.evaluate("""()=>new Promise((resolve,reject)=>{
       const open=indexedDB.open('milad-command-rc')
       open.onsuccess=()=>{
         const read=open.result.transaction('outbox').objectStore('outbox').getAll()
         read.onsuccess=()=>resolve(read.result.length===1 && read.result[0].data instanceof ArrayBuffer)
         read.onerror=reject
       }
    })""")
def start():
    p=subprocess.Popen(['node','server/index.js'],env=env,cwd=os.getenv('KIT_DIR','.'),stdin=subprocess.PIPE)
    for _ in range(100):
        assert p.poll() is None
        try:
            urllib.request.urlopen(portal+'api/v1/health',timeout=1).close()
            return p
        except OSError:time.sleep(.05)
    raise RuntimeError('startup failed')
def stop(p):
    p.communicate(b'stop\n',timeout=12)
    assert p.returncode==0
with tempfile.TemporaryDirectory() as runtime,sync_playwright() as pw:
    env['MILAD_RUNTIME_DIR']=runtime
    proc=start()
    try:
        browser=pw.chromium.launch(executable_path=shutil.which('chromium'))
        auth=browser.new_page()
        def login():
            auth.goto(portal)
            auth.fill('#key',env['MILAD_OWNER_TOKEN'])
            auth.click('form button')
            auth.wait_for_selector('.panel-launch',timeout=7000)
        auth.route('**/*',lambda r:r.continue_() if r.request.url.startswith(portal) else r.abort())
        login()
        video={'record_video_dir':out/'video','record_video_size':{'width':1440,'height':900}} if os.getenv('QA_VIDEO') else {}
        ctx=browser.new_context(viewport=dict(width=1440,height=900),storage_state=auth.context.storage_state(),**video)
        ctx.set_default_timeout(6500)
        offline=False
        leaks=[]
        def guard(route):
            req=route.request
            if req.url.startswith(studio):
                if any(k in req.all_headers() for k in ['cookie','authorization','referer']):leaks.append('credential')
                if offline:return route.abort()
                return route.continue_()
            if req.url.startswith(portal):return route.continue_()
            route.abort()
        ctx.route('**/*',guard)
        page=ctx.new_page()
        page.goto(portal)
        page.evaluate('localStorage.partition="mother"')
        for width,height in [(1440,900),(360,800)]:
            page.set_viewport_size(dict(width=width,height=height))
            launch=page.locator('.panel-launch')
            assert launch.get_attribute('href')==studio
            with ctx.expect_page() as nextpage:launch.click()
            child=nextpage.value
            child.set_viewport_size(dict(width=width,height=height))
            child.wait_for_selector('#homePortal')
            child.wait_for_function('document.querySelector("#root").innerText.length>10')
            assert child.url==studio and child.evaluate('!opener && !document.referrer && localStorage.partition!=="mother"')
            assert not ctx.cookies(studio)
            child.evaluate('localStorage.partition="independent"')
            assert child.evaluate("innerWidth") == width
            assert child.evaluate("document.documentElement.scrollWidth<=innerWidth")
            print("Studio viewport",width,"overflow",child.evaluate("document.documentElement.scrollWidth-innerWidth"))
            child.screenshot(path=out/f'studio-isolated-{width}.png')
            child.click('#homePortal')
            child.wait_for_selector('.panel-launch')
            assert child.evaluate('localStorage.partition')=='mother' and child.url.startswith(portal)
            child.close()
            print('return + isolated storage',width,flush=True)
        assert not leaks
        offline=True
        with ctx.expect_page() as failure:page.click('.panel-launch')
        failure.value.wait_for_timeout(400)
        failure.value.close()
        page.goto(portal+'#/sara')
        page.fill('[data-register] input','آزمون یکپارچه')
        page.click('[data-register] button')
        page.wait_for_selector('#sharedProject option',state='attached')
        project=page.input_value('#sharedProject')
        page.fill('[data-create] input','گفتگوی آزمایشی')
        page.click('[data-create] button')
        page.wait_for_selector('#sharedThread option',state='attached')
        page.select_option('#sharedRoute','gemini')
        page.fill('[data-compose] textarea','تهیه فهرست صحنه‌ها')
        def lose_receipt(route):
            if route.request.method=='POST':
                response=route.fetch()
                assert response.status==201
                route.abort()
            else:route.continue_()
        page.route('**/api/v1/sara',lose_receipt)
        page.click('[data-compose] button[value=task]')
        page.wait_for_selector('[data-retry-delivery]')
        page.unroute('**/api/v1/sara',lose_receipt)
        page.reload()
        page.wait_for_selector('[data-retry-delivery]')
        page.click('[data-retry-delivery]')
        page.wait_for_selector('[data-pending]',state='hidden')
        assert len(page.request.get(portal+'api/v1/sara').json()['tasks'])==1
        print('PASS dropped receipt, encrypted browser queue, reload and exactly one task')
        page.wait_for_selector('[data-stream] a')
        page.screenshot(path=out/'shared-sara.png')
        page.get_by_text('حافظه و دستورهای پروژه · فقط مالک',exact=True).click()
        page.fill('[data-import]','یادداشت نمونه\nیادداشت نمونه\nذخیره نشود')
        page.click('[data-preview]')
        for i in (0,1):page.locator('[data-selection] input').nth(i).check()
        page.click('[data-save]')
        page.wait_for_selector('[data-memory] [data-edit]')
        assert page.locator('[data-memory] article').count()==1
        page.on('dialog',lambda d:d.accept('یادداشت ویرایش شده') if d.type=='prompt' else d.accept())
        page.click('[data-memory] [data-edit]')
        page.locator('[data-memory] article').filter(has_text='ویرایش شده').wait_for()
        page.fill('.sara-control input[type=search]','ناموجود')
        assert not page.locator('[data-memory] article').count()
        page.fill('.sara-control input[type=search]','ویرایش')
        page.click('[data-forget]')
        page.wait_for_selector('[data-memory] article',state='detached')
        page.fill('.sara-control input[type=search]','')
        for fixture in [
            {'format':'personal-assistant-memory-export-v1','entries':[
                {'memoryNamespace':'profile','text':'مبنای قدیم'},
                {'text':'رمز عبور: invalid-example'}, {'text':'منقضی','expiresAt':'2001-01-01'}]},
            {'version':1,'documents':[{'project':'test','body':'منتقل نشود'}],
             'instructions':{'enabled':True,'sections':[{'title':'قاعده','body':'پاسخ کوتاه','enabled':True}]}}]:
            page.set_input_files('[data-portable]',dict(name='memory.json',mimeType='application/json',buffer=json.dumps(fixture).encode()))
            page.locator('[data-selection] input').first.wait_for()
            count=page.locator('[data-selection] input').count()
            assert count==(1 if 'entries' in fixture else 2)
            page.locator('[data-selection] input').last.check()
            page.click('[data-save]')
            page.wait_for_selector('[data-memory] [data-undo]')
            assert page.locator('[data-memory] article').count()==1
            if 'documents' in fixture:
                assert 'دستور' in page.inner_text('[data-memory]')
                assert 'منتقل نشود' not in page.inner_text('[data-memory]')
            page.click('[data-undo]')
            page.wait_for_selector('[data-memory] article',state='detached')
        print('PASS legacy JSON and portable instructions, excluded fields, batch rollback')
        print('PASS selected memory import, edit, search, deletion')
        page.goto(portal+'#/command')
        page.wait_for_selector('.command-room')
        page.wait_for_selector('[data-stream] a')
        draft='یادداشت خصوصی ارسال نشده'
        page.fill('[data-compose] textarea',draft)
        report_calls=[]
        def drop_first_refresh(route):
            report_calls.append(route.request.method)
            if route.request.method=='GET' and report_calls.count('GET')==1:
                route.abort()
            else:
                route.continue_()
        page.route('**/api/v1/sara',drop_first_refresh)
        with page.expect_request(lambda req: req.url.endswith('/api/v1/sara') and req.method=='POST') as request:
            page.click('[data-compose] button[value=report]')
        assert 'text' not in request.value.post_data_json
        page.locator('.sara-control output').filter(has_text='ثبت قطعی انجام شد، تازه‌سازی ناموفق بود.').first.wait_for(timeout=6000)
        page.wait_for_selector('[data-file]',timeout=10000)
        page.unroute('**/api/v1/sara',drop_first_refresh)
        assert report_calls.count('POST')==1 and report_calls.count('GET')>=2
        assert page.input_value('[data-compose] textarea')==draft
        assert 'آماده' in page.locator('.sara-control output').first.inner_text()
        print('PASS report excludes and preserves drafts, automatically displays completion')
        with page.expect_download() as download:page.click('[data-file]')
        assert 'تهیه فهرست' in download.value.path().read_text()
        page.screenshot(path=out/'shared-command.png')
        page.goto(portal+'#/prompt-hub')
        page.click('.report-library > summary')
        page.wait_for_selector('[data-report-download]')
        page.fill('[data-report-query]','چیزی نیست')
        assert page.locator('[data-report-download]').count()==0
        page.fill('[data-report-query]','تهیه فهرست')
        with page.expect_download() as second:page.click('[data-report-download]')
        assert second.value.path().read_bytes()==download.value.path().read_bytes()
        page.screenshot(path=out/'report-library.png')
        print('PASS searchable library report matches task download',flush=True)
        page.set_viewport_size(dict(width=1440,height=900))
        auth.close()
        page.goto(portal+'command/index.html')
        page.wait_for_function('document.querySelector("#root").innerText.length>10')
        page.wait_for_timeout(700)
        page.screenshot(path=out/'command-app.png')
        page.wait_for_selector('#projects option',state='attached')
        page.fill('input[maxlength="180"]','ثبت پس از بستن پورتال')
        page.fill('input[list=projects]',project)
        page.set_input_files('[data-private-file]',dict(name='سند.txt',mimeType='text/plain',buffer=b'QA command file'))
        page.get_by_text('سند.txt ×',exact=True).wait_for()
        page.get_by_text('بازبینی',exact=True).click()
        page.get_by_text('ذخیره محلی',exact=True).click()
        page.get_by_text('ارسال به تسک‌های پورتال',exact=True).click()
        link=page.locator('a[href*="sara?project="]').first
        link.wait_for()
        target=link.get_attribute('href')
        page.screenshot(path=out/'command-receipt.png')
        page.reload()
        page.wait_for_selector('#projects option',state='attached')
        assert await_cipher(page)
        page.goto(portal+target.lstrip('/'))
        page.wait_for_selector('[data-capture-download]')
        assert page.input_value('#sharedProject')==project
        assert 'ثبت پس از بستن' in page.inner_text('[data-stream]')
        with page.expect_download() as grab:page.click('[data-capture-download]')
        assert grab.value.path().read_bytes()==b'QA command file'
        print('PASS Command project deep link and private attachment')
        print("Command task with portal closed. Outbox encrypted on reload.")
        ctx.close()
        auth=browser.new_page()
        stop(proc)
        proc=start()
        login()
        state=auth.request.get(portal+'api/v1/sara').json()
        print(json.dumps({k:len(state[k]) for k in ['messages','tasks','files','receipts']}))
        assert len(state['memory'])==3 and all(m['deleted'] and not m['text'] for m in state['memory'])
        assert len(state['tasks'])==2 and len(state['files'])==1
        browser.close()
        print('PASS')
    finally:
        if proc.poll() is None:stop(proc)
