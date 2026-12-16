# Handoff — Portal V7، ادامهٔ یکپارچه تا checkpoint نهایی

تاریخ: ۱۶ دسامبر ۲۰۲۶. ادامه در repository `miladmrsaadat/milad-portal`، شاخهٔ `integration/manus-unified-v7` انجام شد. پایهٔ محلی و remote هنگام شروع این milestone `fddd6524a7d518cfa1f3c5662774bdf5ac1dc0fe` بود. checkpoint تاریخی `c43166e30997c8b6f02c7083499e0ba40f0c69d6` حفظ شده است. PR #7 به `main` اشاره می‌کند و باز و Draft است؛ merge نکنید.

## تغییرهای این milestone

- `server/cover-art.js`, `server/cover-art-api.js` و routeهای `server/index.js` قرارداد Cover Art را به `milad-cover-art/2` رساندند.
- هدف کاور از project جداست و شامل song/provider/account/song ID، نسخهٔ صوت، asset و SHA-256 است. رضایت upload و checksum به target وابسته‌اند؛ approval، apply و history برای هر target مجزا هستند.
- `v6/assets/js/cover-art-lab.js` target audio version/provider و مقایسهٔ candidate/current را در رابط نشان می‌دهد.
- `server/test-cover-art.js` و `server/test-cover-art-responsive.js` برای target-v2 تکمیل شدند.
- screenshotهای تمام‌صفحهٔ Home، Dashboard و Music در پنج اندازه، manifest آن‌ها، و candidate/current preview مصنوعی ثبت شدند.
- شواهد provider lifecycle در `SOURCE-MANIFEST.json` نگهداری می‌شود؛ مستندات رسمی بیانگر runtime یا entitlement نیستند.

## آزمون‌های اجراشده

در ۱۶ دسامبر ۲۰۲۶ همهٔ این suiteها دوباره اجرا شدند و PASS دادند:

```bash
node server/test-quality-gate.js
node server/test-audio-intelligence.js
PORTAL_PREVIEW_URL=http://127.0.0.1:4188 ASTRA_SCREENSHOT_DIR=reports/astra-audio node server/test-audio-responsive.js
node server/test-cover-art.js
PORTAL_PREVIEW_URL=http://127.0.0.1:4188 COVER_ART_SCREENSHOT_DIR=reports/cover-art-lab node server/test-cover-art-responsive.js
node server/test-task-update.js
node server/test-v6-regressions.js
node server/test-persian-music-intelligence.js
node --check <each changed JavaScript file>
git diff --check
```

Quality gate دارای ۱۵ کنترل است؛ V6 regression ده مورد و Persian Music Intelligence پانزده مورد دارد. هر دو responsive suite در `1920×1080`، `1440×900`، `1080×1920`، `390×844` و `360×800` گذشتند. provider زنده، پرداخت و آپلود دادهٔ خصوصی صفر بود. لاگ‌های suiteها در `reports/test-runs/2026-12-16/` و screenshotها در `reports/` قرار دارند.

## Preview و وضعیت Visual Lock

Preview جاری `http://127.0.0.1:4188` است و `/api/v1/health`، HTTP 200 می‌دهد. روی ماشین دیگری این loopback URL به آن preview وصل نمی‌شود. برای راه‌اندازی محلی با دادهٔ تازه، از ریشهٔ repo در development اجرا کنید:

```bash
NODE_ENV=development MILAD_V7_MODE=synthetic MILAD_SYNTHETIC_TOKEN=local-preview PORT=4173 node server/index.js
```

Visual Lock کل پورتال `NOT ACCEPTED` است. ۱۵ تصویر full-page فقط render و نبود overflow را اثبات می‌کنند. Home، Dashboard افقی/عمودی و Music با compositionهای تصویری مصوب هم‌خوان نیستند. ارزیابی، تصویرها و blockerها در `VISUAL-COMPLIANCE.md` و `REMAINING-TASKS.md` ثبت شده‌اند.

## checkpoint نهایی

commit `94822685d940571da7e9397940b16ecb647cdf85` روی `origin/integration/manus-unified-v7` push شد. پس از push، SHA محلی و remote برابر بود و ahead/behind برابر `0/0` بود؛ working tree تمیز بود. PR #7 همچنان باز و Draft است و merge نشده است.

پیش از ادامهٔ تغییرها، دوباره `git fetch origin`، `git status --short --branch` و `git ls-remote origin refs/heads/integration/manus-unified-v7` را اجرا کنید. فقط همین شاخه را به‌روزرسانی کنید؛ force-push و merge به `main` ممنوع است.

## ادامهٔ امن

- رفع تفاوت composition با چهار مرجع و نگه‌داشتن sign-off `NOT ACCEPTED` تا تأیید مالک.
- اتصال Suno/Astra/Work یا Google فقط پس از فراهم‌شدن runtime/schema، entitlement و مجوز جدا؛ هیچ fallback خودکار یا پرداختی فعال نکنید.
- بررسی دسترسی و مجوز سورس Film Studio پیش از هر انتقال کد؛ این milestone هیچ سورس بیرونی را کپی نکرد.
- آزمون‌های production auth/TLS/storage، دو-client/offline، Sara/Command/Film/Prompt Hub/Tool Center و accessibility/device/performance اجرا نشده‌اند.

هیچ provider زنده، انتقال موسیقی خصوصی، deployment عمومی، merge به `main` یا force-push انجام نشده است.


## Handoff ادامهٔ نهایی — ۱۷ دسامبر ۲۰۲۶

پایهٔ شاخه در آغاز closeout `e870db9672c0278160e0723c8ddbf02f904ae092` بود. News Hub و مسیر خصوصی/public، آزمون مرورگر جداسازی، route acceptance و screenshots جدید به شاخه افزوده شدند. `server/test-preview-route-acceptance.js` با ۳۰ حالت route/viewport PASS شد؛ همهٔ ۱۵ دستهٔ News و موارد focus، reduced-motion، overflow، asset خصوصی و درخواست بیرونی بررسی شدند.

تست‌های backend شامل News Hub، private News، Public Demo، quality gate، task update، V6 regressions، Astra mock، Cover Art و Persian Music Intelligence PASS هستند. Astra و Cover Art/Music responsive نیز در پنج viewport PASS شدند. نتایج در `TEST-RESULTS.json` و JSONهای `reports/test-runs/2026-12-17/` آمده‌اند.

چهار مرجع مصوب و چهار screenshot نماینده بررسی شدند. Visual Lock هنوز `NOT ACCEPTED` است؛ compositionها کامل نیستند و sign-off مالک pending است. نخستین اولویت کار بعدی، اصلاح ساختار صفحات موجود بر مبنای همان مراجع است؛ اپ موازی نسازید و نمایش assetهای خصوصی در Public Demo را فعال نکنید.

WebDev Preview روی پورت 3000 با mode=`public-demo` اجرا می‌شود و `auto_publish=false` تأیید شد. Security scan به `BLOCKED_UPGRADE_REQUIRED` می‌رسد. آن را دور نزنید و انتشار عمومی را انجام ندهید. فایل‌های کلیدی با `/home/ubuntu/portalv7` تطبیق داده شده‌اند؛ آن workspace مخزن مستقل untracked است و نباید در آن commit/merge شود.

شاخهٔ مجاز فقط `integration/manus-unified-v7` است. از merge به `main`، force-push، provider زنده، پرداخت یا انتقال دادهٔ خصوصی خودداری شود. commit شواهد و کد `b6f1ecdf6853c027d168d29a8df40fc9dfda2b15` روی همان شاخه push شد؛ `origin/integration/manus-unified-v7` با این SHA هم‌تراز است. `origin/main` همچنان `5fbb09ff3801ac406e06293a040ddc73ef7da162` است و تغییر نکرده است.
