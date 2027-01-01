"""Private loopback, disposable credentials and real Chromium storage."""
import os, secrets, shutil, socket, subprocess, tempfile, time
from pathlib import Path
from playwright.sync_api import sync_playwright
from common import output_dir

out = output_dir()
with tempfile.TemporaryDirectory() as root, sync_playwright() as pw:
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        port = sock.getsockname()[1]
    origin = f"http://127.0.0.1:{port}"
    owner, password, value = (secrets.token_urlsafe(24) for _ in range(3))
    env = dict(PATH=os.environ["PATH"], HOST="127.0.0.1", PORT=str(port),
               MILAD_OWNER_TOKEN=owner, MILAD_RUNTIME_DIR=root, NODE_ENV="production", MILAD_V7_MODE="private")
    proc = subprocess.Popen(["node","server/index.js"], env=env)
    try:
        browser = pw.chromium.launch(executable_path=shutil.which("chromium"))
        errors, requests = [], []
        def page():
            context = browser.new_context(viewport={"width":390,"height":844}, permissions=["clipboard-read","clipboard-write"])
            assert context.request.post(origin+"/api/v1/auth/login", headers={"Authorization":"Bearer "+owner}).ok
            p = context.new_page()
            p.set_default_timeout(5000)
            p.on("pageerror", lambda error: errors.append(str(error)))
            p.on("request", lambda r: requests.append(r.url + (r.post_data or "")))
            p.route("**/*",lambda route: route.continue_() if route.request.url.startswith(origin+"/") else route.abort())
            p.goto(origin+"/miladpass.html")
            p.locator("#enter:enabled").wait_for()
            return p
        p=page()
        p.fill("#password",password)
        p.fill("#repeat",password)
        p.click("#enter")
        p.locator('button[title="OpenAI"]').click()
        p.fill('[aria-label="مقدار محرمانه"]',value)
        p.click('#edit button[type="submit"]')
        p.locator('button[title="کپی"]').click()
        assert p.evaluate("navigator.clipboard.readText()")==value
        assert value not in p.content()
        p.click("#tools")
        with p.expect_download() as downloaded:
            p.get_by_text("دانلود پشتیبان رمزدار").click()
        raw = Path(downloaded.value.path()).read_bytes()
        assert value.encode() not in raw and password.encode() not in raw
        p.keyboard.press("Escape")
        # Reproduce a delayed dialog close callback after the lock cleared the desk.
        p.evaluate("""() => {
            const dialog = document.querySelector('dialog');
            const close = dialog.onclose;
            document.querySelector('#lock').click();
            if (dialog.isConnected) throw Error('desk still mounted');
            close();
        }""")
        p.locator("#enter:enabled").wait_for()
        assert not p.locator("#cards button").count()
        p.fill("#password",password+"bad")
        p.click("#enter")
        p.get_by_text("رمز اشتباه", exact=False).wait_for()
        assert not p.is_visible("#desk")
        p.close()
        p=page()
        assert p.is_visible("#import")
        p.fill("#password",password)
        p.set_input_files("#file",dict(name="fixture.json",mimeType="application/json",buffer=raw))
        p.locator('button[title="کپی"]').wait_for()
        p.evaluate("navigator.clipboard.writeText('')")
        p.locator('button[title="کپی"]').click()
        assert p.evaluate("navigator.clipboard.readText()")==value
        p.screenshot(path=out/"miladpass-restored.png")
        p.clock.install()
        p.click("#tools")
        p.select_option("#edit select","1")
        p.click('#edit button[type="submit"]')
        p.locator("dialog").wait_for(state="hidden")
        p.clock.fast_forward(61000)
        p.locator("#enter:enabled").wait_for()
        assert not p.is_visible("#desk") and not p.locator("#cards button").count()
        assert all(value not in r and password not in r for r in requests)
        assert not errors,errors
        print("PASS Chromium private synthetic vault, copy, encrypted download, manual lock, wrong password, restore in empty profile, automatic lock with browser clock, no secret in HTTP requests")
        browser.close()
    finally:
        proc.terminate()
        proc.wait(timeout=10)
