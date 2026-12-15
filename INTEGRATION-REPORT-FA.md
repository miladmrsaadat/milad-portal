# گزارش یکپارچهٔ ادامهٔ V7 و Astra Audio Intelligence

تاریخ: ۱۶ دسامبر ۲۰۲۶

## نتیجه

GPT-6.3 Astra Audio Intelligence به Music Studio موجود در `milad-portal` افزوده شد. کد Gateway و adapter، payload native `input_audio` را می‌سازند و با synthetic/mock آزموده شده‌اند. هیچ API زنده، انتقال موسیقی واقعی، تولید Suno، deployment یا merge انجام نشد. direct provider زنده، اجرای چندقطعه‌ای، Work/Codex result import، Suno runtime schema و visual acceptance کلی همچنان مسدود یا اجرا‌نشده‌اند.

## مخزن و checkpoint

- مخزن: `miladmrsaadat/milad-portal`
- شاخه: `integration/manus-unified-v7`
- HEAD پایهٔ این ادامه: `05bea2d33b741fc6ffea8f5a5a9bdee082368ff7`؛ fetch نهایی نشان داد remote در همان SHA است.
- checkpoint پیشین `c43166e30997c8b6f02c7083499e0ba40f0c69d6` در تاریخچه حفظ شده است.
- commit پیاده‌سازی `9608ae97a4dff9a61a1738a3f0fdeeed72ac17c2` به همین شاخه push شد؛ fetch پس از push برابر بودن SHA محلی و remote را تأیید کرد.
- reset، force-push، merge به `main` و انتشار عمومی انجام نشدند.

## پیاده‌سازی

`server/audio-intelligence.js` محدودیت فایل، تشخیص container، تخمین هزینه، طرح segment/offset، native payload، schema و binding نتیجه را تعریف می‌کند. `server/openai-astra-audio.js` با Files/Responses API سازگار است و Responses را با `input_audio` و `file_id` می‌سازد؛ شبکهٔ provider فقط mock شده است.

Gateway در `server/index.js` scope، storage رضایت‌محور، SHA-256، asset immutable، history، idempotency، revision، audit و OpenAPI نسخهٔ ۲.۱ را پیاده می‌کند. مصرف درخواست Responses در پاسخ دریافت‌شده یا outcome نامعلوم ثبت می‌شود. حذف فایل راه‌دور شرط verified شدن تحلیل است. شکست DELETE یا پاسخ upload نامعلوم به review دستی می‌رود و retry خودکار ممنوع است.

در پنل، consent ذخیره‌سازی برای project/version/name/size و consentهای انتقال/پرداخت برای project/version/asset/checksum/budget bind شده‌اند. رضایت‌ها کمتر از پنج دقیقه اعتبار دارند. تغییر فایل، نسخه، پروژه یا budget آن‌ها را باطل می‌کند. رضایت provider پس از هر تلاش مصرف می‌شود.

ASTRA SMART COVER در مراحل A–G plan می‌سازد. روش اصلاح کمینه و حفظ هویت/متن مصوب در plan ثبت می‌شود. سقف پیش‌فرض یک generation است؛ مصرف صفر است و مرحلهٔ Suno در `blocked/manual_required` می‌ماند. candidate یا نسخه‌ای خودکار تأیید نمی‌شود.

## پذیرش و شواهد

| وضعیت | محدوده و شواهد |
|---|---|
| **WORKING VERIFIED** | قرارداد payload `input_audio`; binding project/version/asset/SHA/schema؛ محدودیت‌ها؛ routes و schema در OpenAPI؛ storage و idempotency در Gateway محلی. |
| **LOCAL TESTED** | syntax، `git diff --check`، synthetic audio suite، quality gate پانزده‌تایی و مرورگر Chromium پنج viewport با consent regression. |
| **MOCK** | سه درخواست Files/Responses/Delete و پاسخ mock با `nativeListening=false`؛ provider call زنده صفر. |
| **BLOCKED** | direct provider، dispatch multi-segment، Suno schema/entitlement، Work/Codex result import، production auth/storage/TLS. |
| **MANUAL REQUIRED** | بازبینی حریم خصوصی برای upload نامعلوم؛ انتخاب نهایی audio؛ انتقال دستی بدون پیوست صوتی؛ generation تنها پس از مجوز مستقل و capability واقعی. |
| **NOT_RUN** | تحلیل صوت واقعی، تلفظ/وزن فارسی، DSP مستقل، Suno generation و مقایسه candidate، round-trip handoff هشت‌بخشی، visual comparison/sign-off، accessibility/device QA. |

## آزمون‌های اجراشده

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

نتیجه‌ها: `AUDIO_INTELLIGENCE_TEST_PASS`، `QUALITY_GATE_PASS` با ۱۵ regression و `ASTRA_RESPONSIVE_PASS` در پنج viewport. مرورگر همچنین نشان داد consent ذخیره‌سازی با تعویض فایل باطل می‌شود و provider consent بدون asset پذیرفته نمی‌شود. backend regressionها timestamp نامعتبر/منقضی، checksum/budget نامنطبق، cleanup ناموفق، پاسخ malformed، upload receipt نامعلوم و ثبت شمار درخواست Responses را پوشش می‌دهند.

fixture، WAV سکوت یک‌ثانیه‌ای بود. mock listening یا کیفیت موسیقی را نمی‌سنجد. preview/runtime موقت پس از اجرا پاک می‌شود. screenshotها در `/home/ubuntu/screenshots/` خارج Git باقی می‌مانند.

## محدودیت و ریسک

- credential اختصاصی و policy live تنظیم نشده‌اند؛ هیچ API زنده فراخوانی نشد.
- upload موفق بدون receipt خوانا نمی‌تواند از راه دور حذف شود؛ رسید آن `unknown_after_upload` می‌ماند، نیاز به privacy review دارد و retry نمی‌شود.
- تابع segment فقط برنامه‌ریزی می‌کند؛ slicing و offset rebasing وجود ندارد.
- estimate هزینه جایگزین صورتحساب واقعی نیست؛ usage token/cost زنده در دسترس نیست.
- storage preview محلی، هویت production، TLS و cross-device دسترسی را اثبات نمی‌کند.
- visual کلی V7 همچنان `NOT ACCEPTED` است. پنج viewport فقط overflow پنل Astra را آزموده‌اند.

## اجرا و بازگشت

آزمون‌های صوتی و quality gate از ریشهٔ مخزن اجرا می‌شوند. برای responsive، preview development با `NODE_ENV=development`، `MILAD_V7_MODE=synthetic`، `MILAD_SYNTHETIC_TOKEN` تصادفی، `MILAD_RUNTIME_DIR` موقت و پورت آزاد لازم است. synthetic auth بیرون این حالت فعال نیست.

برای بازگشت تغییرهای این ادامه فقط commit آن را در شاخهٔ integration revert کنید. reset یا force-push نکنید. فایل‌های صوتی خصوصی و screenshotها وارد Git نشده‌اند.

## اقدام بعدی مالک

۱. هویت، storage خصوصی پایدار و retention را پیش از استفاده از فایل واقعی تأیید کند.
۲. multi-segment slicing/offset rebasing را با mock و fixture طولانی بیازماید.
۳. Work/Codex result import و handoff هشت‌بخشی را round-trip کند.
۴. Suno را فقط پس از schema/runtime و مجوز واقعی وصل کند؛ بودجهٔ یک درخواست پیش‌فرض را رعایت کند.
۵. version نهایی را صریح انتخاب کند؛ قانون ۷۵٪ فقط با شواهد رسمی اعمال شود.
۶. comparison چهار composition، accessibility/device QA و sign-off بصری را مستقل انجام دهد.
