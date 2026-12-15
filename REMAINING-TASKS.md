# باقیمانده‌ها و blockers — V7

## اولویت ۱: task sync و پیوست

- UI browser برای ایجاد task از Calendar/Quick Capture و ارسال آن به backend با synthetic auth آزموده شد؛ موعد و شناسه حفظ شدند و task تقویم بدون مسئول بود. retry، reload، restart و دو client معتبر هنوز آزموده نشده‌اند. دو ورودی خالی ناسازگار با validator اصلاح شدند.
- mutation تست برای ویرایش task پس از sync، تعارض چندنویسنده‌ای و merge غیراتلافی لازم است.
- سرور asset store خصوصی ندارد؛ metadata به‌تنهایی باینری را منتقل نمی‌کند. `manual_required_attachments` تا زمان قرارداد امن MIME/signature، size، auth، hash، retention و rollback باقی بماند.

## اولویت ۲: Music Studio

- بازیابی نسخهٔ v2.2 و legacy intake از منبع مجاز ثابت نشده است.
- completion/approval به فایل صوتی واقعی، checksum، منشأ، lyrics، artwork، تنظیمات دقیق و نسخهٔ منتخب با مدرک مستقل نیاز دارد.
- کنترل progress دستی باید از شواهد completion جدا بماند.
- قالب هشت‌بخشی رسمی `SUNO PRODUCTION HANDOFF v1.0` و round-trip آن آزموده نشده است.

## اولویت ۳: visual lock و usability

- چهار composition مرجع پیاده نشده‌اند؛ screenshot واقعی نشان داد لایه‌های قدیمی همچنان بنفش‌محورند.
- پنج viewport فقط از نظر بارشدن و عدم overflow افقی بررسی شدند؛ full-page comparison، keyboard، focus، touch، reduced motion و screenreader اجرا نشدند.
- sign-off بصری مالک لازم است.

## اولویت ۴: ماژول‌ها و دسترسی

- Sara: provider/voice live و تست میکروفون/دستگاه انجام نشده.
- Mission Builder: package/receipt slice و import نتیجهٔ واقعی در این مرحله اثبات نشده؛ dispatch بیرونی تا وجود adapter مجاز با رسید واقعی `manual_required` بماند.
- Tool Center/Paperclip، Prompt Hub رسمی، Film/OpenMontage و Command native QA به source/host/نسخه/مجوز قابل‌تأیید نیاز دارند.
- snapshot خصوصی ۱۵۲ رکورد وارد نشده؛ import بعدی فقط با backup مجاز، dry-run، بررسی duplicate/conflict و rollback انجام شود.

## ممنوع/غیرفعال در این scope

- provider پولی، انتشار عمومی، merge به `main`، استخراج دادهٔ خصوصی یا تغییر دسترسی انجام نشود.
- mock receipt به‌عنوان dispatch واقعی یا گزارش تاریخی به‌عنوان تست زنده معرفی نشود.
