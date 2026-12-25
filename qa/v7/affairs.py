"""Exercise executive groups with real demo rows, one remaining slot and zero rows."""
import json, shutil
from playwright.sync_api import sync_playwright
from common import output_dir

with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path=shutil.which("chromium"))
    p=browser.new_page(reduced_motion="reduce")
    p.route("**/*", lambda r:r.continue_() if r.request.url.startswith("http://127.0.0.1:3000/") else r.abort())
    p.goto("http://127.0.0.1:3000/#/dashboard")
    p.wait_for_selector(".affairs-grid article")
    records=[]
    for w,h in [(1920,1080),(1440,900),(1080,1920),(390,844),(360,800)]:
        p.set_viewport_size(dict(width=w,height=h))
        p.wait_for_timeout(300)
        metrics=p.evaluate("""()=>{
          const cards=[...document.querySelectorAll('.affairs-grid article')];
          const bounds=cards.map(c=>c.getBoundingClientRect());
          const spread=key=>Math.max(...bounds.map(r=>r[key]))-Math.min(...bounds.map(r=>r[key]));
          return {width:innerWidth,count:cards.length,dx:spread('width'),dy:spread('height'),
            slots:cards.map(c=>c.children.length-1),projects:cards.map(c=>c.querySelectorAll('button').length),
            overflow:document.documentElement.scrollWidth-innerWidth}
        }""")
        assert metrics['count']==9 and set(metrics['slots'])=={3} and max(metrics['dx'],metrics['dy'],metrics['overflow'])<=1,metrics
        records.append(metrics)
        if w==1920:
            p.screenshot(path=str(output_dir()/'before/PREVIEW/DASHBOARD-1920x1080-FULL.png'),full_page=True)
    (output_dir()/'affairs.json').write_text(json.dumps(records))
    print(records[0])
    browser.close()
