# گزارش ادغام Cover Art Lab در Music Studio موجود Portal V7

تاریخ: ۱۶ دسامبر ۲۰۲۶

Cover Art Lab به Music Studio موجود Portal V7 اضافه شد و داده‌های کاور را در registry مرکزی پروژه نگه می‌دارد. آزمون API و UI با دادهٔ synthetic/mock گذشت. Suno در این نشست متصل نیست؛ تولید، ویرایش provider، sync کتابخانه و اعتبار واقعی ناموجود یا unavailable باقی مانده‌اند.

## مخزن و شاخه

- مخزن: `miladmrsaadat/milad-portal`
- remote: `origin` → `https://github.com/miladmrsaadat/milad-portal.git`
- شاخه: `integration/manus-unified-v7`
- checkpoint مورد درخواست (`c43166e30997c8b6f02c7083499e0ba40f0c69d6`) در تاریخچهٔ شاخه است.
- پیش از این تغییر، HEAD محلی و remote برابر `deae77dec080736b07ab33f37a17912a98a5bb55` بود.
- PR موجود [#7](https://github.com/miladmrsaadat/milad-portal/pull/7) باز و Draft است و به `main` اشاره می‌کند. این کار merge نشده است.
- reset، force-push، deployment و merge به `main` انجام نشد.

## یکپارچگی و مدل داده

رابط در Music Studio موجود قرار دارد. دکمهٔ **New Cover** از Music Studio، کارت آهنگ، پنل handoff صوت و registry پروژهٔ موسیقی در دسترس است. گالری داخلی تاریخچهٔ draftها و candidateها را نشان می‌دهد.

سرور scope مستقل `music:covers` و مسیرهای API برای capabilities، ثبت asset، draft/candidate، تأیید و apply دارد. `coverAssets`، `coverCandidates` و `coverApplications` در مدل مرکزی نگهداری می‌شوند. metadata وضعیت، prompt اصلی و بهبودیافته، mode، نسبت تصویر، نوع کار، referenceها، timestampها، منبع، وضعیت sync و شناسهٔ آهنگ/کاور را در بر می‌گیرد.

چرخهٔ `Draft → Candidate → Approved → Applied` با revision و idempotency کنترل می‌شود. ویرایش، candidate تازه با parent می‌سازد و اصل را overwrite نمی‌کند. Apply فقط پس از تأیید انجام می‌شود؛ تغییر آهنگ یک pointer افزایشی می‌سازد و `coverUrl` و سابقهٔ قبلی را دست‌نخورده می‌گذارد. جایگزینی کاور جاری نیازمند شناسهٔ صریح همان کاور است.

رابط prompt قابل ویرایش و helper محلی دارد. انتخاب‌ها شامل Fast، Standard و Max، نسبت‌های 1:1، 9:16 و 16:9 و حداکثر چهار reference دارای role هستند. upload فقط پس از رضایت ذخیره‌سازی و اتصال به پروژهٔ canonical پذیرفته می‌شود. آزمون، MIME/signature و extension را بررسی کرد، تصویر را با `ffprobe`/`ffmpeg` decode کرد و asset خصوصی را با مجوز `0600` نگه داشت.

## وضعیت اتصال Suno

رابط connection، provider/MCP، وضعیت sync و زمان آخرین sync را نشان می‌دهد. شمار اعتبار واقعی در دسترس نیست و با `null`/«ناموجود» نمایش داده می‌شود. تولید، ویرایش provider و library sync روی `not_connected` / `unavailable` باقی می‌مانند. دادهٔ واردشده به‌صورت دستی نیز ادعای تأیید Suno ندارد. هیچ درخواست Suno، انتقال فایل خصوصی یا مصرف اعتباری انجام نشد.

کنترل‌های mode، نسبت تصویر، تعداد referenceها، prompt helper و edit غیرمخرب با قابلیت‌های مستندشدهٔ Suno Visuals هم‌راستا هستند [1] [2]. اتصال MCP نیازمند اتصال و تأیید حساب کاربر در یک assistant پشتیبانی‌شده است [3]. جزئیات و مراجع در [یادداشت بررسی قابلیت Suno](v6/docs/SUNO-VISUALS-CAPABILITY-VERIFICATION.md) آمده است.

## آزمون و شواهد

| آزمون | نتیجه |
|---|---|
| `node server/test-cover-art.js` | PASS؛ scope/auth، رضایت، decode تصویر، binding پروژه، چهار role مرجع، mode/ratio، revision/idempotency، وضعیت‌ها، apply و replacement، حفظ سابقه، مجوز asset `0600` و صفر provider call. |
| `COVER_ART_SCREENSHOT_DIR=reports/cover-art-lab node server/test-cover-art-responsive.js` | PASS در `1920×1080`، `1440×900`، `1080×1920`، `390×844` و `360×800`؛ overflow صفر و درخواست Suno صفر. |
| `node server/test-audio-intelligence.js` | `AUDIO_INTELLIGENCE_TEST_PASS`؛ regression قابلیت Astra موجود. |
| `node server/test-quality-gate.js` | `QUALITY_GATE_PASS`؛ ۱۵ کنترل موجود V7. |
| `node --check` برای فایل‌های Backend و UI، و `git diff --check` | PASS. |

Screenshotها با fixture رابط synthetic ساخته شده‌اند و بخشی از شواهد UI هستند. در این شاخه ثبت می‌شوند:

- [1920×1080](reports/cover-art-lab/COVER-ART-LAB-1920x1080.png)
- [1440×900](reports/cover-art-lab/COVER-ART-LAB-1440x900.png)
- [1080×1920](reports/cover-art-lab/COVER-ART-LAB-1080x1920.png)
- [390×844](reports/cover-art-lab/COVER-ART-LAB-390x844.png)
- [360×800](reports/cover-art-lab/COVER-ART-LAB-360x800.png)

## محدودهٔ پذیرش و blockers

**LOCAL TESTED:** registry، API و مسیر draft تا apply در runtime محلی synthetic؛ رابط در پنج viewport؛ آزمون‌های بالا.

**MOCK / UNAVAILABLE:** Suno provider، production connection، تولید و ویرایش واقعی، library sync و balance اعتبار.

**MANUAL REQUIRED:** اتصال حساب مجاز Suno و آزمون زنده فقط پس از فراهم‌شدن connector/runtime واقعی و مجوز مستقل مالک.

**NOT ACCEPTED در سطح کل V7:** screenshotهای این گزارش فقط پنل Cover Art را نشان می‌دهند. آن‌ها مقایسهٔ چهار composition مصوب، accessibility/device QA، performance کل Portal یا sign-off بصری مالک را ثابت نمی‌کنند. وضعیت کلی Visual Lock همچنان `NOT ACCEPTED` است.

هویت production، storage پایدار و TLS نیز در این اجرای محلی ارزیابی نشدند. جزئیات اقدام‌های بعدی در [فهرست blockers](REMAINING-TASKS.md) آمده است.

## References

[1]: https://help.suno.com/en/articles/14661313 "Suno image creation, settings, prompts, references, and editing"
[2]: https://help.suno.com/en/articles/14661121 "Suno Visuals overview and library"
[3]: https://help.suno.com/en/articles/14551425 "Suno MCP setup"
