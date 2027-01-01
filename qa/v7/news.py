"""Synthetic sports ingestion in an isolated runtime. No external traffic."""
from common import output_dir
import json,shutil,os,subprocess,tempfile
from playwright.sync_api import sync_playwright
with tempfile.TemporaryDirectory() as runtime, sync_playwright() as pw:
    env={k:v for k,v in os.environ.items() if not k.startswith('MILAD_')}
    env.update(MILAD_V7_MODE='synthetic',MILAD_SYNTHETIC_TOKEN='qa-temporary',NODE_ENV='development',
               MILAD_RUNTIME_DIR=runtime,HOST='127.0.0.1',PORT='0')
    script="""
    const {rows,hosts}=require('./server/test-news-schedule');
    const app=require('./server/index');
    const db=app.emptyDb();
    require('./server/news-hub').ingest(db,rows,hosts,'2026-12-18T19:30:00Z');
    app.persistDb(db);
    const server=app.start();
    server.once('listening',()=>console.log(server.address().port));
    """
    child=subprocess.Popen(['node','-e',script],env=env,stdout=subprocess.PIPE,text=True)
    try:
        child.stdout.readline()
        base='http://127.0.0.1:'+child.stdout.readline().strip()
        browser=pw.chromium.launch(executable_path=shutil.which("chromium"))
        p=browser.new_page(reduced_motion='reduce')
        p.route('**/*',lambda r:r.continue_() if r.request.url.startswith(base+'/') else r.abort())
        p.set_default_timeout(5000)
        result=[]
        for w,h in [(1920,1080),(1440,900),(1080,1920),(390,844),(360,800)]:
            p.set_viewport_size(dict(width=w,height=h))
            p.goto(base+'/#/news')
            p.wait_for_selector('.league-switch')
            p.evaluate('document.fonts.ready')
            sizes=p.locator('.news-category').evaluate_all('els=>els.map(e=>[e.offsetWidth,e.offsetHeight])')
            assert len(sizes)==15 and all(max(col)-min(col)<=1 for col in zip(*sizes)),sizes
            p.click('[data-view=results]')
            assert p.locator('[data-list=results] time').is_visible()
            assert p.locator('.league-data a').get_attribute('href')=='https://example.org/article'
            p.click('[href="#/news/epl"]')
            p.wait_for_selector('.news-category--detail')
            assert p.locator('.league-data tbody tr').count()==4
            assert p.evaluate('document.documentElement.scrollWidth<=innerWidth+1')
            result.append(dict(width=w,card=sizes[0],categories=len(sizes)))
        (output_dir()/'news.json').write_text(json.dumps(result))
        print(result)
        browser.close()
    finally:
        child.terminate();child.wait()
