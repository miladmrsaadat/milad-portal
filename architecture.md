# معماری Portal V7 — دموی عمومی Manus

این نسخه ادامهٔ همان رابط Portal V7 است: رابط ایستا در `v6/` و API مبتنی بر Node.js داخلی در `server/index.js`. ساخت برنامهٔ دوم یا اتصال به پایگاه داده انجام نمی‌شود.

## حالت عمومی

- حالت فقط در صورت برقرار بودن هم‌زمان `NODE_ENV=production` و `MILAD_V7_MODE=public-demo` فعال است.
- backend برای هر پاسخ خواندنی یک fixture ساختگی تازه از `server/public-demo-data.js` می‌سازد؛ مسیرهای DB و audit در این حالت فراخوانی نمی‌شوند.
- رابط عمومی به `assets/js/public-demo-data.js` سوئیچ می‌کند. `assets/js/data.js` شامل داده‌های واقعی/غیرنمایشی است و در Docker image حذف می‌شود؛ static allowlist هم دسترسی مستقیم به آن و اسناد خارج از `assets/` را می‌بندد.
- API بدون احراز هویت فقط fixtureهای عمومی را می‌خواند. هر متدی جز `GET` در کل سطح `/api/` پیش از handlerها با `405` رد می‌شود؛ `persistDb` نیز guard مستقل دارد.
- حافظهٔ محلی و sessionStorage در مرورگر فقط in-memory هستند؛ IndexedDB غیرفعال، ورودی فایل قفل، درخواست‌های `fetch` بیرونی یا غیر-GET مسدود و پیوندهای خارجی از کلیک کاربر جلوگیری می‌شوند.
- هیچ پایگاه داده، file upload، ذخیره‌سازی پایدار، provider call، analytics داخل برنامه یا API key لازم نیست. وضعیت Analytics میزبان باید جداگانه در پیکربندی WebDev بازبینی و پیش از انتشار خاموش باشد.
- هدرهای `X-Content-Type-Options`, `Referrer-Policy` و `Permissions-Policy` تنظیم می‌شوند. هدرهای frame-blocking اضافه نمی‌شوند تا Preview iframe سالم بماند.

## اجرای پیش‌نمایش و انتشار

Dockerfile از Node 22 Alpine و port پیش‌فرض `3000` استفاده می‌کند و listener را روی `0.0.0.0` تنظیم می‌کند. سلامت عمومی از `GET /api/v1/health` پاسخ می‌گیرد. `/manus-routes.json` ریشهٔ یگانهٔ hash-router را فهرست می‌کند. انتشار فقط پس از نمایش URL و محتوای نهایی و اخذ تأیید صریح انجام می‌شود.
