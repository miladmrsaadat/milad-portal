# Astra Audio Intelligence — قرارداد و وضعیت ادغام

تاریخ وضعیت: ۱۶ دسامبر ۲۰۲۶. این سند قرارداد و شواهد محلی را ثبت می‌کند؛ تماس provider زنده یا آمادگی production را تأیید نمی‌کند.

## منابع فنی بررسی‌شده

1. [OpenAI: معرفی GPT-6.3 Astra](https://openai.com/index/introducing-gpt-6-3-astra/) مدل و پشتیبانی native audio را معرفی می‌کند. نرخ متنی اعلام‌شده برای ورودی ۸ دلار به‌ازای یک میلیون token و برای خروجی ۴۰ دلار است؛ دسترسی و billing این حساب آزمایش نشده.
2. [OpenAI: Audio understanding](https://developers.openai.com/api/docs/guides/audio-understanding) ساختار Responses شامل `input_audio` با `file_id` یا data URL را مستند می‌کند. transcript-only در این پیاده‌سازی native listening شمرده نمی‌شود. محدودیت‌های بررسی‌شده شامل فایل ۱۰۰ MiB، ضبط ۲۰ دقیقه، دادهٔ درون‌خطی ۵۰ MiB و ۶۴ MiB صدای decodeشده در هر درخواست است.
3. [OpenAI: Responses create](https://developers.openai.com/api/reference/resources/responses/methods/create) ساختار payload را مستند می‌کند. endpoint زنده در این task فراخوانی نشد.
4. [Suno MCP](https://help.suno.com/en/articles/14551361)، [v6.1](https://help.suno.com/en/articles/15140993) و [Creative Sliders](https://help.suno.com/en/articles/6141377) مستندات عمومی‌اند و schema اجرایی، scope یا entitlement حساب جاری را اثبات نمی‌کنند.

## قرارداد Gateway و رضایت

- Direct Astra از Responses API و `input_audio`/`file_id` ساخته شده است. credential فقط از `MILAD_OPENAI_RESPONSES_API_KEY` سمت سرور خوانده می‌شود؛ `OPENAI_API_KEY` محیط fallback نیست.
- رضایت ذخیرهٔ محلی جدا از انتقال/پرداخت است. رضایت ذخیره‌سازی باید کمتر از پنج دقیقه عمر داشته باشد و به project، audio version، نام فایل و اندازه متصل باشد. UI با تغییر پروژه، نسخه یا فایل آن را باطل می‌کند؛ Gateway همان binding و timestamp را دوباره کنترل می‌کند.
- انتقال به provider و inference پولی دو تأیید تازه دارند. هر دو به project/version/asset/checksum و بودجهٔ دقیق bind می‌شوند. تغییر فایل، نسخه، پروژه یا budget، consent را باطل می‌کند. هر تلاش provider رضایت‌ها را مصرف می‌کند.
- درخواست Files موقت است. فایل فقط پس از دریافت شناسه به Responses فرستاده می‌شود. حذف provider file پیش‌شرط پذیرفتن analysis به‌عنوان verified است. اگر DELETE شکست بخورد، نتیجه `review_needed` می‌شود، پاسخ/درخواست Responses در رسید ثبت می‌شود و retry خودکار ممنوع می‌ماند.
- اگر پاسخ upload فاقد receipt قابل‌خواندن باشد، وضعیت `unknown_after_upload` و cleanup نامعلوم ثبت می‌شود. operation به مرور دستی حریم خصوصی می‌رود و retry خودکار ندارد. چون Responses درخواست نشده، `responsesRequestsUsed` صفر می‌ماند.
- برای Responses، Gateway تعداد درخواست را در پاسخ دریافت‌شده یا outcome نامعلوم ثبت می‌کند. token/cost واقعی از اجرای زنده در دسترس نیست؛ هزینهٔ UI فقط estimate است.
- asset اصلی immutable است و با project/version، شناسه، SHA-256 و schema/model version ثبت می‌شود. نتیجهٔ mock همیشه `nativeListening=false` است.

## برآورد هزینهٔ مدل

- `server/provider-registry.js` منبع registry و rate card نسخه‌دار است. تاریخ اعمال نرخ‌ها کنترل می‌شود؛ اگر نرخ برای تاریخ انتخابی موجود نباشد، UI وضعیت `unknown_not_zero` می‌دهد و عدد صفر نمی‌سازد.
- برآورد ورودی از `ceil(durationSec / 60 × 1200) + 512 × segmentCount` token استفاده می‌کند. بودجهٔ خروجی تخمینی `4096 × segmentCount` token است.
- UI هزینهٔ تخمینی ورودی، خروجی و جمع را جدا نشان می‌دهد، همراه نوع context و revision/date نرخ. نرخ long-context پس از مرز تعریف‌شده در rate card اعمال می‌شود.
- عدد نمایش‌داده‌شده فقط برآورد قیمت token مدل است. adjustment حساب، هزینهٔ ثبت‌نشده و صورتحساب واقعی نامعلوم‌اند. هیچ inference زنده اجرا نشده است.

## قابلیت و محدودیت

- `planSegments()` فقط اندازه و offset مطلق قطعه‌ها را طرح می‌کند. slicing، dispatch چندقطعه‌ای و rebasing زمان‌ها پیاده نشده‌اند؛ درخواست‌هایی که segmentation می‌خواهند fail-closed رد می‌شوند.
- direct live تا credential اختصاصی، policy مجاز و رضایت/بودجهٔ صاحب پروژه مسدود است. تحلیل Work/Codex فقط بستهٔ دستی و ارجاع/checksum دارد؛ result import و انتقال مجاز هنوز پیاده نشده‌اند.
- Suno MCP schema و dispatcher در runtime حاضر نیست. ASTRA SMART COVER فقط plan مرحله‌ای می‌سازد؛ سقف پیش‌فرض generation یک درخواست، مصرف صفر، انتخاب نهایی صریح و Max Mode/sliderها تأییدنشده‌اند.
- این تغییر DSP مستقل ارائه نمی‌کند. BPM، گام، دستگاه ایرانی، ساز و کیفیت واقعی اندازه‌گیری/تأیید نشده‌اند.
- storage فعلی محلی برای preview است. هویت production، TLS، retention، رمزنگاری، backup پایدار و دسترسی بین‌دستگاهی تأیید نشده‌اند.

## شواهد اجرا

**LOCAL TESTED:** `node server/test-audio-intelligence.js` با WAV مصنوعی و fetch mock موفق شد. پوشش شامل payload native، قالب و اندازه، offsetها، binding schema/checksum، export JSON، مرز تاریخ rate card، هزینهٔ ورودی/خروجی، long-context، usage metadata، بودجه، idempotency، نبود audio، رضایت نامعتبر/منقضی، عدم تطابق checksum/budget، پاسخ malformed، upload receipt نامعلوم و cleanup شکست‌خورده است.

**LOCAL TESTED:** `test-audio-intelligence.js`, `test-task-update.js`, `test-v6-regressions.js`, `test-quality-gate.js`, `test-cover-art.js`, `test-audio-responsive.js` و `test-cover-art-responsive.js` همگی موفق شدند. Astra و Cover Art responsive در پنج viewport بدون overflow افقی گذشتند. estimate UI نیز regression دارد.

**MOCK:** درخواست Files/Responses/Delete با `fetch` ساختگی بررسی شده است. این نتیجه شنیدن واقعی صوت نیست و هیچ فایل موسیقی واقعی به provider ارسال نشد.

**BLOCKED / NOT_RUN:** API زنده، Persian pronunciation/meter، تحلیل واقعی، DSP، اجرای چندقطعه‌ای، Suno، Work/Codex import، round-trip کامل handoff هشت‌بخشی و production storage/auth اجرا یا تأیید نشده‌اند.

## آزمون قابل‌بازتولید

```bash
node server/test-audio-intelligence.js
node server/test-task-update.js
node server/test-v6-regressions.js
node server/test-quality-gate.js
node server/test-cover-art.js
ASTRA_SCREENSHOT_DIR=reports/astra-audio node server/test-audio-responsive.js
COVER_ART_SCREENSHOT_DIR=reports/cover-art-lab node server/test-cover-art-responsive.js
node --check server/index.js
node --check server/openai-astra-audio.js
node --check server/audio-intelligence.js
node --check server/test-audio-intelligence.js
node --check server/test-audio-responsive.js
node --check v6/assets/js/app.js
git diff --check
```

هیچ provider پولی، Suno generation، deployment یا انتقال صدای واقعی انجام نشده است. وضعیت UI کلی V7 نیز `NOT ACCEPTED` باقی می‌ماند.
