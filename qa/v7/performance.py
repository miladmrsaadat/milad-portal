"""Cold loopback DOM and font readiness, including automation overhead. No provider traffic."""
import json,shutil,time
from playwright.sync_api import sync_playwright
from common import output_dir

out=output_dir()
results=[]
with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path=shutil.which('chromium'))
    for width,height in [(1920,1080),(1440,900),(1080,1920),(390,844),(360,800)]:
        for route,target in [('','.landing-page'),('dashboard','.dashboard-page'),('music','.music-studio')]:
            page=browser.new_page(viewport=dict(width=width,height=height),reduced_motion='reduce')
            origin='http://127.0.0.1:3000/'
            page.route('**/*',lambda r:r.continue_() if r.request.url.startswith(origin) else r.abort())
            t=time.perf_counter()
            page.goto(origin+'#/'+route,wait_until='domcontentloaded')
            page.locator(target.strip()).first.wait_for()
            page.evaluate("document.fonts.ready.then(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r(true)))))")
            results.append(dict(width=width,height=height,route=route or 'home',visibleMs=round(1000*(time.perf_counter()-t))))
            page.close()
    browser.close()
(out/'perf.json').write_text(json.dumps(results,indent=2))
print('Local Chromium, DOM and fonts visible in ms',min(x['visibleMs'] for x in results),max(x['visibleMs'] for x in results))
