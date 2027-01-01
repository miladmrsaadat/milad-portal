# گزارش پذیرش نهایی Portal V7

تاریخ: ۱۷ دسامبر ۲۰۲۶

## نتیجه

شاخهٔ مجاز `integration/manus-unified-v7` شامل پیاده‌سازی جاری News Hub، جداسازی Public Demo و شواهد پذیرش تازه است. مجموعهٔ آزمون‌های backend و مرورگر اجرا شدند و موفق بودند. شاخهٔ `main` تغییر نکرده و ادغام یا انتشار عمومی انجام نشده است.

**Visual Lock پذیرفته نشده است.** بررسی هم‌زمان چهار مرجع مصوب و تصاویر Preview نشان می‌دهد که ساختار Home، Dashboard افقی/عمودی و Music تفاوت چشمگیر دارند. این گزارش وضعیت را پنهان نمی‌کند و تأیید مالک را ثبت نمی‌کند.

## مسیرها و عملکرد در Preview

آزمون `server/test-preview-route-acceptance.js` روی Preview در پنج اندازهٔ `1920×1080`، `1440×900`، `1080×1920`، `390×844` و `360×800` اجرا شد. سی ترکیب route/viewport همگی `PASS` شدند: Home، Dashboard، نمای News، دستهٔ نامعتبر News، Command و Music.

News دارای ۱۵ دسته و ۴۵ جایگاه نمونه است. هر ۱۵ مسیر دسته‌بندی با سه رکورد ساختگی باز شدند. مسیر نامعتبر به صفحهٔ محافظ خطا رسید. News source link واقعی نداشت و همهٔ آیتم‌ها برچسب ساختگی داشتند. در هیچ route عرض پیمایش افقی از viewport بیشتر نشد.

آزمون مرورگر Tab را به focus قابل‌مشاهده رساند. حالت `prefers-reduced-motion` درخواست و کاهش حرکت در صفحه تأیید شد. درخواست بیرونی و بارگذاری asset خصوصی در این suite مشاهده نشد. جزئیات در [`خروجی route acceptance`](reports/test-runs/2026-12-17/preview-route-acceptance.json) و تصاویر تمام‌صفحه در پوشهٔ [`preview-acceptance`](reports/preview-acceptance/) هستند.

## مرزهای امنیتی و داده

Preview با `mode=public-demo` پاسخ می‌دهد. health وضعیت `readOnly=true` و `syntheticDataOnly=true` را اعلام کرد. endpoint News فقط snapshot ساختگی عمومی می‌دهد؛ آزمون مسیر خصوصی درخواست بدون توکن و توکن نامعتبر را با `401` رد کرد و پاسخ مجاز خصوصی snapshot خالی `unavailable` بود.

چهارده روش تغییردهنده در آزمون backend رد شدند. `POST /api/v1/tasks`، فایل `assets/js/data.js`، لوگوی خصوصی و assetهای خارج از allowlist در دموی عمومی قابل دریافت نیستند. آزمون مرورگر هیچ خواندن یا نوشتن Storage، درخواست provider، درخواست بیرونی، درخواست asset خصوصی یا نمایش canary خصوصی ثبت نکرد.

هیچ داده یا فایل خصوصی به Git یا Preview منتقل نشد. هیچ provider زنده، پرداخت، انتشار عمومی یا فعال‌سازی analytics انجام نشد.

## آزمون‌های اجراشده

- `node server/test-news-hub.js` — PASS؛ ۱۵ دسته، جداسازی fixture، زمان‌بندی غیرفعال، idempotency و allowlist.
- `node server/test-private-news-route.js` — PASS؛ احراز هویت و scope مسیر خصوصی.
- `node server/test-public-demo.js` — PASS؛ ۱۴ روش نوشتن ردشده، allowlist، headerها و عدم persistence.
- `node server/test-public-demo-browser.js` — PASS؛ عدم Storage، provider، asset خصوصی و leakage.
- `node server/test-preview-route-acceptance.js` — PASS؛ ۳۰ route/viewport، ۱۵ دسته، focus، reduced-motion و عدم درخواست بیرونی.
- `node server/test-quality-gate.js` — PASS؛ ۱۵ کنترل Gateway و storage.
- `node server/test-task-update.js` — PASS؛ تغییر تسک، idempotency، revision و scope.
- `node server/test-v6-regressions.js` — PASS؛ ۱۰ regression.
- `node server/test-audio-intelligence.js` — PASS؛ adapter ساختگی و صفر فراخوانی زنده.
- `node server/test-cover-art.js` — PASS؛ قرارداد target-v2 و صفر فراخوانی provider.
- `node server/test-persian-music-intelligence.js` — PASS؛ ۱۵ کنترل محلی.
- `node server/test-cover-art-responsive.js` — PASS در پنج viewport؛ ساخت intake و workflowها هم بررسی شدند.
- `node server/test-audio-responsive.js` — PASS در پنج viewport؛ consent lifecycle بررسی شد.
- `node --check` برای فایل‌های JavaScript اصلی و `git diff --check` — PASS.

آزمون زندهٔ account/provider، دستگاه واقعی، native Sara/Command، Film render، دسترس‌پذیری screen reader و عملکرد GPU اجرا نشدند.

## مقایسهٔ بصری و تصاویر

چهار PNG مرجع Home، Dashboard landscape، Dashboard portrait و Music library به‌عنوان source of truth بررسی شدند. Preview کنونی رنگ‌های navy/blue/teal را به‌کار می‌گیرد و در اندازه‌های آزموده‌شده overflow افقی ندارد. بااین‌حال Home عمومی stage و نسبت hero مرجع را بازسازی نمی‌کند؛ Dashboard ترکیب و تراکم پنل‌های مرجع را ندارد؛ Music همچنان صفحهٔ بلند و فرم‌محور است، نه کتابخانهٔ فشرده و کاورمحور. Portrait Dashboard نیز با مرجع اختلاف ساختاری دارد.

تصویر Home مصوب شامل هویت‌های تصویری واقعی است. آن‌ها در Public Demo جایگزین نشان خنثی عمومی شده‌اند تا داده و asset خصوصی منتشر نشود. این جداسازی حفظ شده، اما همین Preview عمومی از نظر composition با تصویر مصوب یکسان نیست. هیچ‌یک از تصاویر Preview به‌عنوان تأیید مالک یا انطباق کامل گزارش نشده‌اند.

- [Home در 1920×1080](reports/preview-acceptance/HOME-1920x1080-FULL.png)
- [Dashboard landscape در 1440×900](reports/preview-acceptance/DASHBOARD-1440x900-FULL.png)
- [Dashboard portrait در 1080×1920](reports/preview-acceptance/DASHBOARD-1080x1920-FULL.png)
- [Music در 1440×900](reports/preview-acceptance/MUSIC-1440x900-FULL.png)
- جزئیات مقایسه و وضعیت تأیید در [`VISUAL-COMPLIANCE.md`](VISUAL-COMPLIANCE.md).

## Preview و شاخه

WebDev Preview در پورت `3000` سالم پاسخ می‌دهد؛ فایل‌های کلیدی مخزن با `/home/ubuntu/portalv7` تطبیق داده شدند. تنظیمات ثبت‌شده: `auto_publish=false`، analytics غیرفعال، database غیرفعال، حالت `public-demo`. Preview آمادهٔ بررسی است اما منتشر نشده است. قفل امنیتی پلتفرم `BLOCKED_UPGRADE_REQUIRED` باقی است و دور زده نشده است.

- Preview: [Portal V7 demo](https://8328-iqnu062bakuhmjqh0mbie-b8c0db24.us5.manus.computer)
- مخزن: `miladmrsaadat/milad-portal`
- شاخهٔ مجاز: `integration/manus-unified-v7`
- commit پیاده‌سازی و شواهد آزموده‌شده، پوش‌شده به شاخهٔ مجاز: `b6f1ecdf6853c027d168d29a8df40fc9dfda2b15`
- `origin/integration/manus-unified-v7` پس از push با SHA بالا هم‌تراز شد؛ working tree هنگام بررسی push پاک بود.
- وضعیت remote `main` هنگام بررسی: `5fbb09ff3801ac406e06293a040ddc73ef7da162`؛ تغییر داده نشد.

## موارد باز

1. بازسازی ساختاری چهار composition مصوب در کد موجود و اجرای مقایسهٔ بصری مجدد؛ تأیید مالک همچنان لازم است.
2. بررسی امنیت پلتفرم مسدود است (`BLOCKED_UPGRADE_REQUIRED`)؛ انتشار عمومی انجام نشود تا scan و تأیید URL/محتوا جداگانه انجام شوند.
3. احراز هویت production، TLS، ذخیره‌سازی پایدار، رمزگذاری، retention و recovery چنددستگاهی آزمون نشده‌اند.
4. entitlement و schema/runtime providerهای Suno، Astra و مدل‌های اختیاری Google تأیید نشده‌اند؛ همهٔ درخواست‌های زنده صفر بوده‌اند.
5. منبع و مجوز Film Studio روشن نیست؛ کد بیرونی منتقل نشده است. Sara/Command native و دستگاه‌های واقعی نیز جداگانه نیازمند آزمون‌اند.
6. screen reader، تعامل touch روی دستگاه، performance و GPU، گردش‌کارهای native و مقایسهٔ مالک اجرا نشده‌اند.
