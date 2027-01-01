"""Exercise private production receipts, browser routes and archive recovery with synthetic data."""
import concurrent.futures
import hashlib
import json
import os
from pathlib import Path
import shutil
import socket
import subprocess
import tempfile
import time
import urllib.error
import urllib.request

from playwright.sync_api import sync_playwright
from common import output_dir

output = output_dir()
with tempfile.TemporaryDirectory() as tmp:
    runtime = Path(tmp)
    with socket.socket() as listener:
        listener.bind(("127.0.0.1", 0))
        port = listener.getsockname()[1]
    base = f"http://127.0.0.1:{port}"
    endpoint = "/api/v1/production-outputs"
    env = {k: v for k, v in os.environ.items() if not k.startswith("MILAD_")}
    env.update(PORT=str(port), HOST="127.0.0.1", NODE_ENV="production", MILAD_V7_MODE="private",
               MILAD_RUNTIME_DIR=tmp, MILAD_OWNER_TOKEN="synthetic-outputs-owner",
               MILAD_AUTH_TOKEN="synthetic-outputs-service",
               MILAD_GOOGLE_STUDIO_FILM_URL="https://studio.example.invalid/video")

    def call(route=endpoint, *, actor="owner", body=None, headers=None):
        headers = dict(headers or {})
        if actor:
            headers["Authorization"] = f"Bearer synthetic-outputs-{actor}"
        request = urllib.request.Request(base + route, data=body, headers=headers)
        try:
            with urllib.request.urlopen(request, timeout=20) as result:
                return result.status, result.read()
        except urllib.error.HTTPError as error:
            return error.code, error.read()

    def start():
        server = subprocess.Popen(["node", "server/index.js"], env=env, stdout=subprocess.DEVNULL)
        for _ in range(100):
            try:
                if call("/api/v1/health", actor=None)[0] == 200:
                    return server
            except OSError:
                time.sleep(0.05)
        server.terminate()
        raise RuntimeError("Private portal did not start")

    def stop(server):
        server.terminate()
        server.wait(timeout=5)

    def archive(file, kind, mime_type, **overrides):
        body = file.read_bytes()
        headers = {
            "content-type": "application/octet-stream", "x-project-id": "qa_output",
            "x-library-mime": mime_type, "x-library-sha256": hashlib.sha256(body).hexdigest(),
            "x-library-rights": "confirmed", "x-library-name": file.name,
            "x-output-source": "google", "x-output-type": kind,
        }
        return call(body=body, headers={**headers, **overrides})

    def inventory():
        status, body = call()
        assert status == 200, body
        return json.loads(body)

    server = start()
    try:
        assert call(actor=None)[0] == 401
        assert call(actor="service")[0] == 403
        assert call(headers={"Origin": "https://studio.example.invalid"})[0] == 403
        assert inventory()["analytics"]["works"] == 0
        assert inventory()["googlePanels"]["film"] == "https://studio.example.invalid/video"
        assert inventory()["googlePanels"]["music"] is None
        seed = {
            "action": "create", "expectedRevision": 0, "projectId": "qa_output",
            "project": {"title": "پرونده آزمون گالری", "kind": "film", "specialtyId": "graphic"},
        }
        status, body = call("/api/v1/studio", body=json.dumps(seed).encode(),
                            headers={"content-type": "application/json", "idempotency-key": "production-test-seed"})
        assert status == 201, body
        tone = runtime / "tone.wav"
        next_tone = runtime / "tone2.wav"
        for frequency, file in [(440, tone), (480, next_tone)]:
            subprocess.run(["ffmpeg", "-v", "error", "-f", "lavfi", "-i", f"sine=f={frequency}:duration=1",
                            "-c:a", "pcm_s16le", str(file)], check=True)
        assert archive(tone, "image", "image/png")[0] == 422
        assert archive(tone, "dubbing", "audio/wav", **{"x-library-rights": "no"})[0] == 422
        assert archive(tone, "dubbing", "audio/wav", **{"x-library-sha256": "0" * 64})[0] == 422
        with concurrent.futures.ThreadPoolExecutor(2) as workers:
            first, second = workers.map(lambda _: archive(tone, "dubbing", "audio/wav"), range(2))
        assert sorted([first[0], second[0]]) == [200, 201], (first, second)
        item = json.loads(first[1])["item"]
        assert json.loads(second[1])["item"] == item
        assert len(inventory()["items"]) == 1
        file_url = endpoint + "/" + item["id"]
        assert call(file_url + "/download", actor=None)[0] == 401
        assert call(file_url + "/download", actor="service")[0] == 403
        assert call(file_url + "/download") == (200, tone.read_bytes())
        assert call(file_url + "/preview", headers={"Range": "bytes=0-19"}) == (206, tone.read_bytes()[:20])
        assert call(file_url + "/preview", headers={"Range": "bytes=-10"}) == (206, tone.read_bytes()[-10:])
        assert call(file_url + "/preview", headers={"Range": "bytes=99999999-"})[0] == 416
        status, body = archive(next_tone, "dubbing", "audio/wav", **{"x-output-parent": item["id"]})
        assert status == 201, body
        v2 = json.loads(body)["item"]
        assert v2["version"] == 2 and v2["workId"] == item["workId"]
        metrics = inventory()["analytics"]
        assert (metrics["works"], metrics["versions"], metrics["files"], metrics["stems"]) == (1, 2, 2, 0)
        assert archive(next_tone, "dubbing", "audio/wav", **{"x-output-parent": item["id"], "x-output-job": "different"})[0] == 409

        stop(server)
        server = start()
        assert json.loads(archive(tone, "dubbing", "audio/wav")[1])["item"] == item
        blob = runtime / "film-assets" / (item["checksum"] + ".blob")
        blob.write_bytes(b"damaged")
        assert call(file_url + "/preview")[0] == 409
        assert archive(tone, "dubbing", "audio/wav")[0] == 409
        blob.unlink()
        assert call(file_url + "/preview")[0] == 404
        assert inventory()["analytics"]["files"] == 1
        assert json.loads(archive(tone, "dubbing", "audio/wav")[1])["item"] == item
        assert call(file_url + "/preview")[0] == 200

        image = runtime / "cover.png"
        subprocess.run(["ffmpeg", "-v", "error", "-f", "lavfi", "-i", "color=c=teal:s=160x90",
                        "-frames:v", "1", "-threads", "1", str(image)], check=True)
        status, body = archive(image, "image", "image/png")
        assert status == 201, body
        visual = json.loads(body)["item"]
        assert (visual["width"], visual["height"]) == (160, 90)
        assert call(endpoint + "/" + visual["id"] + "/thumbnail")[1].startswith(b"\xff\xd8")

        with sync_playwright() as playwright:
            browser = playwright.chromium.launch(executable_path=shutil.which("chromium"))
            page = browser.new_page(viewport={"width": 1440, "height": 900})
            page.route("**/*", lambda request: request.continue_() if request.request.url.startswith(base + "/") else request.abort())
            errors = []
            page.on("pageerror", lambda e: errors.append(str(e)))
            page.goto(base)
            page.locator("#key").fill("synthetic-outputs-owner")
            page.get_by_role("button", name="ورود", exact=True).click()
            page.locator('a[href="#/dashboard"]').first.wait_for()
            page.goto(base + "/#/dashboard")
            page.locator('.out-portal-links a[href="#/google-studios"]').click()
            page.wait_for_selector('a[href="http://localhost:3971/"]')
            assert page.locator('a[href="https://studio.example.invalid/video"]').get_attribute("rel") == "noopener noreferrer"
            page.locator('form select[name="project"]').select_option("qa_output")
            page.wait_for_url("**project=qa_output**")
            page.locator('form select[name="type"]').select_option("dubbing")
            page.locator('form input[name="file"]').set_input_files(str(tone))
            page.locator('form input[name="rights"]').check()
            page.get_by_role("button", name="ثبت فایل و رسید").click()
            page.get_by_role("link", name="باز کردن خروجی").click()
            page.wait_for_selector(".out-card")
            assert page.locator(".out-card").count() == 1
            page.get_by_role("button", name="پیش‌نمایش", exact=True).click()
            page.wait_for_function("document.querySelector('.out-card audio')?.readyState >= 1")
            with page.expect_download() as download:
                page.get_by_role("button", name="دریافت فایل").click()
            assert Path(download.value.path()).read_bytes() == tone.read_bytes()
            assert page.locator('.out-card a[href="#/project/qa_output?folder=1"]').count() == 1
            page.locator('.out-card a[href="#/project/qa_output?folder=1"]').click()
            page.locator('.folder-modal .out-links').wait_for()
            page.go_back()
            page.locator('.out-card').wait_for()
            assert page.locator('.out-card').count() == 1
            page.get_by_role("link", name="تحلیل تولید").click()
            page.locator('.out-bars').first.wait_for()
            page.locator('a[href="#/gallery?type=dubbing"]').click()
            page.wait_for_selector('.out-card')
            assert page.locator('.out-card').count() == 2
            for width, height in [(1080, 1920), (1920, 1080), (1440, 900), (390, 844), (360, 800)]:
                page.set_viewport_size({"width": width, "height": height})
                for route in ["gallery?type=dubbing", "production-analytics", "google-studios?project=qa_output"]:
                    page.goto(base + "/#/" + route)
                    page.locator(".out-links").first.wait_for()
                    assert page.locator(".out-workspace").evaluate("e => e.scrollWidth <= e.clientWidth + 1"), (route, width)
                    page.screenshot(path=str(output / f"{route.split('?')[0]}-{width}x{height}.png"), animations="disabled")
            page.goto(base + "/#/gallery?type=image")
            page.locator(".out-art img").wait_for()
            assert page.locator(".out-art img").evaluate("image => image.complete && image.naturalWidth > 0")
            assert not errors, errors
            browser.close()
        import zipfile, io
        def batch(preview=True, filename='song.wav', corrupt=False, actor='owner', approved=True, compress=False):
            raw = io.BytesIO()
            rows=[]
            with zipfile.ZipFile(raw,'w',compression=zipfile.ZIP_DEFLATED) as z:
                for n,(name,audio) in enumerate([(filename,tone),('next.wav',next_tone)]):
                    content=audio.read_bytes()
                    entry=zipfile.ZipInfo(name)
                    if compress: entry.compress_type=zipfile.ZIP_DEFLATED
                    z.writestr(entry,content)
                    rows.append(dict(filename=name,artifactId='qa_take'+str(n),workId='qa_work',type='music',
                                     version=n+1,parentArtifactId='qa_take0' if n else None,variant='final' if n else 'draft',
                                     qa='approved',mime='audio/wav',size=len(content),
                                     hash='a'*64 if n and corrupt else hashlib.sha256(content).hexdigest()))
                z.writestr(zipfile.ZipInfo('manifest.json'),json.dumps(dict(schema=1,projectId='qa_output',sourcePanel='google',items=rows)))
            body=raw.getvalue()
            headers={'x-project-id':'qa_output','content-type':'application/zip','x-library-rights':'confirmed'}
            if approved: headers['x-batch-hash']=hashlib.sha256(body).hexdigest()
            return call(endpoint+'/batch'+('/preview' if preview else ''),actor=actor,headers=headers,body=body)
        before=len(inventory()['items'])
        assert batch(actor='service')[0]==403
        assert batch(filename='../song.wav')[0]==422
        assert batch(filename='song.exe')[0]==422
        assert batch(False,corrupt=True)[0]==422
        assert batch(False,approved=False)[0]==409
        code,raw=batch()
        assert code==200,raw
        assert len(inventory()['items'])==before
        code,raw=batch(False)
        assert code==201,raw
        saved=json.loads(raw)
        assert {r['receiptId'] for r in saved['items']}=={saved['receiptId']}
        assert call(endpoint+'/qa_take1/download')[1]==next_tone.read_bytes()
        stop(server)
        server=start()
        code,raw=batch(False)
        assert code==200 and json.loads(raw)['receiptId']==saved['receiptId'],raw
        code,raw=batch(False,compress=True)
        assert code==200 and json.loads(raw)['receiptId']==saved['receiptId'],raw
        assert len(inventory()['items'])==before+2
        print('BATCH',saved['receiptId'],saved['items'][1]['checksum'])
    finally:
        stop(server)
print("PASS owner-only archive, replay, versions, media integrity, return links and five browser viewports")
