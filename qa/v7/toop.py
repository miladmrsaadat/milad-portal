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
        import zipfile, hashlib
        from pathlib import Path
        p.set_viewport_size(dict(width=360,height=800))
        p.goto(base+'/#/toop')
        p.fill('.new-folder input','صندوق آزمون')
        p.click('.new-folder button')
        ball=p.locator('.toop-ball')
        ball.tap()
        p.context.set_offline(True)
        sheet=p.locator('.toop-sheet')
        sheet.locator('[name=title]').fill('تسک آفلاین')
        sheet.locator('details summary').click()
        sheet.locator('[name=link]').fill('https://example.org/ref')
        sheet.locator('[name=memo]').fill('یادداشت')
        sheet.locator('[name=due]').fill('2027-01-21')
        assert '۱۴۰۵' in sheet.locator('[data-shamsi]').inner_text()
        sheet.locator('[name=priority]').select_option('urgent')
        sheet.locator('[name=agent]').select_option('gemini')
        sheet.locator('[name=files]').set_input_files(dict(name='آزمون.txt',mimeType='text/plain',buffer=b'QA'))
        sheet.locator('button.btn--solid').click()
        sheet.locator('output').filter(has_text='تسک آفلاین').wait_for()
        with p.expect_download() as grab:
            sheet.locator('[data-action=zip]').tap()
        path=Path(runtime)/'qa.zip'
        grab.value.save_as(path)
        with zipfile.ZipFile(path) as z:
            assert z.testzip() is None
            data=json.loads(z.read('capture.json'))
            assert data['items'][0]['attachments'][0]['sha256']==hashlib.sha256(b'QA').hexdigest()
        sheet.locator('[data-action=send]').tap()
        sheet.locator('output').filter(has_text='تأیید نشد').wait_for()
        p.screenshot(path=out/'toop-offline.png')
        p.context.set_offline(False)
        p.reload()
        p.locator('[data-folder="'+data['projectId']+'"]').first.click()
        ball.tap()
        assert 'تسک آفلاین' in sheet.locator('output').inner_text()
        sheet.locator('[data-action=send]').tap()
        sheet.locator('output').filter(has_text='ثبت تأیید شد').wait_for()
        sheet.locator('[data-action=fold]').tap()
        file=p.locator('.adapters input[type=file]')
        bad=bytearray(path.read_bytes())
        bad[48]^=1
        file.set_input_files(dict(name='broken.zip',mimeType='application/zip',buffer=bytes(bad)))
        p.get_by_text('بستهٔ توپ معتبر نیست',exact=False).first.wait_for()
        assert p.locator('.adapters [data-action=apply]').is_disabled()
        file.set_input_files(str(path))
        p.locator('.batch-summary').filter(has_text='۱ تکراری').wait_for()
        req=urllib.request.Request(base+'/api/v1/studio',headers={'Authorization':'Bearer qa-temporary-token'})
        tasks=json.load(urllib.request.urlopen(req))['tasks']
        assert len(tasks)==1 and tasks[0]['responsibleAgent']=='gemini' and tasks[0]['watchers']==['sara']
        assert tasks[0]['priority']=='urgent' and tasks[0]['notes']=='یادداشت\nhttps://example.org/ref'
        assert tasks[0]['dueDate']=='2027-01-21'
        p.goto(base+'/#/sara')
        p.fill('#saraQueue input','وجود ندارد')
        assert p.locator('.sara-results a').count()==0
        p.fill('#saraQueue input','آفلاین')
        p.select_option('#saraQueue select',value=data['projectId'])
        assert p.locator('.sara-results a').count()==1
        p.fill('.new-folder input','گفتگوی آزمایشی')
        p.click('.new-folder button')
        p.wait_for_selector('.voice-check')
        assert p.locator('#folderVersion [name=text]').is_visible()
        # Real inbox controls against the same registry. Discard a committed HTTP
        # response, then simulate an independent interruption between registry
        # commit and inbox persistence, with a host restart before recovery.
        p.set_viewport_size(dict(width=1440,height=900))
        p.goto(base+'/#/toop')
        inbox=p.locator('.tb')
        target='لینک آزمون رجیستری'
        inbox.locator('#tbText').fill(target+'\nhttps://example.org/inbox')
        inbox.get_by_role('button',name='بده به توپ').click()
        item=inbox.locator('.tb-row')
        item.get_by_role('button',name='جزئیات',exact=True).click()
        conversion='**/api/v1/toop-box/item/*/convert'
        dropped=[]
        def lose_response(route):
            response=route.fetch()
            assert response.status==201
            dropped.append(response.json())
            route.abort('connectionreset')
        p.route(conversion,lose_response,times=1)
        item.get_by_role('button',name='تبدیل به پروژه',exact=True).click()
        p.get_by_text('همین تبدیل را دوباره بزنید.',exact=False).last.wait_for()
        assert len(dropped)==1
        project_id=dropped[0]['project']['id']
        item.get_by_role('button',name='تبدیل به پروژه',exact=True).click()
        item.get_by_role('link',name='مشاهدهٔ پروژه').wait_for()
        assert item.get_by_role('link',name='مشاهدهٔ پروژه').get_attribute('href').endswith(project_id)
        item.get_by_role('button',name='کپی رسید پروژه').wait_for()

        index_temp=Path(runtime)/'toop-box/items.json.tmp'
        index_temp.mkdir()
        with p.expect_response(lambda r:r.url.endswith('/convert') and r.status==500):
            item.get_by_role('button',name='تبدیل به تسک',exact=True).click()
        p.get_by_text('همین تبدیل را دوباره بزنید.',exact=False).last.wait_for()
        req=urllib.request.Request(base+'/api/v1/tasks',headers={'Authorization':'Bearer qa-temporary-token'})
        tasks=json.load(urllib.request.urlopen(req))['tasks']
        committed=[t for t in tasks if t['projectId']==project_id]
        assert len(committed)==1,committed
        index_temp.rmdir()
        proc.terminate()
        proc.wait()
        proc=start()
        with p.expect_response(lambda r:r.url.endswith('/convert') and r.status==200) as recovered:
            item.get_by_role('button',name='تبدیل به تسک',exact=True).dblclick()
        receipt=recovered.value.json()
        assert receipt['task']['id']==committed[0]['id'] and receipt['receipt']['id']
        item.get_by_role('link',name='مشاهدهٔ تسک').wait_for()
        assert item.get_by_role('link',name='مشاهدهٔ تسک').get_attribute('href').endswith(committed[0]['id'])
        assert len([t for t in json.load(urllib.request.urlopen(req))['tasks'] if t['projectId']==project_id])==1
        task_id=committed[0]['id']
        p.goto(base+'/#/command?project='+project_id)
        shared=p.locator('[data-project-tasks]')
        shared.get_by_role('link',name=target).wait_for()
        assert p.input_value('#sharedProject')==project_id
        p.goto(base+'/#/sara?project='+project_id+'&task='+task_id)
        shared.get_by_role('link',name=target).wait_for()
        p.fill('[data-create] input','گفتگوی تبدیل توپ')
        p.click('[data-create] button')
        p.wait_for_selector('#sharedThread option',state='attached')
        shared.get_by_role('button',name='ویرایش عنوان',exact=True).click()
        p.fill('#saraTaskTitle','عنوان بازیابی‌شدهٔ توپ')
        p.click('#saraTaskEdit button')
        shared.get_by_role('link',name='عنوان بازیابی‌شدهٔ توپ').wait_for()
        p.click('[data-compose] button[value=report]')
        with p.expect_download() as downloaded:
            p.locator('[data-file]').first.click()
        assert 'عنوان بازیابی‌شدهٔ توپ' in downloaded.value.path().read_text()
        assert not errors,errors
        print('PASS')
    finally:
        proc.terminate()
        proc.wait()
