"""Browser checks for private acceptance votes and the sticker board."""
import json
from pathlib import Path
snapshot = json.loads((Path(__file__).resolve().parents[2]/"release/ledger-v1.json").read_text())
import os
import shutil
from playwright.sync_api import sync_playwright
from common import output_dir

BASE = os.environ.get('PORTAL_QA_SYNTHETIC', 'http://127.0.0.1:4188/')
out = output_dir()
with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=shutil.which('chromium'))
    p = browser.new_page(viewport={'width': 1080, 'height': 1920}, reduced_motion='reduce')
    p.route('**/*', lambda route: route.continue_() if route.request.url.startswith(BASE) else route.abort())
    errors = []
    p.on('pageerror', lambda error: errors.append(str(error)))
    p.goto(BASE + '#/acceptance', wait_until='domcontentloaded')
    panel = p.locator('.acc')
    panel.locator('.acc-row').first.wait_for()
    assert panel.locator('.acc-row').count() == len(snapshot['statuses'])
    first = panel.locator('.acc-row.is-current')
    first.focus()
    first.press('Enter')
    assert panel.locator('.acc-row.is-current').inner_text().startswith('01.2')
    panel.get_by_role('textbox', name='بازخورد مالک').fill('یادداشت مشترک آزمایشی')
    panel.get_by_role('button', name='اصلاح لازم', exact=True).click()
    panel.get_by_text('در دفتر مشترک ثبت شد.', exact=True).wait_for()
    assert p.evaluate('document.documentElement.scrollHeight === innerHeight')
    p.screenshot(path=out / 'acceptance-portrait.png')
    with p.expect_download() as grab:
        panel.get_by_role('button', name='دانلود دفتر و رأی‌ها').click()
    exported = json.loads(grab.value.path().read_bytes())
    assert len(exported['legacy']) == snapshot['legacyCount']
    assert {row['id']:row['status'] for row in exported['items']} == snapshot['statuses']
    assert exported['votes']['01.2']['feedback'] == 'یادداشت مشترک آزمایشی'
    assert next(item for item in exported['items'] if item['id'] == '01.2')['status'] == 'verified'

    second = browser.new_page()
    second.route('**/*', lambda route: route.continue_() if route.request.url.startswith(BASE) else route.abort())
    second.goto(BASE + '#/acceptance', wait_until='domcontentloaded')
    second.get_by_role('button', name='01.2', exact=False).click()
    assert second.locator('#accFeedback').input_value() == 'یادداشت مشترک آزمایشی'
    second.close()

    p.goto(BASE + '#/stickers', wait_until='domcontentloaded')
    for title, color in [('یادداشت اول', 'mint'), ('یادداشت دوم', 'rose')]:
        p.locator('#stickerText').fill(title)
        p.locator('#stickerCategory').fill('برنامه‌ریزی')
        p.locator('#stickerColor').select_option(color)
        p.get_by_role('button', name='چسباندن یادداشت').click()
        p.locator('.sticker-card').filter(has_text=title).wait_for()
    cards = p.locator('.sticker-card')
    assert 'دوم' in cards.first.inner_text()
    cards.first.get_by_role('button', name='بعد', exact=True).click()
    p.wait_for_function("document.querySelector('.sticker-card p')?.textContent === 'یادداشت اول'")
    first_note = cards.filter(has_text='یادداشت اول')
    first_note.get_by_role('button', name='ویرایش', exact=True).click()
    p.locator('#stickerText').fill('یادداشت اصلاح‌شده')
    p.get_by_role('button', name='ذخیرهٔ تغییر یادداشت').click()
    updated = cards.filter(has_text='یادداشت اصلاح‌شده')
    updated.get_by_role('button', name='تبدیل به تسک', exact=True).dblclick()
    task = updated.get_by_role('link', name='مشاهدهٔ تسک')
    task.wait_for()
    href = task.get_attribute('href')
    p.reload(wait_until='domcontentloaded')
    assert updated.get_by_role('link', name='مشاهدهٔ تسک').get_attribute('href') == href
    assert 'یادداشت اصلاح‌شده' in cards.first.inner_text()
    assert not errors, errors
    print('PASS owner votes, 957 historical links, shared reload, sticker creation, edit, move and single task')
