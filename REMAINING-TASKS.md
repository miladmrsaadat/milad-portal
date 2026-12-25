## Owner review 6 · 1c51fb85ff0d61f2152696b230ba3a9b5967459a

Open gates include final owner visual signoff, screen readers and physical audio, production identity and migration rollback, provider permissions, signed returns and billing reconciliation, licensed news, unaligned subtitles and dubbing, independent engineering review, native clients and the separate Studio export. Keep Caveira disabled. No public release.

Earlier records follow.

# وضعیت فعلی 790bac1

[گزارش فنی](qa/v7/README.md) و [جدول پذیرش](qa/v7/acceptance.csv) به‌روز شدند. این نسخه ورودی پنل مستقل، مقایسهٔ مسیرهای تولید، تحلیل آکوستیک و مرور کتابخانهٔ محلی را اضافه می‌کند. تصویر کلید ورود در entry، مقایسهٔ عمومی در before و after و خروجی‌های سنجش مصنوعی در synthetic بستهٔ بازبینی هستند.

طبق آخرین دستور مالک، پنل مستقل شامل تبدیل متن به صوت و ابزارهای جداست. فعلاً فقط یک ورودی در خانه و قاب هم‌سبک مجاز است. تسک‌ها، اطلاعات و کتابخانهٔ آن را نخوانید، همگام یا ادغام نکنید. پس از تست دو سمت و درخواست تازهٔ مالک، هم‌پوشانی احتمالی تسک‌ها و پرامپت‌های چندمنبعی Suno، تصویر، ویدیو و نرم‌افزار را بررسی کنید. بررسی آینده باید نسخه‌ها و منابع را حفظ کند. اکنون هیچ حذف یا رفع تکرار بین دو پنل انجام نمی‌شود. وضعیت مطالب قبلی در ادامه تاریخی است.

# تطبیق رفرنس‌ها و اجرای بندهای باز · bb62b31

[راهنمای اجرا و بازیابی](qa/v7/README.md) و [جدول پذیرش](qa/v7/acceptance.csv) مبنای فعلی هستند. کلیدهای ورودی با مدل سه‌بعدی چرخشی روی Canvas رسم می‌شوند. پوشه‌ها از لایه‌های CSS با پرسپکتیو استفاده می‌کنند. تست listening.py کاور مستقل، موقعیت همگام، حرکت بین دو خروجی و حفظ عنوان را با دو فایل مصنوعی بررسی می‌کند. تطابق کامل با همهٔ رفرنس‌ها، محتوای واقعی Suno، سرویس پولی و سخت‌افزار واقعی هنوز تأیید نشده‌اند. برای تاریخچهٔ مراحل قبل به بخش‌های زیر رجوع کنید.

# ادامهٔ R3 در 5f82fba

بازیابی مستقل فایل‌های WAV و MP4 و جلد و آزمون قطع درخواست متنی محلی انجام شد. کارهای باقیمانده شامل رفع محدودیت‌های گزارش قبلی، تطبیق رسید واقعی، پوشش لاگ جداگانه و رمزگذاری فضای فعال است.

---

# V7 · R3 · 2026-12-18

ابتدا بازیابی صف و فایل‌ها و تأیید دقیق نسخه را تست کنید. سپس نوبت تکمیل گردش‌های آهنگ‌سازی، اصلاحات و نتیجهٔ Suno، تدوین چندمنبعی و دوبله، مستقل‌سازی QA مهندسی، خبر زمان‌بندی‌شده، پرامپت‌ها، اطلس، اتصال واقعی دستگاه‌ها، صدا و سارا است. رمزنگاری، مدیریت کلید، TLS واقعی، ثبت هزینهٔ قطعی و آزمون‌های تولید هنوز بازند. Caveira خاموش بماند.

نسخهٔ محصول `5a489399acdb259a18ee8c66f6eff7966423c889` و [ماتریس](qa/v7/acceptance.csv) مبنای فعلی‌اند. مطالب پایین سوابق تاریخی هستند.

---

# کارهای باقی‌مانده و وابستگی‌های بیرونی Portal V7

تاریخ وضعیت: ۱۶ دسامبر ۲۰۲۶. وضعیت‌های این فهرست از آزمون‌های محلی و محدودیت‌های فعلی همین checkpoint استخراج شده‌اند.

## وابستگی‌های provider و داده

- **Suno — `BLOCKED`:** اتصال MCP/provider، schema/runtime و entitlement حساب تأیید نشده‌اند. تولید/ویرایش کاور، library sync و اعتبار واقعی فعال نیستند. هیچ درخواست یا هزینه‌ای انجام نشد.
- **Astra/OpenAI — `MOCK` برای adapter و `UNKNOWN` برای entitlement:** suite قرارداد محلی را آزموده است؛ حساب، کلید مجاز اختصاصی، billing و inference زنده بررسی نشده‌اند. تکمیل adapter چندقطعه‌ای، بودجهٔ کامل پیش از dispatch، reconciliation و واردکردن نتیجهٔ Work/Codex مستقل باقی‌اند.
- **Google optional models — فقط `DOCUMENTED`:** مدل‌ها، redirectها، نرخ‌ها و lifecycle از مستندات رسمی ثبت شده‌اند؛ runtime، region و دسترسی حساب `UNKNOWN` هستند. `chat-latest` alias متحرک است و مسیر مدل زنده نباید از روی نام/اشتراک فرض شود.
- **دادهٔ خصوصی و historyهای مالک:** هیچ snapshot یا موسیقی واقعی به Git وارد نشده است. هر import به مجوز مالک، preview، hash، نگاشت stable ID و آزمون idempotency/recovery نیاز دارد.

## سرویس و زیرساخت

- **هویت و امنیت production — `NOT_RUN`:** auth واقعی، TLS، رمزنگاری، storage پایدار، retention، backup/restore در محیط production و دسترسی چنددستگاهی بررسی نشدند.
- **Sara و کلاینت‌های native — `NOT_RUN`:** گفت‌وگوی زنده، میکروفن/صوت، دستگاه Android/Windows، reconnect، revocation و اشتراک وضعیت واقعی آزموده نشدند.
- **Milad Command — `NOT_RUN`:** آزمون native روی دستگاه، pairing و sync با Gateway انجام نشد.
- **Film Studio — `BLOCKED`:** سورس معتبر و مجوز استفاده/انتقال روشن نیست. نامزد مورد بررسی private است و releaseهای رسانه/checkpoint دارد، اما کد ریشه‌ای/مجوز ادغام قابل تأیید نبود؛ کپی یا ادغام انجام نشد. برای ادامه مالک باید مخزن/commit و حقوق ادغام را مشخص کند.
- **Work/Codex، Tool Center و Prompt Hub — `NOT_RUN`:** runtimeها، نتیجهٔ remote و import مجاز در این اجرا موجود نبودند.

## Music و آزمون‌های دامنه‌ای

- **Cover Art Lab — `LOCAL TESTED`:** قرارداد target-v2، checksum و consent وابسته به target، و history/apply جدا برای هر نسخه آزموده شدند. اتصال provider و sync واقعی `BLOCKED` است.
- **Astra — `LOCAL TESTED` با adapter `MOCK`:** تخمین UI هزینهٔ input/output را جدا نشان می‌دهد. `estimateInputCostUsd` به‌تنهایی input-only است؛ هیچ‌کدام صورتحساب واقعی نیست.
- **Persian Music Intelligence — `LOCAL TESTED`:** catalog/preflight محلی و ۱۵ آزمون گذشتند؛ listening واقعی، داوری متخصص، تلفظ یا ارزیابی DSP انجام نشد.
- **task/calendar چندکلاینت و offline — `NOT_RUN` در این ادامه:** suiteهای فعلی شامل quality gate/task update هستند، نه تکمیل matrix دستگاه و بازیابی offline در دو کلاینت.

## پذیرش بصری و دسترس‌پذیری

- **Visual Lock — `NOT ACCEPTED`:** ۱۵ تصویر Home، Dashboard و Music در پنج اندازه ثبت شده‌اند؛ overflow افقی دیده نشد. Home با stage/hero تصویر مصوب هم‌چینش نیست. Dashboard در landscape و portrait ترکیب و ناوبری تصویرهای مصوب را بازتولید نمی‌کند. Music همچنان صفحهٔ طولانی و فرم‌محور است، نه کتابخانهٔ فشردهٔ کاورمحور. جزئیات و تصاویر: [`VISUAL-COMPLIANCE.md`](VISUAL-COMPLIANCE.md).
- آزمون keyboard/focus، screen reader، touch روی دستگاه واقعی، reduced-motion، contrast و performance کامل اجرا نشد.
- sign-off نهایی مالک پس از اصلاح composition و QA واقعی لازم است.

## اقدام‌های مالک برای رفع blockers

1. اتصال مجاز provider و runtime/schema واقعی را فراهم کند؛ برای هر عملیات بیرونی، مجوز و سقف هزینه جدا بماند.
2. منبع و مجوز Film Studio را به‌صورت صریح معرفی کند یا آن را خارج از ادغام نگه دارد.
3. محیط staging/production و سیاست auth، TLS، نگهداری و retention را انتخاب و برای آزمون مجاز کند.
4. سورس/کلاینت مجاز Sara و Command، Work/Codex bridge و dataset خصوصی را جداگانه مجاز کند.
5. compositionهای تصویری را بازبینی کند؛ تا پایان visual، accessibility و device QA، وضعیت `NOT ACCEPTED` باقی بماند.

هیچ پرداخت، provider زنده، انتقال رسانهٔ خصوصی، deployment عمومی، merge به `main`، تغییر مجوز یا force-push انجام نشده است.


## بازبینی closeout — ۱۷ دسامبر ۲۰۲۶

آزمون route acceptance، News Hub، مسیر خصوصی News و جداسازی مرورگر Public Demo در Preview اجرا شدند و PASS شدند. شواهد تازه در `reports/test-runs/2026-12-17/` ثبت شده است. پنج viewport نیز برای Home، Dashboard، News، Command و Music بررسی شدند.

Visual Lock هنوز `NOT ACCEPTED` است. مقایسهٔ مستقیم چهار مرجع با screenshots تازه نشان می‌دهد که Home و ساختار دو حالت Dashboard و Music به composition مصوب نرسیده‌اند. مالک هنوز screenshots را تأیید نکرده است.

Preview حالت `public-demo` دارد و `auto_publish=false` است. امنیت scan پلتفرم `BLOCKED_UPGRADE_REQUIRED` مانده است؛ انتشار یا دورزدن scan انجام نشود. آزمون production auth/TLS/storage، دستگاه‌های واقعی و native Sara/Command، دسترس‌پذیری screen reader و performance/GPU همچنان اجرا نشده‌اند. مجوز سورس Film Studio و entitlement providerهای بیرونی نیز باز هستند.

ترتیب ادامه: رفع شکاف‌های composition در برنامهٔ موجود، اجرای visual/accessibility QA، درخواست تأیید تصویری مالک، و جداگانه رسیدگی به scan و الزامات زیرساختی پیش از هر انتشار عمومی.
