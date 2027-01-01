"""Inspect a fresh private-mode client, calendar navigation and UI reachability without sending data off-host."""

import json
import shutil
import sys
from urllib.parse import urlparse

from common import output_dir
from playwright.sync_api import sync_playwright

out = output_dir()
base = "http://127.0.0.1:4188"
with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=shutil.which("chromium"))
    results = []
    for w, h in [(1920, 1080), (1440, 900), (1080, 1920), (390, 844), (360, 800)]:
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
        ctx.route(
            "**/*",
            lambda route: (
                route.continue_()
                if urlparse(route.request.url).netloc == "127.0.0.1:4188"
                else route.abort()
            ),
        )
        p = ctx.new_page()
        p.clock.set_fixed_time("2026-03-21T09:00:00Z")
        p.goto(base + "/#/")
        p.wait_for_selector("#stage")
        p.wait_for_timeout(950)
        rec = p.evaluate("""()=>{const doc=document.documentElement;
          const items=[...document.querySelectorAll('#stage a,#stage button')].map(a=>a.getBoundingClientRect()).filter(r=>r.width>0);
          return {width:innerWidth,stageX:document.querySelector('#stage').getBoundingClientRect().x,stageControls:items.length,
            clipped:items.filter(r=>r.left< -1 || r.right>doc.clientWidth+1).length,reduced:matchMedia('(prefers-reduced-motion: reduce)').matches,
            playing:[...document.querySelectorAll('video')].filter(v=>!v.paused).length}
        }""")
        p.locator(".landing-primary").click()
        p.wait_for_selector("#dashCalendar")
        month = p.locator(".dash-cal__head strong")
        rec["months"] = [month.inner_text()]
        for _ in range(2):
            p.locator('[data-cal-nav="1"]').click()
            rec["months"].append(month.inner_text())
        rec["calendar_pass"] = len(set(rec["months"])) == 3
        rec["motion_pass"] = rec["reduced"] and not rec["playing"]
        rec["stage_pass"] = rec["stageControls"] > 0 and rec["clipped"] == 0
        print(rec, flush=True)
        results.append(rec)
        ctx.close()
    browser.close()
(out / "interaction.json").write_text(json.dumps(results, indent=2, ensure_ascii=False))
sys.exit(
    int(
        any(
            not all(r[k] for k in ("calendar_pass", "motion_pass", "stage_pass"))
            for r in results
        )
    )
)
