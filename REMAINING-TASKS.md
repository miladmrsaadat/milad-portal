# کارهای باقی‌مانده و blockers — V7 و Astra

## Astra Audio Intelligence

- Adapter چندقطعه‌ای وجود ندارد. سرور فقط segment/offset را طرح می‌کند؛ slicing، dispatch، جمع‌بندی timestampها و offset rebasing باید با mock و fixture طولانی آزموده شوند.
- Direct Astra به credential اختصاصی server، policy مجاز، owner scope، رضایت تازهٔ transfer/payment و بودجهٔ کافی نیاز دارد. هیچ کلید عمومی محیط را fallback نکنید.
- اگر provider فایل را پذیرفته باشد اما receipt قابل‌خواندن ندهد، نتیجه `unknown_after_upload` است. فایل دوردست قابل شناسایی/پاک‌کردن نیست؛ privacy review دستی لازم است و retry خودکار ممنوع است.
- اگر حذف Files API شکست بخورد، analysis verified نمی‌شود. پیش از هر سیاست retry دستی، حذف/وضعیت remote باید بررسی شود.
- Suno MCP runtime schema، dispatcher و entitlement واقعی موجود نیست. v6.1 فقط preference است؛ Max Mode، Wild و sliderها تا قابلیت runtime تأییدنشده، فعال نشوند.
- Work/Codex فقط manual export/reference دارد. result import، انتقال مجاز فایل و mapping نتیجه به project/version/checksum پیاده نشده‌اند.
- full round-trip قالب `SUNO PRODUCTION HANDOFF v1.0` شامل lyrics/settings/reference در این ادامه اجرا نشد. workflowهای `production_only` و `full_songcraft` باید حفظ شوند.
- آزمون player با WAV سکوت مصنوعی بود. تحلیل واقعی، pronunciation، DSP، candidate comparison و selection انجام نشده‌اند.
- هویت production، storage پایدار/رمزشده، retention، backup/restore و cross-device access تأیید نشده‌اند.

## V7 و پذیرش بصری

- آزمون‌های task/calendar/Quick Capture از checkpoint قبلی حفظ شدند؛ در این ادامه E2E آن مسیرها، offline/restart دو client یا attachment binary دوباره اجرا نشد.
- پنل Astra در پنج viewport responsive smoke شد. مقایسهٔ چهار PNG مرجع، کلیهٔ صفحه‌های V7، accessibility، reduced-motion و performance measurement باقی‌اند.
- Sara، Mission Builder، Prompt Hub، Tool Center/Paperclip، Film/OpenMontage، native Command QA و import snapshot خصوصی ۱۵۲ رکورد خارج از این تغییرند.

## اقدام‌های بعدی

1. تکمیل multi-segment adapter و offset tests پیش از هر live use.
2. ساخت Work/Codex result import و round-trip مستقل handoff.
3. اتصال Suno فقط پس از کشف schema رسمی، capability و مجوز حساب.
4. production identity/storage/security review پیش از انتقال هر فایل واقعی.
5. اجرای visual comparison، accessibility/device QA و sign-off مالک.
6. اجرای suiteهای V7 و native که به منابع و دستگاه‌های مجاز وابسته‌اند.

هیچ provider زنده، پرداخت، تولید Suno، انتشار عمومی، merge به `main`، تغییر مجوز یا انتقال موسیقی خصوصی انجام نشد.
