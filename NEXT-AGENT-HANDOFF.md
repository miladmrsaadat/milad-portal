# Handoff — ادامهٔ V7 و ادغام Astra

کار در مخزن `miladmrsaadat/milad-portal` و شاخهٔ `integration/manus-unified-v7` ادامه یافته است. پایهٔ محلی و remote در fetch نهایی پیش از تغییر `05bea2d33b741fc6ffea8f5a5a9bdee082368ff7` بودند. commit پیاده‌سازی `9608ae97a4dff9a61a1738a3f0fdeeed72ac17c2` به شاخه push شد و fetch پس از push آن را در remote تأیید کرد. برای تغییرهای بعدی پیش از کار `git fetch` و `git rev-parse HEAD`/`git ls-remote origin refs/heads/integration/manus-unified-v7` اجرا کنید؛ reset/force-push نکنید.

## فایل‌های Astra

- `server/audio-intelligence.js`: limits، تشخیص container، segment offsets، estimate، native payload، schema/binding و Smart Cover plan.
- `server/openai-astra-audio.js`: Files/Responses adapter؛ فقط mock شده. DELETE ناموفق یا upload receipt نامعتبر به‌صورت fail-closed و بدون retry خودکار ثبت می‌شود.
- `server/index.js`: audio scope، storage رضایت‌محور، asset خصوصی immutable، SHA-256، audit/history، idempotency، consent binding، Responses request accounting و OpenAPI.
- `server/test-audio-intelligence.js`: synthetic/mock contract، consent mismatch، invalid/stale timestamps، cleanup ناموفق، malformed output/upload receipt و usage accounting.
- `server/test-audio-responsive.js`: Chromium/CDP پنج viewport و consent lifecycle؛ screenshotها اختیاری و خارج Git هستند.
- `v6/assets/js/app.js` و `v6/assets/css/portal.css`: پنل داخل Music Studio موجود و استایل با tokenهای V7.
- `v6/docs/AUDIO-ASTRA-INTEGRATION.md` و گزارش‌های ریشه قرارداد، نتایج و blockers را توضیح می‌دهند.

## آزمون نهایی

```bash
node --check server/index.js
node --check server/openai-astra-audio.js
node --check server/audio-intelligence.js
node --check server/test-audio-intelligence.js
node --check server/test-audio-responsive.js
node --check v6/assets/js/app.js
node server/test-audio-intelligence.js
node server/test-quality-gate.js
PORTAL_PREVIEW_URL=http://127.0.0.1:4188 ASTRA_SCREENSHOT_DIR=/home/ubuntu/screenshots node server/test-audio-responsive.js
git diff --check
```

نتایج: `AUDIO_INTELLIGENCE_TEST_PASS`، `QUALITY_GATE_PASS` با ۱۵ regression و `ASTRA_RESPONSIVE_PASS` در `1920×1080`، `1440×900`، `1080×1920`، `390×844` و `360×800`. regression مرورگر تعویض فایل را پس از consent storage انجام داد و رد provider consent بدون asset را بررسی کرد.

## محدودیت‌ها

- هیچ درخواست زندهٔ Astra، انتقال صوت خصوصی، پرداخت یا Suno generation انجام ندهید.
- multi-segment dispatch، Work/Codex result import و Suno MCP runtime schema موجود نیستند.
- `unknown_after_upload` نیازمند privacy review است؛ فایل ممکن است remote مانده باشد. خودکار retry نکنید.
- WAV آزمون سکوت مصنوعی است؛ quality/Persian/DSP را اثبات نمی‌کند.
- visual lock کل V7، reference comparison، accessibility/device QA و sign-off مالک همچنان `NOT ACCEPTED` هستند.
- production auth/storage/TLS، retention و cross-device access تأیید نشده‌اند.

## Preview و rollback

برای responsive preview از development-only synthetic mode، token تصادفی و runtime مسیر موقت استفاده کنید. پس از اجرا preview را متوقف و runtime را پاک کنید. Screenshotها در `/home/ubuntu/screenshots/` محلی‌اند؛ به Git اضافه نکنید.

برای بازگشت فقط commit این ادامه را در `integration/manus-unified-v7` revert کنید. شاخه را reset یا force-push نکنید و registry خصوصی را بدون دستور مالک restore نکنید.
