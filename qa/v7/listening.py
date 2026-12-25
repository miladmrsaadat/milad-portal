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
        song={'action':'create','expectedRevision':0,'projectId':'qa_sound','project':{'title':'آزمون صدای مصنوعی','kind':'music','specialtyId':'music'}}
        assert api(song)['revision']==1
        import hashlib, datetime, base64, uuid
        from pathlib import Path
        for i,art in enumerate(['folder-insert','vinyl']):
            wav=Path(runtime)/f'tone{i}.wav'
            expr=f'aevalsrc=(0.01+0.32*gte(t\\,6))*sin(2*PI*{320+100*i}*t)*sin({4+i}*t)|0.06*sin(2*PI*400*t)*cos(3*t):d=14'
            subprocess.run(['ffmpeg','-loglevel','error','-f','lavfi','-i',expr,str(wav)],check=True)
            data=wav.read_bytes()
            digest=hashlib.sha256(data).hexdigest()
            v='take_'+str(uuid.uuid4())
            headers={'Authorization':'Bearer qa-temporary-token','Content-Type':'application/octet-stream',
                'X-Audio-Storage-Consent-Sha256':digest,'Idempotency-Key':'store-'+v,'X-Project-ID':'qa_sound',
                'X-Audio-Version-ID':v,'X-Expected-Revision':str(api()['revision']),'X-Audio-Local-Consent':'yes',
                'X-Audio-Storage-Consent-At':datetime.datetime.now(datetime.timezone.utc).isoformat(timespec='milliseconds').replace('+00:00','Z'),
                'X-Audio-Storage-Consent-Project-ID':'qa_sound','X-Audio-Storage-Consent-Version-ID':v,
                'X-Audio-Storage-Consent-Filename':wav.name,'X-Audio-Storage-Consent-Size-Bytes':str(len(data)),
                'X-Audio-Filename':wav.name,'X-Audio-Mime-Type':'audio/wav'}
            asset=json.load(urllib.request.urlopen(urllib.request.Request(base+'/api/v1/music/audio/assets',data=data,headers=headers)))['asset']
            # Reject a missing asset even for a synthetic owner.
            req=urllib.request.Request(base+'/api/v1/studio/wave/absent',headers={'Authorization':'Bearer qa-temporary-token'})
            try:
                urllib.request.urlopen(req)
                raise AssertionError('missing wave accepted')
            except urllib.error.HTTPError as error:
                assert error.code==404
            sections=[dict(label=k,second=t) for k,t in zip(['Intro','Verse','Chorus','Bridge','Outro'],[0,1,3+i,8,11])]
            image=base64.b64encode(Path(f'v6/assets/public-demo/{art}.webp').read_bytes()).decode()
            cmd=dict(song,action='takeMap',expectedRevision=api()['revision'],assetId=asset['id'],hash=digest,parent=None,
                     sections=sections,artwork='data:image/webp;base64,'+image,text=['آبی • نسخهٔ اول','شب • نسخهٔ دوم'][i])
            api(cmd)
            for bad in [{},{'parent':api()['entries'][-1]['id'],'sections':sections[::-1]},{'hash':'a'*64}]:
                try:
                    api(dict(cmd,expectedRevision=api()['revision'],**bad))
                    raise AssertionError('invalid map accepted')
                except urllib.error.HTTPError as error:
                    assert error.code in [400,409,422],error.code
        browser=pw.chromium.launch(executable_path=shutil.which("chromium"))
        p=browser.new_page(viewport={'width':1440,'height':900})
        p.set_default_timeout(7000)
        p.route('**/*',lambda r:r.continue_() if r.request.url.startswith(base+'/') else r.abort())
        errors=[]
        p.on('pageerror',lambda e: errors.append(str(e)))
        p.goto(base+'/#/music')
        focus=p.locator('.listen-focus')
        card=p.locator('[data-music-card=qa_sound]')
        p.wait_for_function('document.querySelectorAll(".listen-focus canvas").length===4')
        assert focus.locator('canvas').evaluate_all('xs=>xs.every(x=>Math.max(...x.peaks)>1000)&&xs[0].maximum>Math.max(...xs[1].peaks)')
        # Both views must track the same value, including each endpoint.
        slider=card.locator('[data-manual-progress]')
        for level in (0,100,72):
            slider.evaluate("(el,value)=>{el.value=value; el.dispatchEvent(new Event('input',{bubbles:true}))}",level)
            assert card.locator('.rail.meter').get_attribute('aria-valuenow')==str(level)
            assert card.locator('.music-progress input[type=number]').input_value()==str(level)
            assert card.locator('.music-progress__track i').evaluate('el=>el.style.height')==f'{level}%'
        # Hold a single media response to capture actual loading and failure states.
        pending=[]
        pattern='**/api/v1/music/audio/assets/*/content'
        p.route(pattern,lambda r:pending.append(r))
        focus.locator('[data-at="4"]').click()
        status=focus.locator('.playback-status').filter(has_text='در حال بررسی').first
        status.wait_for()
        p.wait_for_timeout(150)
        assert len(pending)==1
        status.screenshot(path=out/'media-loading.png')
        pending[0].fulfill(status=404,content_type='application/json',body='{"error":"missing"}')
        error=focus.locator('.playback-status').filter(has_text='پخش نشد').first
        error.wait_for()
        error.screenshot(path=out/'media-unavailable.png')
        assert p.evaluate('libraryAudio.paused')
        p.unroute(pattern)
        focus.locator('[data-at="4"]').click()
        p.wait_for_function('libraryAudio.currentTime>=4 && !libraryAudio.paused')
        card.locator('[data-next]').click()
        p.wait_for_function('libraryAudio.currentTime<3 && !libraryAudio.paused')
        p.locator('.now-playing [data-at="3"]').click()
        p.wait_for_function('libraryAudio.currentTime>=3 && !libraryAudio.paused')
        card.locator('[data-play]').click()
        assert p.evaluate('libraryAudio.paused')
        p.wait_for_function('Array.from(document.querySelectorAll(".wave-shape")).filter(x=>x.querySelector(".here")).length===3')
        bridge=card.locator('[data-at="8"]')
        bridge.hover()
        here=card.locator('[aria-current=time]')
        assert here.count()==1 and here.inner_text()=='Chorus'
        assert here.evaluate("e=>getComputedStyle(e).backgroundColor")!=bridge.evaluate("e=>getComputedStyle(e).backgroundColor")
        for w,h in [(1440,900),(1920,1080),(1080,1920),(390,844),(360,800)]:
            p.set_viewport_size(dict(width=w,height=h))
            p.wait_for_timeout(240)
            assert p.locator('.now-playing').bounding_box()['height']<125
            for name,el in [('compare',focus),('sleeve',card),('dock',p.locator('.now-playing'))]:
                assert el.evaluate('e=>e.scrollWidth<=e.clientWidth+2'),(name,w,el.evaluate('e=>[e.scrollWidth,e.clientWidth]'))
                if name!='dock':
                    el.evaluate('e=>e.scrollIntoView({block:"center"})')
                el.screenshot(path=out/f'{name}-{w}x{h}.png',style='body>*:not(svg),body>*:not(svg) *{visibility:hidden!important} .'+{'compare':'listen-focus','sleeve':'music-card[data-music-card=qa_sound]','dock':'now-playing'}[name]+' *{visibility:visible!important} '+{'compare':'.listen-focus','sleeve':'[data-music-card=qa_sound]','dock':'.now-playing'}[name]+'{visibility:visible!important}')
        p.evaluate('location.hash="#/dashboard"')
        song=p.locator('#recentAudio .recent-song').first
        song.locator('[data-play]').click()
        p.wait_for_function('!libraryAudio.paused')
        song.locator('[data-next]').click()
        p.wait_for_function('libraryAudio.currentTime<3 && !libraryAudio.paused')
        song.locator('[data-play]').click()
        assert p.evaluate('libraryAudio.paused')
        assert song.locator('img').evaluate('e=>e.naturalWidth>0')
        p.evaluate('location.hash="#/music"')
        focus.wait_for()
        p.locator('.stop-deck').click()
        assert p.locator('.now-playing').is_hidden() and p.evaluate('!libraryAudio.hasAttribute("src")')
        focus.locator('.edit-parts').click()
        row=p.locator('.take-edit').first
        row.locator('summary').click()
        row.locator('[data-detect]').click()
        row.locator('.cue-values').wait_for()
        assert 'LUFS' in row.locator('.cue-values').inner_text()
        suggestion=row.locator('.proposed-cue').nth(1)
        suggestion.locator('button').first.click()
        p.wait_for_function('libraryAudio.currentTime>5 && !libraryAudio.paused')
        suggestion.locator('button').last.click()
        assert row.locator('.cue-list>div').count()==6
        row.locator('[name=title]').fill('تغییر عنوان خروجی')
        row.locator('button:not([type])').click()
        p.wait_for_function('document.querySelector(".folder-modal .take-head select").selectedOptions[0].text.includes("تغییر")')
        assert len(api()['entries'][-1]['sections'])==6
        p.reload()
        p.wait_for_selector('.listen-focus option:has-text("تغییر عنوان خروجی")',state='attached')
        assert not errors,errors
        (out/'listening.json').write_text(json.dumps(dict(stereoFiles=2,channels=4,synthetic=True,viewports=5,
            rejected=['stale revision of map','reverse order','wrong digest'],played=[4,3],titleAfterReload=True)))
        p.unroute_all(behavior='wait')
        browser.close()
        print('PASS')
    finally:
        proc.terminate()
        proc.wait()
