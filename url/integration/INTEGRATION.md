# راهنمای اتصال ماژول به https://subkazani.ir/Url

## هدف
نمایش پلیر جدید در مسیر دقیق `/Url` بدون تغییر مسیرهای موجود.

## روش برای GitHub Pages (مطابق مخزن موجود)
مخزن `mio0amd-oss/love_kill_me` از GitHub Pages استفاده می‌کند و مسیرها بر اساس پوشه‌ها ساخته می‌شوند (مانند `/Love`).

### مراحل
1. پوشه `Url` را در ریشه مخزن ایجاد کنید.
2. تمام محتویات `D:\chat-bot\url` را داخل پوشه `Url` کپی کنید (نه خود پوشه url).
3. ساختار نهایی:
   ```
   /Url/index.html
   /Url/css/...
   /Url/js/...
   /Url/libraries/...
   ```
4. Commit و Push کنید.
5. پس از Deploy، آدرس `https://subkazani.ir/Url` باید پلیر را نمایش دهد.
6. Refresh و ناوبری مستقیم باید کار کند.

### نکات
- فایل‌های وبسایت موجود (مانند `site/`, `Love/`, `admin/`) را تغییر ندهید.
- فقط پوشه `Url` جدید اضافه می‌شود.
- GitHub Pages به طور خودکار `index.html` را برای مسیر `/Url` سرو می‌کند.

## روش برای سرور Apache
فایل `.htaccess` نمونه در `integration/.htaccess.example`:
- در صورت قرار دادن ماژول در `/var/www/html/Url`، rewrite نیاز نیست.
- در صورت نیاز به rewrite، از مثال استفاده کنید.

## روش برای Nginx
نمونه در `integration/nginx.example.conf`.

## روش برای IIS
نمونه در `integration/web.config.example`.

## بک‌اند گفتگو (اتاق‌ها)
- بک‌اند در `server/` قرار دارد (Node.js + Socket.IO).
- برای استقرار، سرور Node را روی هاست/سرویس جدا (یا همان سرور) اجرا کنید و پورت/دامنه را در رابط «آدرس سرور گفتگو» وارد کنید.
- برای GitHub Pages (بدون بک‌اند)، امکان گفتگوی زنده وجود ندارد؛ نیاز به سرور Node با WebSocket است.
- CORS در سرور به صورت origin: "*" تنظیم شده است؛ در تولید می‌توانید به دامنه خود محدود کنید.

## بررسی
- باز کردن `https://subkazani.ir/Url`
- Refresh صفحه
- ناوبری مستقیم
- موبایل و دسکتاپ