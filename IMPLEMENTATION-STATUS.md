## Owner review 6 · 1c51fb85ff0d61f2152696b230ba3a9b5967459a

The unified player now serves dashboard rows and distinguishes the playing cue from hover. Command reports active authorizations and recorded receipts. The project editor exposes evidence navigation and scene-based caption import. TOOP stores offline batches and validates its ZIP round trip. News consumes authorized local daily files on a durable schedule. Sara can filter tasks and reuse local Persian dictation when supported.

Earlier records follow.

# وضعیت فعلی 790bac1

[گزارش فنی](qa/v7/README.md) و [جدول پذیرش](qa/v7/acceptance.csv) به‌روز شدند. این نسخه ورودی پنل مستقل، مقایسهٔ مسیرهای تولید، تحلیل آکوستیک و مرور کتابخانهٔ محلی را اضافه می‌کند. تصویر کلید ورود در entry، مقایسهٔ عمومی در before و after و خروجی‌های سنجش مصنوعی در synthetic بستهٔ بازبینی هستند.

طبق آخرین دستور مالک، پنل مستقل شامل تبدیل متن به صوت و ابزارهای جداست. فعلاً فقط یک ورودی در خانه و قاب هم‌سبک مجاز است. تسک‌ها، اطلاعات و کتابخانهٔ آن را نخوانید، همگام یا ادغام نکنید. پس از تست دو سمت و درخواست تازهٔ مالک، هم‌پوشانی احتمالی تسک‌ها و پرامپت‌های چندمنبعی Suno، تصویر، ویدیو و نرم‌افزار را بررسی کنید. بررسی آینده باید نسخه‌ها و منابع را حفظ کند. اکنون هیچ حذف یا رفع تکرار بین دو پنل انجام نمی‌شود. وضعیت مطالب قبلی در ادامه تاریخی است.

# اتصال پخش، پوستر فیلم و پنل نتایج ورزشی · bb62b31

[راهنمای اجرا و بازیابی](qa/v7/README.md) و [جدول پذیرش](qa/v7/acceptance.csv) مبنای فعلی هستند. کلیدهای ورودی با مدل سه‌بعدی چرخشی روی Canvas رسم می‌شوند. پوشه‌ها از لایه‌های CSS با پرسپکتیو استفاده می‌کنند. تست listening.py کاور مستقل، موقعیت همگام، حرکت بین دو خروجی و حفظ عنوان را با دو فایل مصنوعی بررسی می‌کند. تطابق کامل با همهٔ رفرنس‌ها، محتوای واقعی Suno، سرویس پولی و سخت‌افزار واقعی هنوز تأیید نشده‌اند. برای تاریخچهٔ مراحل قبل به بخش‌های زیر رجوع کنید.

# ادامهٔ R3 در 5f82fba

نسخهٔ محصول 5f82fba بازیابی درخواست، پشتیبان رمزگذاری‌شده، تأیید جداگانهٔ متن و جهت موسیقی و یادداشت زمان‌دار را اضافه کرده است. دستورها در qa/v7/README.md هستند. تأیید تولید باز است.

---

# V7 · R3 · 2026-12-18

اجرای R3 در همین پورتال با سرور مشترک، پوشه‌های پروژه، صف مسئول و رونوشت سارا، ورود مالک، مسترینگ، بررسی دستی، دو مسیر متنی، تحلیل سیگنال، ساخت فیلم محلی و مستندات مهندسی پیش رفته است. وضعیت تحویل میانی است. تولید زنده، انتشار و پذیرش نهایی تأیید نشده‌اند.

نسخهٔ محصول `5a489399acdb259a18ee8c66f6eff7966423c889` و [ماتریس](qa/v7/acceptance.csv) مبنای فعلی‌اند. مطالب پایین سوابق تاریخی هستند.

---

# وضعیت پیاده‌سازی یکپارچهٔ Portal V7

تاریخ بازبینی: ۱۶ دسامبر ۲۰۲۶

## مخزن و checkpoint

- مخزن: `miladmrsaadat/milad-portal`، شاخهٔ `integration/manus-unified-v7`.
- checkpoint تاریخی `c43166e30997c8b6f02c7083499e0ba40f0c69d6` در تاریخچه حفظ شده است.
- پایهٔ این ادامه `fddd6524a7d518cfa1f3c5662774bdf5ac1dc0fe` بود؛ checkpoint آزموده‌شده و pushشدهٔ این milestone `94822685d940571da7e9397940b16ecb647cdf85` است.
- PR #7 باز و Draft است و به `main` اشاره دارد. merge، force-push و deployment انجام نشده‌اند.
- preview محلی روی `http://127.0.0.1:4188` پاسخ HTTP 200 می‌دهد. این preview از دادهٔ synthetic استفاده می‌کند.

## محدوده‌های آزموده‌شده

| بخش | وضعیت | شواهد و مرز |
|---|---|---|
| Gateway، storage recovery، auth/scope، task update و regressionهای V6 | `WORKING VERIFIED` در اجرای synthetic محلی | quality gate با ۱۵ کنترل، task update و ۱۰ regression؛ احراز production یا همگام‌سازی دو دستگاه آزموده نشده است. |
| Astra Audio Intelligence و estimate | `LOCAL TESTED` / adapter آزمایشی `MOCK` | registry و rate card، consent، metadata، بودجه و UI بررسی شدند؛ هیچ API زنده فراخوانی نشد. تابع قدیمی `estimateInputCostUsd` فقط هزینهٔ input را تخمین می‌زند؛ estimate کلی UI/server سقف output را هم جداگانه لحاظ می‌کند. این اعداد billing واقعی نیستند. |
| Cover Art Lab | `LOCAL TESTED` / provider `BLOCKED` | قرارداد `milad-cover-art/2` target را بر اساس پروژه، song/provider/account، نسخهٔ صوت، asset و checksum جدا می‌کند. consent/checksum به target وابسته است و apply/history برای هر target جداست. پنج viewport و API suite گذشتند. |
| Persian Music Intelligence | `LOCAL TESTED` | آزمون ۱۵ موردی برای catalog، preflight/QA، حفظ lyrics و منبع/شناسه‌ها گذشت. این منبع دانش مستند است؛ listening واقعی، اعتبارسنجی متخصص Amard و provider زنده انجام نشد. |
| Home، Dashboard و Music full-page capture | `LOCAL TESTED` فقط برای render/عرض صفحه | ۱۵ screenshot در سه route و پنج viewport ثبت شد؛ overflow افقی دیده نشد. آزمون screenshot معادل آزمون تعامل یا پذیرش visual نیست. |
| کل Visual Lock | `NOT ACCEPTED` | composition صفحه‌های Home، Dashboard افقی/عمودی و Music با چهار تصویر مصوب فاصله دارد؛ جزئیات در `VISUAL-COMPLIANCE.md` است. |
| Suno، Work/Codex، Google optional models و اجرای provider واقعی | `BLOCKED` یا `NOT_RUN` | اتصال، schema/runtime و entitlement حساب در دسترس یا تأیید نشده‌اند. مستند رسمی مدل/قیمت به‌تنهایی اثبات اتصال نیست. |
| Film Studio، Sara/native clients، Command، Prompt Hub، Tool Center و import خصوصی | `NOT_RUN` در این milestone | سورس/دستگاه/مجوز یا آزمون اختصاصی لازم است؛ پیاده‌سازی موجود به‌عنوان تکمیل‌شده اعلام نمی‌شود. |

## شواهد آزمون

تمام suiteهای این checkpoint در ۱۶ دسامبر ۲۰۲۶ دوباره اجرا شدند:

- `node server/test-quality-gate.js` — ۱۵ کنترل؛ `PASS`.
- `node server/test-task-update.js` — `PASS`.
- `node server/test-v6-regressions.js` — ۱۰ مورد؛ `PASS`.
- `node server/test-audio-intelligence.js` و `node server/test-audio-responsive.js` — `PASS`؛ صفر provider call زنده.
- `node server/test-cover-art.js` و `node server/test-cover-art-responsive.js` — `PASS`؛ صفر درخواست Suno.
- `node server/test-persian-music-intelligence.js` — ۱۵ کنترل؛ `PASS`.
- `node --check` برای فایل‌های JavaScript تغییریافته، `git diff --check` و بررسی manifest پانزده screenshot — `PASS`.

لاگ‌های خام در `reports/test-runs/2026-12-16/` قرار دارند. وضعیت ساختاریافته در [`TEST-RESULTS.json`](TEST-RESULTS.json) است.

## مرز تکمیل

این checkpoint چند slice محلیِ قابل‌آزمون را بهبود می‌دهد، اما کل مأموریت V7 را تکمیل یا برای انتشار آماده نمی‌کند. اقدام‌های دستی، اتصال‌های بیرونی و بخش‌های اجرا‌نشده در [`REMAINING-TASKS.md`](REMAINING-TASKS.md) آمده‌اند. پذیرش بصری کل پورتال همچنان `NOT ACCEPTED` است.


## Closeout Preview و route acceptance — ۱۷ دسامبر ۲۰۲۶

- مخزن ادامه روی `integration/manus-unified-v7` است؛ پایهٔ closeout هنگام آغاز `e870db9672c0278160e0723c8ddbf02f904ae092` بود.
- WebDev Preview با حالت `public-demo` روی پورت 3000 پاسخ می‌دهد. `auto_publish=false` و analytics/database غیرفعال‌اند. فایل‌های اجرایی کلیدی با workspace مربوط به Preview تطبیق داده شدند.
- `server/test-preview-route-acceptance.js` در ۳۰ ترکیب شش مسیر و پنج viewport PASS شد. همهٔ ۱۵ دستهٔ News و ۴۵ آیتم ساختگی بررسی شدند؛ دستهٔ نامعتبر محافظت شد. focus صفحه‌کلید، reduced-motion، عدم overflow، عدم asset خصوصی و صفر درخواست بیرونی PASS شدند.
- `test-news-hub.js`، `test-private-news-route.js`، `test-public-demo.js` و `test-public-demo-browser.js` PASS شدند. Public Demo هیچ Storage read/write، فراخوانی provider، asset خصوصی یا canary خصوصی نشان نداد. روش‌های mutation سروری رد شدند.
- suiteهای quality gate، task update، V6 regression، Astra mock، Cover Art target-v2 و Persian Music Intelligence مجدداً PASS شدند. آزمون‌های responsive Astra و Cover Art/Music در پنج viewport PASS شدند.
- مقایسهٔ بصری چهار مرجع مصوب با screenshots تازه انجام شد. Home، Dashboard landscape/portrait و Music هنوز اختلاف ساختاری دارند؛ وضعیت کل `NOT ACCEPTED` و sign-off مالک `PENDING` است.
- فهرست آزمون و نتایج ساختاریافته در `TEST-RESULTS.json` و گزارش فارسی در `PORTAL-V7-FINAL-ACCEPTANCE-FA.md` است. Screenshots تازه در `reports/preview-acceptance/` هستند.
