"""Measure the current portal. Local-only private screenshots remain outside the evidence archive."""

import json
import os
import shutil
import sys
from pathlib import Path
from urllib.parse import urlparse

from common import output_dir
from playwright.sync_api import sync_playwright


def loopback_only(port):
    def handle(route):
        if urlparse(route.request.url).netloc == f"127.0.0.1:{port}":
            route.continue_()
        else:
            route.abort()

    return handle


root = output_dir()
axe = Path(os.environ["AXE_JS"])
private = root / "private"
private.mkdir(exist_ok=True, mode=0o700)
out = root / "before" / "viewport"
out.mkdir(parents=True, exist_ok=True)
routes = {
    "home": ("/", ".landing-page"),
    "dashboard": ("/dashboard", ".dashboard-page"),
    "music": ("/music", ".music-studio"),
}
sizes = [(1920, 1080), (1440, 900), (1080, 1920), (390, 844), (360, 800)]
results = []
with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=shutil.which("chromium"))
    for port in [3000, 4188]:
        for w, h in sizes:
            ctx = browser.new_context(
                viewport={"width": w, "height": h},
                device_scale_factor=1,
                is_mobile=w <= 600,
                has_touch=w <= 600,
                reduced_motion="reduce",
                service_workers="block",
                timezone_id="Asia/Tehran",
                locale="fa-IR",
            )
            ctx.route("**/*", loopback_only(port))
            page = ctx.new_page()
            errors = []
            page.on(
                "pageerror", lambda e, errors=errors: errors.append(type(e).__name__)
            )
            page.goto(f"http://127.0.0.1:{port}/#/")
            for name, (route, sel) in routes.items():
                errors.clear()
                page.evaluate("hash=>location.hash=hash", "#" + route)
                page.wait_for_selector(sel)
                page.evaluate("document.fonts.ready")
                page.wait_for_timeout(450)
                page.evaluate("window.scrollTo(0,0)")
                if name == "home":
                    assert page.locator(".landing-strip .machine-key canvas").count() == 5
                key = f"{name}-{w}x{h}"
                page.screenshot(
                    path=(out if port == 3000 else private) / (key + ".png"),
                    animations="disabled",
                )
                if port==4188 and name=='home':
                    page.locator('.landing-actions').screenshot(path=root/f'entry-{w}x{h}.png',animations='disabled')
                    page.evaluate("window.scrollTo(0,0)")
                if port==3000:
                    page.screenshot(path=root/f'full-{key}.png',full_page=True,animations='disabled')
                info = page.evaluate("""() => {
                  const doc=document.documentElement;
                  const rect=s=>{const el=document.querySelector(s);if(!el)return null;
                    let {x,y,width,height}=el.getBoundingClientRect();return [x,y,width,height].map(Math.round)};
                  return {vw:innerWidth,vh:innerHeight,height:doc.scrollHeight,overflow:doc.scrollWidth-doc.clientWidth,
                    bounds:Object.fromEntries(['.landing-title','.home-quick-nav','#stage','#quickForm','.music-studio','.audio-intel','.dashboard-page'].map(s=>[s,rect(s)])),
                    videos:document.querySelectorAll('video').length,playing:[...document.querySelectorAll('video')].filter(v=>!v.paused).length}
                }""")
                rec = dict(
                    mode="demo" if port == 3000 else "private",
                    capture=key,
                    errors=errors[:],
                    **info,
                )
                if port == 3000 and w in (1440, 360):
                    if not page.evaluate("!!window.axe"):
                        page.add_script_tag(path=str(axe))
                    rec["violations"] = page.evaluate(
                        """async()=> (await axe.run(document,{runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21a','wcag21aa']}})).violations.map(v=>({rule:v.id,impact:v.impact,count:v.nodes.length,examples:v.nodes.slice(0,3).map(n=>n.target)}))"""
                    )
                results.append(rec)
                print(
                    port,
                    key,
                    info["overflow"],
                    info["height"],
                    len(errors),
                    [v["rule"] for v in rec.get("violations", [])],
                    flush=True,
                )
                (root / "visual.json").write_text(json.dumps(results, indent=2))
            ctx.close()
    browser.close()
assert len(results) == 30
sys.exit(
    int(any(r["overflow"] > 1 or r["errors"] or r.get("violations") for r in results))
)
