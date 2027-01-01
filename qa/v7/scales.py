"""Desktop Chromium scale simulation. Not Windows DPI, device or install evidence."""
import json,shutil,time
from playwright.sync_api import sync_playwright
from common import output_dir

url='http://127.0.0.1:4188/'
out=output_dir()
results=[]
with sync_playwright() as pw:
    b=pw.chromium.launch(executable_path=shutil.which('chromium'))
    for scale in [1,1.25,1.5]:
        p=b.new_page(device_scale_factor=scale,viewport={'width':1440,'height':900},
                     locale='fa-IR',has_touch=True,reduced_motion='reduce')
        p.route('**/*',lambda r:r.continue_() if r.request.url.startswith(url) else r.abort())
        errors=[]
        p.on('pageerror',lambda e:errors.append(type(e).__name__))
        t=time.monotonic()
        p.goto(url)
        p.wait_for_selector('.landing-page')
        p.evaluate('document.fonts.ready')
        ms=round(1000*(time.monotonic()-t))
        for route,target in [('','a.panel-launch'),('sara','#sharedProject'),('command','#sharedProject'),('prompt-hub','.report-library > summary')]:
            p.evaluate('route=>location.hash="#/"+route',route)
            p.wait_for_function('r=>location.hash==="#/"+r',arg=route)
            p.wait_for_selector(target)
            for w,h in [(1920,1080),(1440,900),(1080,1920),(390,844),(360,800)]:
                p.set_viewport_size(dict(width=w,height=h))
                p.locator(target).focus()
                r=p.evaluate("""()=>({dpr:devicePixelRatio,overflow:document.documentElement.scrollWidth-innerWidth,
                    focused:document.activeElement.matches(':focus'),rtl:document.documentElement.dir==='rtl'})""")
                assert r['dpr']==scale and r['overflow']<=1 and r['focused'] and r['rtl'],(w,h,route,r)
                results.append(dict(route=route or 'home',width=w,height=h,homeLoadMs=ms,**r))
            if route=='prompt-hub':
                p.locator(target).tap()
                p.wait_for_selector('[data-report-query]')
            p.keyboard.press('Tab')
            assert p.evaluate('document.activeElement!==document.body')
        assert not errors,errors
        p.close()
    b.close()
(out/'scales.json').write_text(json.dumps(results,indent=2))
print('PASS simulated Chromium scale/RTL/focus/touch',len(results))
