# گزارش یکپارچهٔ ادامهٔ V7 — Portal

تاریخ: ۱۵ دسامبر ۲۰۲۶

## نتیجه

در این ادامه اصلاحات task registry و alias پروژه تکمیل شد، ۱۵ check backend موفق شدند و Calendar و Quick Capture در E2E مرورگری با server synthetic آزموده شدند. scope کامل V7 یا visual lock پذیرفته‌شده نیست: compositionهای چهار مرجع پیاده نشده‌اند و ماژول‌های متکی به منبع/دسترسی/دستگاه بیرونی مسدود یا اجرا‌نشده‌اند.

## مخزن و checkpoint

- مخزن: `miladmrsaadat/milad-portal`
- شاخه: `integration/manus-unified-v7`
- checkpoint ورودی: `c43166e30997c8b6f02c7083499e0ba40f0c69d6`
- commit پیاده‌سازی کد: `3f24ed63b2cb28e3e4b063ea2fbbe2fde9de01b2`؛ commit گزارش اولیه: `3fa4df0ff2361fd787058abebb5cde05f4273a67`.
- هیچ merge به `main`، deployment عمومی یا provider پولی انجام نشده است.

## تغییرهای انجام‌شده

- server task شناسهٔ پایدار می‌پذیرد، `sourceProjectId` را نگه می‌دارد و مبدأ بدون alias صریح را رد می‌کند.
- route نسخه‌دار `/api/v1/project-aliases` در OpenAPI آمده و reconciliation را با revision و idempotency ثبت می‌کند.
- OpenAPI `TaskCreate` با validator سرور همگام شد؛ kind/status/category/priority، dueDate، metadata پیوست و source-project mapping را پوشش می‌دهد.
- کلاینت task sync outbox محلی، retry با operation ID ثابت، payload snapshot ثابت، revision conflict recovery و حفظ رکورد دارای project mismatch دارد.
- Quick Capture due date و attachment محلی دارد. پیوست binary به backend فرستاده نمی‌شود و این محدودیت به‌صورت manual-required باقی است.
- تقویم task بدون مسئول می‌سازد. assignment تکراری شناسهٔ operation حذف شد.
- tokenهای پایهٔ رنگ به navy/blue/emerald اصلاح شدند؛ این تغییر جای composition مرجع‌ها را نگرفت.

## آزمون‌ها

**PASS:** `node --check server/index.js`, `node --check v6/assets/js/app.js`, `node --check server/test-quality-gate.js`, `git diff --check`.

**PASS:** `node server/test-quality-gate.js` → `QUALITY_GATE_PASS`. پانزده check شامل negative/scoped auth، schema، concurrent write، payload-bound idempotency، stable task ID، project reconciliation، calendar-unassigned، persistence/recovery و security gateهای محلی.

**PASS — browser E2E synthetic:** Calendar و Quick Capture در Chromium با پروفایل و runtime جداگانه task ساختند؛ هر دو رکورد در API سرور با همان ID، موعد درست و مسئول `null` دیده شدند و outbox خالی ماند. این آزمون دو ورودی خالی نامعتبر را پیدا کرد؛ client اکنون `responsibleAgent` و `notes` را به‌صورت `null` می‌فرستد. هیچ رکورد این آزمون وارد Git نشد.

**LOCAL TESTED محدود:** Chromium/CDP تصاویر Dashboard را در 1920×1080، 1440×900، 1080×1920، 390×844 و 360×800 تولید کرد. DOM width در هیچ viewportی از عرض صفحه بیشتر نبود. این اندازه‌گیری accessibility یا کارکرد کنترل‌ها را ثابت نمی‌کند.

**NOT RUN:** offline/reconnect، duplicate submit، reload/restart، دو client، ویرایش پس از sync، keyboard/touch، reduced-motion و console assertion مستقل.

## تفکیک پذیرش

| وضعیت | محدوده |
|---|---|
| **WORKING VERIFIED (backend local)** | schema/OpenAPI task، stable ID، explicit alias، idempotency payload-bound، revision check، persistence/recovery و security gateهای synthetic. |
| **LOCAL TESTED** | syntax، quality gate، بارگذاری Chromium در پنج viewport و عدم horizontal overflow در سنجش DOM. |
| **PARTIAL** | outbox/retry، Quick Capture، تقویم و Music Studio در کد؛ مسیرهای تعاملی و خطاها کامل پوشش داده نشدند. |
| **BLOCKED** | انتقال امن binary attachment؛ real audio/provenance موسیقی؛ provider/dispatch بیرونی؛ منابع مستقل و دستگاه‌های Sara/Command. |
| **NOT ACCEPTED** | انطباق کامل چهار مرجع و sign-off مالک؛ shared registry/auth production readiness و cross-client readiness. |
| **NOT RUN** | Sara live/native QA، Suno، OpenMontage، private registry import، Paperclip، Prompt Hub official ingestion، Film و Command native. |

## پیش‌نمایش و اجرای محلی

سرور محلی Node را با `node server/index.js` در حالت development اجرا کنید و `HOST`, `PORT`, `MILAD_RUNTIME_DIR` را برای محیط خود تعیین کنید. Synthetic auth فقط برای آزمون توسعهٔ صریح است و احراز هویت production فراهم نمی‌کند. مسیر پیش‌نمایش: `http://127.0.0.1:4173/#/dashboard`. Quality gate: `node server/test-quality-gate.js`.

Screenshotها در `/tmp/v7-shots/` sandbox نگهداری می‌شوند و داخل Git نیستند، چون صفحه ممکن است متن taskهای موجود را نشان دهد. screenshotهای مرورشده: `desktop-1440x900.png`, `mobile-360x800.png`, `portrait-1080x1920.png`.

## ریسک‌ها و اقدامات بعدی

۱. تکمیل browser E2E برای retry/offline/reload/restart، revision conflict، project alias و دو client؛ create/sync پایهٔ Calendar و Quick Capture موفق شد.
۲. اثبات حفظ و همگام‌سازی ویرایش task پس از ایجاد؛ merge فعلی آزمون browser چندنویسنده‌ای ندارد.
۳. پیاده‌سازی storage خصوصی باینری با authorization، signature validation، hash، retention و rollback.
۴. ساخت چهار composition از مرجع‌ها؛ screenshot فعلی همچنان ساختار قدیمی دارد و بصری پذیرفته نیست.
۵. بازیابی منبع Music/Sara/Film/Command با commit/hash مجاز و آزمون handoff با fixture synthetic.
۶. اجرای import خصوصی فقط بعد از backup مجاز، dry-run، duplicate/conflict review و rollback.

جزئیات در `IMPLEMENTATION-STATUS.md`, `TEST-RESULTS.json`, `VISUAL-COMPLIANCE.md`, `REMAINING-TASKS.md` و `NEXT-AGENT-HANDOFF.md` هستند.
