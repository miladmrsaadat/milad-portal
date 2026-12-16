# گزارش نهایی ادامهٔ Portal V7

تاریخ: ۱۶ دسامبر ۲۰۲۶

این ادامه روی مخزن موجود و شاخهٔ `integration/manus-unified-v7` انجام شد؛ برنامهٔ تازه‌ای ساخته نشد. دو بخش Music به‌روزرسانی و آزموده شدند: قرارداد target-v2 در Cover Art Lab و مجموعهٔ Persian Music Intelligence. هم‌زمان suiteهای پایه، Astra، task update و responsive دوباره اجرا شدند. این گزارش **تکمیل کامل همهٔ الزامات V7 یا آمادگی انتشار را اعلام نمی‌کند**؛ ماژول‌های وابسته به provider، دستگاه، مجوز منبع یا پذیرش بصری هنوز باز هستند.

## مخزن، checkpoint و preview

- مخزن: [`miladmrsaadat/milad-portal`](https://github.com/miladmrsaadat/milad-portal)
- شاخه: `integration/manus-unified-v7`
- پایهٔ ادامه: `fddd6524a7d518cfa1f3c5662774bdf5ac1dc0fe`؛ commit این milestone `94822685d940571da7e9397940b16ecb647cdf85` روی همان شاخه push شد. checkpoint تاریخی `c43166e30997c8b6f02c7083499e0ba40f0c69d6` حفظ شده است.
- PR موجود [#7](https://github.com/miladmrsaadat/milad-portal/pull/7) باز و Draft است و به `main` هدف می‌گیرد. این کار merge نشده است.
- preview محلی در `http://127.0.0.1:4188` اجراست. مسیر `/api/v1/health` پاسخ HTTP 200 داد. این URL loopback مربوط به Sandbox است و deployment عمومی محسوب نمی‌شود.

برای اجرای محلی از ریشهٔ repository در حالت development و با registry تازه:

```bash
NODE_ENV=development MILAD_V7_MODE=synthetic MILAD_SYNTHETIC_TOKEN=local-preview PORT=4173 node server/index.js
```

سپس `http://127.0.0.1:4173` را باز کنید. این حالت برای دادهٔ synthetic و آزمون رابط است، نه مجوز production یا انتقال رسانهٔ خصوصی.

## Cover Art Lab: target مستقل برای هر نسخه

قرارداد به `milad-cover-art/2` ارتقا یافت تا project ID به‌جای song ID استفاده نشود. هر هدف کاور، پروژه، canonical song، provider/account/song ID، audio version، asset و checksum خود را دارد. رضایت ذخیره‌سازی و بررسی hash به همین target متصل است. تأیید، apply، history و replacement برای هدف‌ها جدا نگه داشته می‌شوند؛ یک نسخه نمی‌تواند ناخواسته کاور نسخهٔ دیگر را عوض کند.

پنل موجود، انتخاب نسخهٔ صوتی و provider و مقایسهٔ candidate/current را نشان می‌دهد. آزمون API تغییر هدف، hash/consent، جداسازی apply/history و revision/idempotency را با دادهٔ محلی بررسی کرد. suite responsive پنج اندازه را بدون overflow افقی گذراند.

وضعیت: `LOCAL TESTED`. تولید یا ویرایش واقعی، اتصال Suno، library sync و تراز اعتبار در دسترس نبودند. هیچ درخواست یا هزینهٔ Suno انجام نشد.

## Persian Music Intelligence و Astra

آزمون Persian Music Intelligence پانزده کنترل را گذراند. کاتالوگ/preflight محلی، منبع و provenance، قرارداد QA و حفظ دقیق lyrics بررسی شدند. این آزمون به معنی شنیدن آهنگ، داوری متخصص، تشخیص تلفظ، DSP یا تأیید رسمی Amard نیست.

Astra Audio Intelligence و UI آزموده شدند؛ adapter آزمون‌شده `MOCK` است. نرخ‌های مدل و lifecycle از مستندات رسمی استخراج شده‌اند و runtime/account entitlement همچنان `UNKNOWN` است. `chat-latest` یک alias متحرک است و صفحهٔ مدل، audio capability برای آن اعلام نمی‌کند [1]. نرخ `gpt-6.3-astra` به طول context و tier بستگی دارد [2] [3]. تخمین هزینهٔ helper قدیمی `estimateInputCostUsd` فقط input را پوشش می‌دهد؛ برآورد کلی درخواست در UI/server سقف output را هم در نظر می‌گیرد. هیچ‌یک صورتحساب واقعی نیستند.

تغییرهای مدل و cache در مستندات Google نیز ثبت شده‌اند. از جمله، redirectهای اعلام‌شده تا ۱۵ دسامبر و تغییر قیمت cache که برای ۱۲ ژانویهٔ ۲۰۲۷ اعلام شده، فقط مستندات‌اند؛ در این اجرا هیچ entitlement یا رفتار runtime تأیید نشد [4] [5] [6]. مدل‌های اختیاری Live، transcription و image generation نیز فعال نشدند [7] [8] [9] [10].

## آزمون‌ها

همهٔ suiteهای زیر در ۱۶ دسامبر ۲۰۲۶ اجرا شدند و PASS دادند:

| آزمون | نتیجه |
|---|---|
| `node server/test-quality-gate.js` | ۱۵ کنترل؛ PASS |
| `node server/test-task-update.js` | PASS |
| `node server/test-v6-regressions.js` | ۱۰ regression؛ PASS |
| `node server/test-audio-intelligence.js` | PASS؛ adapter mock، صفر فراخوانی زنده |
| `node server/test-audio-responsive.js` | پنج viewport؛ PASS، بدون overflow |
| `node server/test-cover-art.js` | PASS؛ قرارداد target-v2 و صفر درخواست Suno |
| `node server/test-cover-art-responsive.js` | پنج viewport؛ PASS، بدون overflow |
| `node server/test-persian-music-intelligence.js` | ۱۵ کنترل؛ PASS |
| `node --check` برای JavaScriptهای تغییرکرده و `git diff --check` | PASS |
| بررسی manifest full-page | ۱۵/۱۵ تصویر؛ PASS برای render/عرض، نه visual sign-off |

لاگ‌های خام در [`reports/test-runs/2026-12-16/`](reports/test-runs/2026-12-16/) هستند. manifest تصاویر در [`reports/screenshots/full-page/manifest.json`](reports/screenshots/full-page/manifest.json) است. نتایج machine-readable در [`TEST-RESULTS.json`](TEST-RESULTS.json) ثبت شده‌اند.

## Screenshotها و پذیرش بصری

پانزده تصویر full-page از سه route ثبت شدند. برای هر route، اندازه‌های `1920×1080`، `1440×900`، `1080×1920`، `390×844` و `360×800` وجود دارد:

- Home: [1920×1080](reports/screenshots/full-page/HOME-FULL-1920x1080.png) · [1440×900](reports/screenshots/full-page/HOME-FULL-1440x900.png) · [1080×1920](reports/screenshots/full-page/HOME-FULL-1080x1920.png) · [390×844](reports/screenshots/full-page/HOME-FULL-390x844.png) · [360×800](reports/screenshots/full-page/HOME-FULL-360x800.png)
- Dashboard: [1920×1080](reports/screenshots/full-page/DASHBOARD-FULL-1920x1080.png) · [1440×900](reports/screenshots/full-page/DASHBOARD-FULL-1440x900.png) · [1080×1920](reports/screenshots/full-page/DASHBOARD-FULL-1080x1920.png) · [390×844](reports/screenshots/full-page/DASHBOARD-FULL-390x844.png) · [360×800](reports/screenshots/full-page/DASHBOARD-FULL-360x800.png)
- Music: [1920×1080](reports/screenshots/full-page/MUSIC-FULL-1920x1080.png) · [1440×900](reports/screenshots/full-page/MUSIC-FULL-1440x900.png) · [1080×1920](reports/screenshots/full-page/MUSIC-FULL-1080x1920.png) · [390×844](reports/screenshots/full-page/MUSIC-FULL-390x844.png) · [360×800](reports/screenshots/full-page/MUSIC-FULL-360x800.png)

ارزیابی composition همچنان **`NOT ACCEPTED`** است. Home از نظر hero/stage با تصویر مصوب فرق دارد. Dashboard افقی و عمودی ترکیب و ناوبری مرجع را بازتولید نمی‌کند. Music به‌جای کتابخانهٔ فشرده و کاورمحور، صفحه‌ای بلند و فرم‌محور است. جزئیات و پنج screenshot هر پنل در [`VISUAL-COMPLIANCE.md`](VISUAL-COMPLIANCE.md) آمده است.

## Blockerهای بیرونی و کارهای اجرا‌نشده

- اتصال و entitlement واقعی Suno، Astra/OpenAI و Google اختیاری تأیید نشده‌اند؛ عملیات provider اجرا نشد.
- سورس Film Studio و حقوق انتقال/ادغام آن روشن نیستند؛ کدی از repository خارجی کپی نشد.
- production auth، TLS، رمزنگاری، storage پایدار، retention، دو-client/offline و انتقال دادهٔ واقعی آزموده نشدند.
- Sara/native clients، Milad Command، Film render، Prompt Hub، Tool Center، Work/Codex import و snapshot خصوصی آزمون پذیرش ندارند.
- آزمون کامل keyboard/focus، screen reader، reduced-motion، دستگاه واقعی و performance اجرا نشده است.
- visual sign-off مالک هنوز دریافت نشده است.

فهرست اقدام‌های لازم در [`REMAINING-TASKS.md`](REMAINING-TASKS.md) و ادامهٔ فنی در [`NEXT-AGENT-HANDOFF.md`](NEXT-AGENT-HANDOFF.md) آمده است. خروجی مستندات رسمی مدل/قیمت نیز در [`SOURCE-MANIFEST.json`](SOURCE-MANIFEST.json) ثبت شده است.

هیچ پرداخت، انتقال رسانهٔ خصوصی، انتشار عمومی، merge به `main` یا force-push انجام نشد.

## منابع

[1]: https://developers.openai.com/api/docs/models/chat-latest "OpenAI chat-latest model documentation"
[2]: https://developers.openai.com/api/docs/models/gpt-6.3-astra "OpenAI GPT-6.3 Astra model documentation"
[3]: https://developers.openai.com/api/docs/pricing "OpenAI API pricing"
[4]: https://aistudio.google.com/docs/changelog "Google AI Studio changelog"
[5]: https://aistudio.google.com/docs/pricing "Google AI Studio pricing"
[6]: https://aistudio.google.com/docs/caching "Google AI Studio context caching"
[7]: https://aistudio.google.com/docs/models/gemini-4-live "Gemini 4 Live model documentation"
[8]: https://aistudio.google.com/docs/models/gemini-transcribe-live-1 "Gemini live transcription model documentation"
[9]: https://aistudio.google.com/docs/models/gemini-transcribe-1 "Gemini transcription model documentation"
[10]: https://aistudio.google.com/docs/models/gemini-nano-banana-3 "Gemini image model documentation"
