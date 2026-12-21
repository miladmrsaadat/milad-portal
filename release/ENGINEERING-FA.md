# مبنای بازیابی و آزمون نسخهٔ ۱٫۰ RC1

مرجع توسعه فقط miladmrsaadat/milad-portal، شاخه integration/manus-unified-v7 و PR باز و پیش‌نویس شماره ۷ است. نقطهٔ شروع تمیز 28039dcdb7691d86388484c6d04a5e8e57166689 بود. شاخه محلی checkpoint/pre-1-28039dc نگه داشته شد. پیش از توسعه، هش‌های تحویل V6، باندل وابسته به 16507a4، بازسازی در index جدا و بازیابی snapshot با داده آزمون بررسی شد. داده خصوصی مالک برای آزمون کپی نشد. سرشاخهٔ main در زمان بررسی 5fbb09ff3801ac406e06293a040ddc73ef7da162 نیای شاخه بود. ادغام و تگ انتشار تا قبولی معیارهای اجباری بسته‌اند. دسترسی مستقیم به گفتگوی قدیمی یا گزارش تازه ویندوز در این اجرا فراهم نبود.

## منشأ

| منبع فقط خواندنی | مرجع | استفاده در مادر |
|---|---|---|
| milad-voice-assistant · codex/sara-v02 | 78149fb95fab5cdfc4ce74f54ce30b80884b73e1، ساخت مبنا 3af4c4ccf937075304628ea6029d284399c3e88a | کنترل شخصیت، قرارداد تصویر، رفتار پنجره و مانیتور، DPAPI و مجوز در clients/windows و clients/LICENSE-SARA. تصاویر اختصاصی فقط در مسیر Windows/Character بستهٔ مالک. هستهٔ قدیمی و آزمون‌ها در نسخهٔ استخراج‌شده بررسی شدند. مسیر قدیمی PortalV7 و کلیدها منتقل نشدند. |
| milad_command · feature/milad-command | af530b85db184af5b80dbdfe2fbbb43fd4582607 | رابط موجود React با تبدیل تکرارپذیر clients/command/build.py، مدل و آزمون‌ها و پل مستقیم. بسته وب کامند به همراه گجت بومی، بدون اجرای Tauri قدیمی. |
| milad-clone-assistance · main | 9476c79f387566651649413a79708d1775c45185 | فقط تبدیل نسخه استخراج‌شده توسط release/prepare-studio.py و رفع کمبود react-is. بدون نوشتن در منبع یا اتصال به سامانه مادر. لینک میزبانی‌شده از این محیط HTTP 403 داشت. |
| پورتال | 6dd6dc3، 66c31f5، b988d0e و 87ec8bc | چک‌لیست، سارا، میزبان و کلاینت‌ها، رابط، آزمون قطع ارتباط و CSS بسته مستقل. فقط این مخزن push شده است. |

## گردش داده

- مرورگر مالک از ورود محلی یک نشست HttpOnly و SameSite=Strict یک‌ساعته می‌گیرد. کلید تصادفی هر اجرای میزبان در فرایند نگه داشته می‌شود. مسیر مستقل استودیو روی localhost:3971 است. پورتال فقط 127.0.0.1:3970 است. کوکی بین دو نام میزبان منتقل نمی‌شود. از یک نام میزبان مشترک با دو پورت برای این دو سرویس استفاده نکنید. این پیکربندی مخصوص رایانهٔ شخصی مورد اعتماد است. ورود مجدد هنگام restart لازم است. داده‌های مرورگر از کاربران دیگر همان پروفایل سیستم‌عامل محافظت نمی‌شوند.
- سه نما شامل میز سارا در پورتال، میان‌بر عملیاتی Command و همراه Windows یا Android هستند. همه به /api/v1/sara با قرارداد milad.sara/1 متصل می‌شوند. مرورگر و کامند از نشست مالک و گجت از توکن محدود به یک پروژه استفاده می‌کنند. pair با مجوز مالک، exchange با کد یک‌بارمصرف، سپس خواندن پروژه، گفتگو، پیام، تسک، مأموریت گزارش، رسید و نتیجه. حذف مجوز از پورتال است. در وب انتخاب مدل برچسب مسیر است. تماس مدل و صدای زنده در این بسته انجام نمی‌شود.
- Registry مرجع پروژه و نام مستعار است. /api/v1/projects و /api/v1/studio برای پروژه، /api/v1/tasks برای کار و /api/v1/missions برای مأموریت همان v7-db.json را می‌نویسند. نوشتن سارا هم با همان قفل انجام می‌شود. فرمان‌های thread، message، task، edit، report و cancel از شناسه عملیات و کلید تکرارناپذیری استفاده می‌کنند. گزارش در missions قرار می‌گیرد، از تسک‌های پروژه ساخته و در sara.files با هش ذخیره می‌شود و از گفتگوی مبدا دریافت می‌شود. در کتابخانه، بخش گزارش‌های سارا با جست‌وجوی عنوان پروژه، متن و شناسه، همان فایل را پس از تطبیق SHA256 دریافت می‌کند. مأموریت prepared برای سرویس بیرونی اجرای تکمیل‌شده نیست.
- حافظه و سابقه در sara.memory، مخصوص مالک با رضایت و انتخاب سطر، حذف متن و تاریخچه با حفظ اثر انگشت برای جلوگیری از بازگشت است. دستگاه حق نوشتن در حافظه ندارد. مهاجرت از متن و فایل‌های انتخابی personal-assistant-memory-export-v1 و portable v1 در مرورگر انجام می‌شود. دستورها متن غیرقابل اجرا هستند. تنها متن و نوع موارد انتخابی منتقل می‌شود. فایل رمزگذاری‌شده سیستم‌عامل خوانده نمی‌شود. پشتیبان قدیمی می‌تواند متن حذف‌شده داشته باشد. مدل حافظه را دریافت نمی‌کند.
- Command پیش‌نویس‌ها را با AES-GCM و کلید غیرقابل استخراج IndexedDB در پروفایل مرورگر نگه می‌دارد. محدودیت ۲۰۰ رکورد شامل ارسال‌شده‌هاست. حذف محلی صریح است. ویندوز DPAPI و اندروید Keystore با ظرفیت یک عملیات منتظر دارند. وب سارا یک پیام یا عملیات در انتظار را با کلید غیرقابل استخراج IndexedDB پیش از ارسال ذخیره می‌کند. کلید و بدنه هنگام بازپخش ثابت هستند. این روش از دیسک محافظت می‌کند. کد فعال در همان مبدأ امکان استفاده از کلید را دارد. صف کلاینت اجرای مستقل ندارد. TOOP وب همچنان در localStorage و ZIP بی‌رمز است. ZIP حاوی داده شخصی را اشتراک عمومی ندهید. فایل‌های رسانه در مسیر خصوصی میزبان نگهداری می‌شوند. بازگردانی کامل آن‌ها با حالت خاموش و مسیر مجزا انجام می‌شود.
- رایانه و گوشی به شبکه خصوصی مشترک و گواهی TLS معتبر نیاز دارند. نمونه زیر فقط در سرور HTTPS محدود به شبکه خصوصی و با کنترل ورودی استفاده شود. مسیرهای دیگر نباید پروکسی شوند. هیچ شبکه یا سرویس بیرونی در این تحویل فعال نشده است.

```nginx
location = /api/v1/sara {
    proxy_pass http://127.0.0.1:3970;
    proxy_set_header Host 127.0.0.1:3970;
    proxy_set_header Cookie "";
    proxy_set_header X-Forwarded-Proto https;
    access_log off;
}
location / { return 404; }
```

## بازسازی و آزمون

نسخهٔ پرتابل آمادهٔ کاربر است. این بخش برای بازسازی فنی است. Node 22.16، Chromium، Python با playwright، axe-core، FFmpeg و ffprobe، JDK، Android SDK 35، ECJ، .NET SDK 8 با targeting pack ویندوز و NSIS 3 لازم‌اند. هیچ توکن واقعی برای آزمون لازم نیست. راه‌اندازی پورتال برای آزمون محلی مطابق qa/v7/README.md در پورت‌های ۳۰۰۰ و ۴۱۸۸ است. برای تست اختصاصی از بسته استودیو روی ۳۹۷۱ و KIT_DIR برابر مسیر استخراج پورتال استفاده کنید. پورت ۳۹۷۰ باید آزاد باشد. آزمون قدیمی iframe با آزمون پنجره واقعی مستقل در independent.py جایگزین شده است. قالب یکپارچه قدیمی review.sh برای شواهد R3 است. آزمون جدید در verify.sh محلی است. نتایج سرویس بررسی خودکار مخزن آزمون محصول نیست.

```bash
export PORTAL_QA_OUTPUT="$(mktemp -d)"
export AXE_JS=/absolute/path/axe.min.js
export KIT_DIR=/absolute/path/portable
bash release/verify.sh
node server/test-sara.js
node server/test-snapshot.js
node server/test-film.js
dotnet publish clients/windows -c Release -r win-x64 --self-contained true -o "$STAGE/kit/Windows"
dotnet publish clients/host -c Release -r win-x64 --self-contained true -o "$STAGE/kit/Windows"
bash clients/android/build.sh "$OUTPUT/MILAD-Sara-RC.apk"
python3 clients/command/build.py "$STAGE/command"
python3 release/package.py "$STAGE" "$OUTPUT"
```

پیش از اجرای اسکریپت‌های ساخت، STAGE و OUTPUT را با دو پوشه مستقل تعیین کنید. متغیرهای BUILD_TOOLS و ANDROID_JAR و ECJ مسیر ابزارها هستند. کلید APK آزمایشی هر بار تازه است. به‌روزرسانی با امضای متفاوت به حذف نصب آزمایشی پس از تعیین تکلیف صف نیاز دارد. command نسخه تمیز SHA بالا با npm ci --ignore-scripts است. studio نسخه استخراج‌شده مستقل با اجرای prepare-studio.py در همان مسیر، نصب وابستگی‌ها با npm ci --legacy-peer-deps --ignore-scripts از lock داخل بسته و npm run build است. بسته مستقل شامل server.mjs ساخته‌شده از server.ts با esbuild برای Node به فرمت ESM و vite خارجی است. فراخوانی‌های بیرونی در نسخه بسته‌بندی مسدودند. نسخه مبدا دست‌نخورده ماند.

مسیرهای آماده‌سازی بسته شامل node.exe و Node-LICENSE.txt از node-v22.16.0-win-x64.zip با SHA256 برابر 21c2d9735c80b8f86dab19305aa6a9f6f59bbc808f68de3eef09d5832e3bfbbd در kit و studio-kit، پوشه Windows/Character از sara-custom-v1.zip شخصی، kit/Tools شامل ffmpeg.exe و ffprobe.exe و مجوز و راهنمای نسخه 9.1 essentials از GyanD/codexffmpeg با هش آرشیو b9bbbb3acece000cbeec994f856649354e52c773807841e78908374b24d658fd، پوشه net برای مجوزهای دات‌نت، nsis برای ابزار سازنده و studio-kit با dist و server.mjs هستند. این بسته‌ها برای استفادهٔ خصوصی صاحب دارایی‌اند.

## بازیابی Git

باندل و پچ افزایشی با پایه 28039dcdb7691d86388484c6d04a5e8e57166689 هستند. روی شاخه‌ای که تغییرات را دارد مجدداً اعمال نشوند. در یک checkout مجزای پایه، فقط یکی از مسیرهای زیر لازم است.

```bash
git bundle verify /path/MILAD-RC.bundle
git fetch /path/MILAD-RC.bundle refs/heads/integration/manus-unified-v7:refs/heads/recovered-rc
git switch recovered-rc
# Alternative, in an empty working tree checked out at the base
git apply --check /path/MILAD-RC.patch
git apply --index /path/MILAD-RC.patch
```

فایل Source شامل نسخه Git مسیرهای اجرایی و تست، به همراه سورس کامند در پوشه مجزا است. برای بازگردانی بدون Git، همان بسته Portable را جدا استخراج کنید. کد و دارایی استودیو در بسته مستقل‌اند. برای پشتیبان داده، فرمان node server/snapshot.js backup SOURCE EMPTY_NEW_PATH کلید تصادفی ۳۲ بایتی به صورت ۶۴ رقم هگز را از ورودی استاندارد می‌خواند. کلید را خارج از بسته در محل امن نگه دارید. برای بازگردانی از restore و مقصد جدید استفاده کنید. بازیابی برای جلوگیری از تکرار هزینه، تطبیق عملیات معلق را لازم می‌کند.
