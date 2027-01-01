"""Exercise the unified workspace at every target size with third-party routes blocked."""
import json,shutil
from playwright.sync_api import sync_playwright
from common import output_dir
out=output_dir()
results=[]
with sync_playwright() as pw:
    b=pw.chromium.launch(executable_path=shutil.which('chromium'))
    for port in [4188,3000]:
        base=f'http://127.0.0.1:{port}/'
        p=b.new_page(reduced_motion='reduce')
        p.route('**/*',lambda r:r.continue_() if r.request.url.startswith(base) else r.abort())
        errors=[]
        p.on('pageerror',lambda e:errors.append(str(e)))
        p.goto(base+'#/')
        p.wait_for_timeout(600)
        routes=['production','registry','sara','tasks','missions','prompt-hub','tools','news','command','film','connections','analysis','toop','acceptance','stickers']
        # External launch and return are tested in independent.py on private builds.
        for page in routes:
            errors.clear()
            assert p.locator("[data-v7-nav=production]").count()==1
            p.evaluate('route=>location.hash="#/"+route',page)
            p.wait_for_timeout(300)
            if page=='registry':
                p.fill('#rgq','empty-qa-filter-123')
                p.wait_for_selector('#rgcards .empty')
                p.fill('#rgq','')
            for w,h in [(360,800),(390,844),(1080,1920),(1440,900),(1920,1080)]:
                p.set_viewport_size(dict(width=w,height=h))
                p.wait_for_timeout(60)
                report=p.evaluate("""()=>({overflow:document.documentElement.scrollWidth-innerWidth,
                    content:document.querySelector('#app').innerText.trim().length>10,
                    fallback:!!document.querySelector('.landing-page'),
                    hidden:[...document.querySelectorAll('#app button,#app a,#app select')].filter(x=>{let b=x.getBoundingClientRect();return b.width>1&&(b.right>innerWidth+2||b.left< -2)&&!x.closest('details:not([open])')}).length})""")
                results.append(dict(port=port,route=page,width=w,errors=len(errors),**report))
                if report['overflow'] or errors or report['fallback'] or report['hidden']:print(results[-1],flush=True)
                if port==3000 and w in [1440,360] and page in ['production','command','film']:
                    p.screenshot(path=out/f'{page}-demo-{w}.png',full_page=True)
        p.close()
(out/'pages.json').write_text(json.dumps(results))
assert all(x['overflow']<=1 and x['content'] and not x['fallback'] and not x['errors'] for x in results)
print('PASS',len(results))
