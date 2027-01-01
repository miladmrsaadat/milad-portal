"""Independent synthetic fixture. No external providers, accounts or real microphones."""
import json, os, shutil, socket, subprocess, tempfile, time, traceback, urllib.request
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
        headers={'Authorization':'Bearer qa-temporary-token','Content-Type':'application/json','Idempotency-Key':'fixture-start'}
        req=urllib.request.Request(base+'/api/v1/studio',data=None if data is None else json.dumps(data).encode(),headers=headers)
        return json.load(urllib.request.urlopen(req))
    proc=start()
    try:
        song={'action':'create','expectedRevision':0,'projectId':'qa_sound','project':{'title':'آزمون صدای مصنوعی','kind':'music','specialtyId':'music'}}
        assert api(song)['revision']==1 and api(song)['replayed']
        wav=runtime+'/tone.wav'
        subprocess.run(['ffmpeg','-loglevel','error','-f','lavfi','-i','sine=frequency=440:duration=14','-ac','2',wav],check=True)
        browser=pw.chromium.launch(executable_path=shutil.which("chromium"))
        p=browser.new_page(viewport={'width':1440,'height':900})
        p.set_default_timeout(15000)
        p.route('**/*',lambda r:r.continue_() if r.request.url.startswith(base+'/') else r.abort())
        errors=[]
        p.on('pageerror',lambda e: errors.append(str(e)))
        p.on('response',lambda r:print(r.status,urlparse(r.url).path,flush=True) if r.status>=400 and r.status!=401 else None)
        p.goto(base+'/#/music')
        p.locator('[data-folder=qa_sound]').first.click()
        p.set_input_files('#soundFile',wav)
        p.locator('.ab:enabled').click()
        p.wait_for_function('document.querySelector("#monitor").currentTime>.25')
        ts=[]
        for _ in range(6):
            p.locator('.ab').click()
            p.wait_for_timeout(90)
            ts.append(p.eval_on_selector('#monitor','a=>[a.currentTime,a.paused]'))
        print(ts,flush=True)
        assert all(not paused for _,paused in ts) and all(b[0]>a[0] for a,b in zip(ts,ts[1:]))
        assert p.locator('#level').evaluate('e=>e.value')>-59
        assert all('/' in x and '∞' not in x for x in p.locator('.stereo .channel output').all_inner_texts())
        def evidence(name,center):
            # Conceal the underlying private library while preserving real modal layout.
            veil=p.add_style_tag(content='body > :not(#modalRoot){visibility:hidden!important}')
            try:
                p.locator(center).evaluate('e=>e.scrollIntoView({block:"center"})')
                p.wait_for_timeout(300)
                p.locator('.folder-modal').screenshot(path=str(out/name))
            finally:
                veil.evaluate('e=>e.remove()')
        for w,h in [(1920,1080),(1080,1920),(390,844),(360,800),(1440,900)]:
            p.set_viewport_size(dict(width=w,height=h))
            evidence(f'console-{w}x{h}.png','.stereo')
            assert p.locator('.folder-modal').evaluate('e=>e.scrollWidth<=e.clientWidth+1')
            assert p.locator('.stereo').evaluate('e=>e.scrollWidth<=e.clientWidth+1')
        p.click('[data-action=master]')
        p.wait_for_function('document.querySelector("[data-action=saveAudio]").textContent.includes("WAV")')
        p.click('[data-action=saveAudio]')
        p.wait_for_selector('#masterSource option:nth-child(2)',state='attached')
        p.select_option('#masterSource',index=1)
        p.wait_for_selector('.ab:enabled')
        p.click('[data-action=measure]')
        p.wait_for_selector('#metrics p')
        assert 'Peak' in p.inner_text('#metrics')
        p.click('[data-action=reviewTasks]')
        p.wait_for_timeout(350)
        assert len(api()['tasks'])==5
        for i in range(5):
            p.fill(f'[name=score{i}]','7')
            p.fill(f'[name=evidence{i}]','synthetic fixture only')
        p.fill('[name=verdict]','نظر آزمایشی')
        evidence('scoring.png','.review table')
        p.click('.review button:not([type])')
        p.wait_for_selector('.folder-log article:has-text("نظر آزمایشی")')
        p.click('.folder-modal [data-play]')
        p.wait_for_function('document.querySelector("#libraryAudio").currentTime>.25')
        p.click('.folder-modal .loop-track')
        assert p.locator('#libraryAudio').evaluate('a=>a.loop')
        p.fill('.folder-modal .folder-note input','یادداشت تست')
        p.click('.folder-modal .folder-note button')
        p.wait_for_selector('.folder-log article:has-text("یادداشت تست")')
        p.fill('.log-search','یادداشت تست')
        assert p.locator('.folder-log article:visible').count()==1
        assert p.locator('#libraryAudio').evaluate('a=>!a.paused')
        p.click('.folder-modal [data-play]')
        p.click('.folder-log [data-cue]')
        p.wait_for_function('!document.querySelector("#libraryAudio").paused')
        p.fill('.folder-assign input[name=text]','پیگیری')
        p.select_option('.folder-assign select',value='gemini')
        p.click('.folder-assign button')
        p.wait_for_selector('.folder-modal .folder-task:has-text("پیگیری")')
        p.click('.lanes > summary')
        p.fill('.song-start textarea','یک ترانهٔ آزمایشی')
        p.select_option('[name=selection]',value='both')
        p.click('.song-start button')
        p.wait_for_selector('[data-lane=gemini] textarea')
        p.fill('[data-lane=gpt] [name=style]','independent')
        for field in ('direction','arrangement','style'):
            p.fill(f'[data-lane=gemini] [name={field}]','quiet piano')
        p.click('[data-lane=gemini] .btn--solid')
        p.wait_for_selector('[data-lane=gemini] [data-action=songLyrics]:enabled')
        p.check('[data-lane=gemini] .lyric-check')
        p.click('[data-lane=gemini] [data-action=songLyrics]')
        p.select_option('[data-lane=gemini] .proposal-choice',value='1')
        p.click('[data-lane=gemini] [data-action=songDirection]')
        p.wait_for_selector('[data-lane=gemini] [data-action=songApprove]:enabled')
        p.check('[data-lane=gemini] .rights')
        p.click('[data-lane=gemini] [data-action=songApprove]')
        p.wait_for_selector('[data-lane=gemini] .stellar:enabled')
        assert p.input_value('[data-lane=gpt] [name=style]')=='independent'
        with p.expect_download() as dl:
            p.click('[data-lane=gemini] .stellar')
        assert dl.value.path().read_text().count('## ')==8
        p.locator('.lane-grid').scroll_into_view_if_needed()
        evidence('providers.png','.lane-grid')
        for width in [390,360]:
            p.set_viewport_size(dict(width=width,height=800))
            p.click('[data-tab=gpt]')
            assert p.input_value('[data-lane=gpt] [name=style]')=='independent'
            p.click('[data-tab=gemini]')
            assert p.locator('.folder-modal').evaluate('e=>e.scrollWidth<=e.clientWidth+1')
        p.set_viewport_size(dict(width=1440,height=900))
        p.select_option('#masterSource',index=1)
        p.wait_for_selector('.ab:enabled')
        p.click('[data-action=chooseAudio]')
        p.wait_for_function('document.querySelector("#masterSource").value===""')
        assert api()['projects'][0]['selectedLocalAudioId']==api()['audio'][0]['id']
        p.goto(base+'/#/film')
        p.fill('.new-folder input','آزمون ویدئو')
        p.click('.new-folder button')
        movie=runtime+'/source.mp4'
        subprocess.run(['ffmpeg','-loglevel','error','-f','lavfi','-i','testsrc2=s=320x480:r=24:d=8','-threads','2',movie],check=True)
        p.click('.rushes summary')
        for count,role in enumerate(['reference','production'],1):
            p.set_input_files('.film-upload [name=movie]',movie)
            p.select_option('.film-upload select',value=role)
            p.fill('.film-upload [name=start]','0.5')
            p.fill('.film-upload [name=end]','7.5')
            p.check('.film-upload [name=rights]')
            p.click('.film-upload button')
            p.wait_for_function('n=>document.querySelectorAll(".rush-list img").length===n',arg=count*6,timeout=30000)
            assert p.locator('[name=clip] option').count()==count
        assert p.locator('.rush-list img').first.evaluate('e=>e.decode().then(()=>e.naturalWidth>0)')
        for w,h in [(1920,1080),(1080,1920),(390,844),(360,800),(1440,900)]:
            p.set_viewport_size(dict(width=w,height=h))
            evidence(f'film-source-{w}x{h}.png','.rush-list article:first-child')
            assert p.locator('.folder-modal').evaluate('e=>e.scrollWidth<=e.clientWidth+1')
        p.select_option('.scene-form select[name=clip]',index=1)
        p.fill('.scene-form input[name=title]','شب و آسمان')
        p.fill('.scene-form input[name=caption]','صحنهٔ نخست')
        p.select_option('.film-track select',index=1)
        p.check('[name=useRights]')
        voice=runtime+'/voice.wav'
        subprocess.run(['ffmpeg','-loglevel','error','-f','lavfi','-i','sine=frequency=510:duration=2',voice],check=True)
        p.click('.film-voices summary')
        p.set_input_files('.voice-upload input[type=file]',voice)
        p.check('.voice-upload [name=storageRights]')
        p.click('.voice-upload button')
        p.locator('.voice-upload output').filter(has_text='فایل مجاز ثبت شد').wait_for()
        p.click('[data-action=voice]')
        p.fill('.voice-track-list [name=speaker]','گویندهٔ آزمایشی')
        p.select_option('.voice-track-list select',index=1)
        p.fill('.voice-track-list [name=start]','1.25')
        p.fill('.voice-track-list [name=end]','2.75')
        p.check('.voice-track-list [name=rights]')
        p.click('.scene-form .btn--solid')
        assert p.input_value('.voice-track-list [name=start]')=='1.25'

        p.click('.film-actions .stellar')
        p.locator('[data-film]').first.click(timeout=30000)
        p.wait_for_function('document.querySelector(".film-editor video").currentTime>0.1')
        p.locator('.film-editor video').screenshot(path=str(out/'film.png'))
        output=next(e['output'] for e in api()['entries'] if e['type']=='render')
        assert len(output['sourceHashes'])==1
        assert output['audio'] and output['soundtrackHash']==api()['audio'][0]['sourceSha256']
        assert output['voiceHashes'] == [api()['audio'][1]['sourceSha256']]
        with p.expect_download() as dl:
            p.click('.film-editor a[download]')
        import hashlib
        mp4=dl.value.path().read_bytes()
        assert hashlib.sha256(mp4).hexdigest()==output['files']['movie.mp4']
        (out/'studio-soundtrack.mp4').write_bytes(mp4)
        assert not errors,errors
        browser.close()
        proc.terminate();proc.wait()
        # Restore the actual generated WAV, film, registry and receipts into an empty location.
        key=os.urandom(32).hex().encode()
        with tempfile.TemporaryDirectory() as work:
            for command in [['backup',runtime,work+'/sealed'],['verify',work+'/sealed'],['restore',work+'/sealed',work+'/copy']]:
                subprocess.run(['node','server/snapshot.js',*command],input=key,check=True)
            env['MILAD_RUNTIME_DIR']=work+'/copy'
            proc=start()
            data=api()
            asset=data['audio'][0]
            job=next(e for e in data['entries'] if e['type']=='render')
            for path,digest in [('music/audio/assets/'+asset['id']+'/content',asset['sourceSha256']),('studio/film/'+job['id']+'/movie.mp4',output['files']['movie.mp4'])]:
                req=urllib.request.Request(base+'/api/v1/'+path,headers={'Authorization':'Bearer qa-temporary-token'})
                assert hashlib.sha256(urllib.request.urlopen(req).read()).hexdigest()==digest
            proc.terminate();proc.wait()
        assert len(data['tasks'])==6 and all(t['watchers']==['sara'] for t in data['tasks'])
        assert len(data['audio'])==2 and any(x['type']=='review' for x in data['entries'])
        (out/'studio.json').write_text(json.dumps({'times':ts,'tasks':6,'restart':True,'encryptedRestore':True,'film':output,'audioSec':data['audio'][0]['durationSec']}))
        print("PASS")
    except Exception:
        traceback.print_exc()
        if 'p' in locals() and not p.is_closed():
            print(errors, p.locator('#toastRoot').inner_text(), flush=True)
            try:
                p.screenshot(path=str(out/'studio-error.png'), timeout=5000)
            except Exception:
                pass
        raise
    finally:
        proc.terminate()
        proc.wait()
