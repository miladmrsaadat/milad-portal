"""Reproduce task creation and Sara referral across two clients on a throwaway registry."""

import json
import os
import secrets
import shutil
import subprocess
import sys
import tempfile
from urllib.parse import urlparse
from urllib.request import Request, urlopen

from common import output_dir
from playwright.sync_api import sync_playwright

root = output_dir()
with tempfile.TemporaryDirectory() as runtime, sync_playwright() as pw:
    token = secrets.token_urlsafe(24)
    env = {
        "PATH": os.environ["PATH"],
        "PORT": "0",
        "HOST": "127.0.0.1",
        "NODE_ENV": "development",
        "MILAD_V7_MODE": "synthetic",
        "MILAD_RUNTIME_DIR": runtime,
        "MILAD_SYNTHETIC_TOKEN": token,
    }
    proc = subprocess.Popen(
        [
            "node",
            "-e",
            """const s=require('./server/index.js').start(); s.on('listening',()=>console.log('bound',s.address().port))""",
        ],
        env=env,
        stdout=subprocess.PIPE,
        text=True,
    )
    try:
        port = next(l.split()[1] for l in proc.stdout if l.startswith("bound "))
        base = "http://127.0.0.1:" + port

        def server():
            with urlopen(
                Request(
                    base + "/api/v1/tasks", headers={"authorization": "Bearer " + token}
                ),
                timeout=3,
            ) as r:
                return json.load(r)["tasks"]

        def state(p):
            return p.evaluate(
                """()=>{const s=JSON.parse(localStorage.getItem('msp_v6_state_v1'));return s.tasks.filter(t=>t.title.startsWith('V7-QA-')).map(t=>[t.title,t.syncState,t.status,!!t.remote,(s.taskOutbox||[]).includes(t.id)])}"""
            )

        def submit(p, i):
            p.fill("#qTitle", "V7-QA-" + i)
            p.click("#quickForm [type=submit]")
            p.locator(".qtask").filter(has_text="V7-QA-" + i).first.wait_for()
            p.wait_for_timeout(350)

        def refer(p, i):
            p.locator(".qtask").filter(has_text="V7-QA-" + i).first.locator(
                "button[data-refer]"
            ).click()
            p.wait_for_timeout(450)

        browser = pw.chromium.launch(executable_path=shutil.which("chromium"))
        exceptions = []

        def client():
            ctx = browser.new_context(reduced_motion="reduce", service_workers="block")
            ctx.route(
                "**/*",
                lambda r: (
                    r.continue_()
                    if urlparse(r.request.url).netloc == "127.0.0.1:" + port
                    else r.abort()
                ),
            )
            p = ctx.new_page()
            debug = ctx.new_cdp_session(p)
            debug.send("Debugger.enable")

            def paused(event):
                try:
                    data = event.get("data", {})
                    frames = event.get("callFrames", [])
                    if any(f["functionName"] == "syncServerTasks" for f in frames):
                        exceptions.append(
                            {
                                "type": data.get("className"),
                                "message": data.get("description", "").splitlines()[:1],
                                "line": frames[0]["location"]["lineNumber"] + 1,
                            }
                        )
                finally:
                    debug.send("Debugger.resume")

            debug.on("Debugger.paused", paused)
            debug.send("Debugger.setPauseOnExceptions", {"state": "all"})
            p.set_default_timeout(7000)
            p.goto(base + "/#/dashboard")
            p.wait_for_selector("#qTitle")
            p.wait_for_timeout(750)
            return p

        a = client()
        assert server() == []
        submit(a, "online")
        refer(a, "online")
        assert any(
            t["title"] == "V7-QA-online" and t["responsibleAgent"] == "sara"
            for t in server()
        )
        a.context.set_offline(True)
        submit(a, "deferred")
        submit(a, "refer-offline")
        refer(a, "refer-offline")
        offline = state(a)
        assert len(server()) == 1
        a.context.set_offline(False)
        a.wait_for_timeout(2000)
        after = state(a)
        a.reload()
        a.wait_for_timeout(1500)
        final = state(a)
        b = client()
        second = state(b)
        remote = [
            (t["title"], t["status"], t.get("responsibleAgent")) for t in server()
        ]
        expected = [
            ("V7-QA-online", "referred", "sara"),
            ("V7-QA-deferred", "draft", None),
            ("V7-QA-refer-offline", "referred", "sara"),
        ]
        checks = {
            t: remote.count((t, s, who)) == 1
            and sum(r[0] == t and r[2] == s for r in second) == 1
            for t, s, who in expected
        }
        results = {
            "offline": offline,
            "after_online": after,
            "reloaded": final,
            "second_client": second,
            "server": remote,
            "checks": checks,
            "exceptions": exceptions,
        }
        (root / "offline.json").write_text(json.dumps(results, indent=2))
        print(results)
        browser.close()
        sys.exit(int(not all(checks.values())))
    finally:
        proc.terminate()
        proc.wait(timeout=5)
