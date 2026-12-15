# Handoff — ادامهٔ V7 در Portal

ادامه روی `integration/manus-unified-v7` از checkpoint ورودی `c43166e30997c8b6f02c7083499e0ba40f0c69d6` انجام شد. commit نهایی ادامه را پس از push ثبت کنید. commitهای پیشین را حفظ کنید؛ reset و force-push نکنید.

## کد و تست

- فایل‌های تغییرکرده: `server/index.js`, `server/test-quality-gate.js`, `v6/assets/js/app.js`, `v6/assets/css/portal.css`.
- اصلاح‌ها: stable task ID و idempotency مقید به payload، explicit project aliases/source ID، TaskCreate schema کامل، calendar default unassigned، outbox/retry snapshot، اصلاح syntax تقویم و حذف assignment تکراری operation ID.
- آخرین quality gate: `node server/test-quality-gate.js` → `QUALITY_GATE_PASS` با ۱۵ check. Browser E2E در runtime جداگانه synthetic، Calendar و Quick Capture را تا ثبت و خواندن server-side تأیید کرد؛ موعد حفظ شد، مسئول null بود و outbox پاک شد.
- syntax و whitespace: `node --check server/index.js`, `node --check v6/assets/js/app.js`, `node --check server/test-quality-gate.js`, `git diff --check` موفق.
- screenshotهای محلی در `/tmp/v7-shots/` هستند؛ آن‌ها را commit نکنید چون صفحه ممکن است متن پروژه را نشان دهد.

## شرط‌های پیش از ادعای تکمیل

- Browser E2E برای retry/offline/reload، revision conflict، project alias و دو client؛ مسیر ثبت پایهٔ Calendar/Quick Capture اکنون PASS است.
- تکمیل و تطبیق بصری چهار مرجع؛ وضعیت فعلی NOT ACCEPTED.
- آزمون Music handoff/real audio evidence، Mission Builder، Sara، Tool Center، Prompt Hub، Film و Command فقط با source/access مجاز.
- پیوست binary هنوز backend امن ندارد؛ قابلیت ارسال آن فعال نشده است.

## حریم خصوصی و انتشار

- snapshot خصوصی یا دادهٔ واقعی را وارد Git نکنید.
- provider پولی، deployment عمومی، merge به `main` یا تغییر permission انجام ندهید.
- پس از آزمون مجدد، commit کوچک بسازید و فقط شاخهٔ integration را push کنید؛ local و remote SHA را مقایسه کنید.
