# Handoff — Cover Art Lab در Portal V7

ادغام Cover Art Lab در مخزن `miladmrsaadat/milad-portal` و شاخهٔ `integration/manus-unified-v7` انجام شده است. پیش از تغییر، HEAD محلی و remote برابر `deae77dec080736b07ab33f37a17912a98a5bb55` بود. checkpoint مورد درخواست `c43166e30997c8b6f02c7083499e0ba40f0c69d6` در تاریخچهٔ شاخه حفظ شده است. remote با `origin` تنظیم شده است.

PR موجود [#7](https://github.com/miladmrsaadat/milad-portal/pull/7) باز و Draft است. شاخهٔ مقصد آن `main` است؛ merge نکنید. تاریخچه را reset یا force-push نکنید. برای کار بعدی ابتدا `git fetch origin`، `git status --short --branch` و `git ls-remote origin refs/heads/integration/manus-unified-v7` را بررسی کنید.

## فایل‌های Cover Art

- `server/cover-art.js`: قرارداد داده، modeها، نسبت‌ها، reference roles و اعتبارسنجی تصویر.
- `server/cover-art-api.js`: capabilities، upload رضایت‌محور، draft/candidate، approval، apply و history.
- `server/index.js`: scope `music:covers`، routeها، registry مرکزی و OpenAPI.
- `server/test-cover-art.js`: suite synthetic برای auth، consent، validation، workflow، versioning، idempotency و عدم فراخوانی provider.
- `server/test-cover-art-responsive.js`: مرورگر headless پنج viewport و screenshot.
- `v6/assets/js/cover-art-lab.js`: پنل Cover Art، prompt/helper، گالری و کنترل‌های workflow.
- `v6/assets/js/app.js`, `v6/assets/css/portal.css`, `v6/index.html`: اتصال پنل و entry pointهای Music Studio، song card، audio handoff، registry و ترتیب script.
- `v6/docs/SUNO-VISUALS-CAPABILITY-VERIFICATION.md`: مرز اتصال Suno و منابع رسمی.
- screenshotها: `reports/cover-art-lab/COVER-ART-LAB-*.png`.

مدل داده در registry مرکزی شامل `coverAssets`، `coverCandidates` و `coverApplications` است. Apply فقط پس از تأیید انجام می‌شود و pointer افزایشی `coverArtCoverId` می‌سازد. ویرایش candidate تازه می‌سازد و اصل را overwrite نمی‌کند. تصویرهای واردشده پس از رضایت صریح، بررسی decode و اتصال به پروژهٔ canonical ذخیره می‌شوند.

## آزمون‌های موفق

```bash
node server/test-cover-art.js
COVER_ART_SCREENSHOT_DIR=/home/ubuntu/work/portal-v7-worktree/reports/cover-art-lab node server/test-cover-art-responsive.js
node server/test-audio-intelligence.js
node server/test-quality-gate.js
node --check server/index.js
node --check server/cover-art.js
node --check server/cover-art-api.js
node --check server/test-cover-art.js
node --check server/test-cover-art-responsive.js
node --check v6/assets/js/app.js
node --check v6/assets/js/cover-art-lab.js
git diff --check
```

خروجی‌ها: `cover-art-lab PASS`، `cover-art-ui-responsive PASS` در `1920×1080`، `1440×900`، `1080×1920`، `390×844` و `360×800`، `AUDIO_INTELLIGENCE_TEST_PASS` و `QUALITY_GATE_PASS`. UI در هر viewport overflow افقی نداشت؛ تعداد درخواست Suno صفر بود.

## محدودیت‌ها و ادامهٔ مجاز

Suno MCP/provider به این نشست وصل نیست. generation/edit واقعی، sync کتابخانه و balance اعتبار unavailable هستند. هیچ درخواست provider، پرداخت، انتقال موسیقی خصوصی، deployment یا merge انجام نشده است. اتصال واقعی فقط پس از فراهم‌شدن connector/runtime و مجوز مستقل حساب مجاز است.

Screenshotهای Cover Art فقط panel UI را پوشش می‌دهند؛ Visual Lock کل V7 همچنان `NOT ACCEPTED` است. Production identity، TLS، storage پایدار، retention و cross-device access در این اجرای محلی بررسی نشدند. جزئیات در `INTEGRATION-REPORT-FA.md`، `IMPLEMENTATION-STATUS.md`، `TEST-RESULTS.json`، `REMAINING-TASKS.md` و `VISUAL-COMPLIANCE.md` است.
