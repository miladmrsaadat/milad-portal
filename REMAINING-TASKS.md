# کارهای باقی‌مانده و blockers — Music Studio V7

## Cover Art Lab

- اتصال Suno MCP/provider در این نشست موجود نیست. تولید و ویرایش واقعی تصویر، sync کتابخانه و credit balance واقعی unavailable هستند؛ هیچ درخواست یا هزینه‌ای انجام نشد.
- فعال‌سازی provider به اتصال حساب مجاز، runtime/schema آزموده و مجوز مستقل نیاز دارد. تا آن زمان UI باید `not_connected` / `manual_required` نشان دهد.
- مدل مرکزی، consent، upload خصوصی، validation/decode، revision/idempotency و چرخهٔ Draft → Candidate → Approved → Applied با suite synthetic آزموده شدند.
- آزمون پنج viewport و screenshotهای Cover Art در `VISUAL-COMPLIANCE.md` و `reports/cover-art-lab/` ثبت شده‌اند.
- هویت production، TLS، storage پایدار/رمزشده، retention و cross-device access در این اجرای محلی اعتبارسنجی نشدند.

## Astra Audio Intelligence

- برآورد UI از registry/rate card تاریخ‌دار، مقدار ورودی و خروجی و long-context را جدا می‌کند؛ این فقط تخمین token-cost مدل است و نرخ نامعلوم صفر فرض نمی‌شود.
- Adapter چندقطعه‌ای وجود ندارد. سرور فقط segment/offset را طرح می‌کند؛ slicing، dispatch، جمع‌بندی timestampها و offset rebasing باید با mock و fixture طولانی آزموده شوند.
- Direct Astra به credential اختصاصی server، policy مجاز، owner scope، رضایت تازهٔ transfer/payment و بودجهٔ کافی نیاز دارد. هیچ کلید عمومی محیط را fallback نکنید.
- اگر provider فایل را پذیرفته باشد اما receipt قابل‌خواندن ندهد، نتیجه `unknown_after_upload` است. فایل دوردست قابل شناسایی/پاک‌کردن نیست؛ privacy review دستی لازم است و retry خودکار ممنوع است.
- اگر حذف Files API شکست بخورد، analysis verified نمی‌شود. پیش از هر سیاست retry دستی، حذف/وضعیت remote باید بررسی شود.
- Suno MCP runtime schema، dispatcher و entitlement واقعی موجود نیست. v6.1 فقط preference است؛ قابلیت‌های تأییدنشده فعال نشوند.
- Work/Codex فقط manual export/reference دارد. result import، انتقال مجاز فایل و mapping نتیجه به project/version/checksum پیاده نشده‌اند.
- تحلیل صوت واقعی، pronunciation، DSP، candidate comparison و selection در این اجرا انجام نشدند.

## V7 و پذیرش بصری

- task/calendar/Quick Capture مسیرها از checkpointهای قبلی حفظ شده‌اند؛ این ادامه آزمون دو-client/offline/restart را دوباره انجام نداد.
- Cover Art Lab و Astra panel در پنج viewport smoke شدند؛ این به‌تنهایی accessibility/device QA یا پذیرش بصری کل Portal نیست.
- چهار composition مصوب Home، Dashboard landscape/portrait و Music Library باید با صفحات کامل مقایسه شوند؛ sign-off مالک باقی است و Visual Lock کلی `NOT ACCEPTED` است.
- Sara، Mission Builder، Prompt Hub، Tool Center/Paperclip، Film/OpenMontage، native Command QA و import snapshot خصوصی خارج از تغییر Cover Art هستند.

## اقدام‌های بعدی مالک

1. اتصال Suno را فقط پس از دسترسی connector/runtime و مجوز مستقل حساب انجام دهد؛ تا آن زمان generation/edit/sync خاموش بمانند.
2. پیش از انتقال فایل واقعی، هویت production، TLS، storage، retention و privacy review را تأیید کند.
3. multi-segment audio adapter و Work/Codex result import را مستقل تکمیل و بیازماید.
4. visual comparison کل V7، accessibility/device QA و sign-off مالک را انجام دهد.
5. suiteهای V7 و native وابسته به دستگاه/منابع مجاز را اجرا کند.

هیچ provider زنده، پرداخت، Suno generation، انتقال موسیقی خصوصی، انتشار عمومی، merge به `main`، تغییر مجوز یا force-push انجام نشد.
