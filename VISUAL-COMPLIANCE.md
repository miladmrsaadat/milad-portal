# انطباق بصری Portal V7 — ۱۷ دسامبر ۲۰۲۶

## وضعیت پذیرش

**Visual Lock: `NOT ACCEPTED`.** چهار مرجع مصوب Home، Dashboard landscape، Dashboard portrait و Music library با تصاویر تازهٔ Preview بررسی شدند. ساختار Home، Dashboard و Music هنوز با مرجع‌ها اختلاف قابل‌توجه دارد. تأیید بصری مالک pending است.

Preview از پالت navy، blue و teal استفاده می‌کند و در viewportهای آزموده‌شده overflow افقی ندارد. این‌ها نکات مثبت بصری/فنی‌اند، اما جایگزین هم‌خوانی composition نیستند.

## مقایسهٔ چهار مرجع

| مرجع | آنچه در composition مصوب دیده می‌شود | وضعیت Preview |
|---|---|---|
| Home | آسمان سینمایی، stage مرکزی عوامل، عنوان و CTA نزدیک به مرکز، ردیف کارت‌های مستقیم و نوار شاخص‌ها | stage با محتوای ساختگی نمایش داده می‌شود، اما نسبت hero، تراکم، سطح‌بندی و focal point مصوب را بازسازی نمی‌کند. در دموی عمومی از تصویر خصوصی/هویت‌های واقعی استفاده نشده و نشان خنثی جایگزین است. |
| Dashboard landscape | sidebar راست، کارت Sara در بالا، شبکهٔ ماژول‌ها، تقویم و ثبت سریع هم‌سطح، آمار و فهرست‌های فشرده | ابزارها و نمودارها موجودند، اما ترتیب، تراکم و نسبت‌های شبکه با مرجع یکسان نیست؛ چیدمان فعلی طولانی و کم‌تراکم‌تر است. |
| Dashboard portrait | نوار ناوبری افقی بالا، Sara و کارت‌های ماژول در دو ستون، ردیف‌های آماری و پروژه‌ای عمودی | در تصویر 1080×1920 نوار ناوبری ظاهر می‌شود، اما ساختار کارت‌ها، تراکم، اولویت محتوا و الگوی دو ستونهٔ مرجع کامل بازتولید نشده است. |
| Music library | خلاصهٔ پخش، شمارنده‌ها، جست‌وجو و فیلترها، و شبکهٔ چندردیفهٔ کارت‌های کاورمحور | صفحه فعلی طولانی‌تر و فرم‌محور است. Grid فشردهٔ کاورهای مصوب دیده نمی‌شود؛ مسیر New Music و دو workflow نگه داشته شده‌اند. |

## شواهد route و responsive

آزمون `server/test-preview-route-acceptance.js` در ۱۷ دسامبر ۲۰۲۶ روی Preview اجرا شد. ۳۰ ترکیب شش route و پنج viewport همگی PASS بودند. همهٔ ۱۵ دستهٔ News قابل بازشدن بودند. Tab focus قابل‌مشاهده بود و `prefers-reduced-motion` فعال شد. در این suite درخواست بیرونی یا asset خصوصی مشاهده نشد و هیچ routeای overflow افقی نداشت.

خروجی تفصیلی در [`preview-route-acceptance.json`](reports/test-runs/2026-12-17/preview-route-acceptance.json) است. آزمون مرورگر جداسازی Public Demo در [`public-demo-browser.json`](reports/test-runs/2026-12-17/public-demo-browser.json) ثبت شده است.

### Screenshots

- Home: [1920×1080](reports/preview-acceptance/HOME-1920x1080-FULL.png) · [1440×900](reports/preview-acceptance/HOME-1440x900-FULL.png) · [1080×1920](reports/preview-acceptance/HOME-1080x1920-FULL.png) · [390×844](reports/preview-acceptance/HOME-390x844-FULL.png) · [360×800](reports/preview-acceptance/HOME-360x800-FULL.png)
- Dashboard: [1920×1080](reports/preview-acceptance/DASHBOARD-1920x1080-FULL.png) · [1440×900](reports/preview-acceptance/DASHBOARD-1440x900-FULL.png) · [1080×1920](reports/preview-acceptance/DASHBOARD-1080x1920-FULL.png) · [390×844](reports/preview-acceptance/DASHBOARD-390x844-FULL.png) · [360×800](reports/preview-acceptance/DASHBOARD-360x800-FULL.png)
- News: [1440×900](reports/preview-acceptance/NEWS-1440x900-FULL.png) · [390×844](reports/preview-acceptance/NEWS-390x844-FULL.png)
- Command: [1440×900](reports/preview-acceptance/COMMAND-1440x900-FULL.png) · [390×844](reports/preview-acceptance/COMMAND-390x844-FULL.png)
- Music: [1920×1080](reports/preview-acceptance/MUSIC-1920x1080-FULL.png) · [1440×900](reports/preview-acceptance/MUSIC-1440x900-FULL.png) · [1080×1920](reports/preview-acceptance/MUSIC-1080x1920-FULL.png) · [390×844](reports/preview-acceptance/MUSIC-390x844-FULL.png) · [360×800](reports/preview-acceptance/MUSIC-360x800-FULL.png)

## کار لازم برای visual acceptance

1. اصلاح ساختاری بر پایهٔ همین چهار مرجع در برنامهٔ فعلی؛ بدون ساخت اپ موازی و بدون از دست دادن مسیرهای News و workflowهای Music.
2. حفظ نشان و دادهٔ خنثی/ساختگی در Public Demo و نگه‌داشتن assetهای خصوصی فقط در حالت خصوصی.
3. اجرای screenshot comparison و تعامل مجدد در پنج viewport.
4. بازبینی تصاویر از سوی مالک و ثبت تأیید صریح؛ تا آن زمان وضعیت `NOT ACCEPTED` باقی می‌ماند.

آزمون screen reader، touch روی دستگاه واقعی، performance/GPU و native application QA در این اجرا انجام نشدند.
