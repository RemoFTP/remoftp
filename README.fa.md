<div dir="rtl" align="center">

<a href="https://remoftp.github.io/">
  <img src="docs/assets/banner.png" alt="RemoFTP — کلاینت مدرن، امن و هوشمند FTP / FTPS / SFTP برای ویندوز" width="100%" />
</a>

<br />

# RemoFTP

### بدون رمز متن‌ساده · آگاه به گیت · کلاینت مدرن FTP / FTPS / SFTP برای ویندوز

[**English README**](README.md) · **فارسی** · [وب‌سایت رسمی](https://remoftp.github.io/) · [سیاست امنیتی](SECURITY.md) · [دانلود نسخه ویندوز](https://github.com/remoftp/remoftp/releases/latest)

</div>

---

<div dir="rtl">

**RemoFTP** یک اپلیکیشن دسکتاپ **متن‌باز (MIT)**، رایگان، امن و بدون هیچ تله‌متری برای مدیریت و همگام‌سازی فایل‌ها روی پروتکل‌های **FTP / FTPS / SFTP** در **ویندوز** است؛ ساخته‌شده به‌عنوان جایگزینی سریع‌تر، زیباتر و بسیار امن‌تر برای FileZilla و WinSCP.

## چرا RemoFTP؟

کلاینت‌های سنتی FTP معمولاً رمز عبور را به‌صورت Base64 داخل فایل‌های XML ذخیره می‌کنند، درکی از وضعیت Git ندارند، کل ریشه هاست را بدون تفکیک پوشه اسکن می‌کنند و هنگام بازنویسی اشتباهی فایل‌ها روی سرور اصلی (`PROD`) هیچ راه برگشتی نمی‌گذارند. **RemoFTP** تمام این مشکلات را از پایه حل کرده است.

## تصاویر واقعی برنامه

<p align="center">
  <img src="docs/assets/preview-sync-fa.png" alt="مرکز سینک RemoFTP در حالت فارسی RTL" width="49%" />
  <img src="docs/assets/preview-overview.png" alt="نمای کلی هاست در RemoFTP" width="49%" />
</p>
<p align="center">
  <img src="docs/assets/preview-security.png" alt="مرکز امنیت RemoFTP" width="49%" />
  <img src="docs/assets/preview-light.png" alt="تم روشن Porcelain در RemoFTP" width="49%" />
</p>

## امکانات کلیدی

- **اسکن و سینک مبتنی بر جفت‌پوشه (Folder Pairs):** هیچ‌وقت کل هاست شما به‌صورت ناخواسته اسکن یا بازنویسی نمی‌شود؛ هر سینک دقیقاً محدود به پوشه‌هایی است که خودتان تعریف کرده‌اید.
- **ادغام عمیق با Git:** آخرین کامیت دیپلوی‌شده (`lastDeployedCommit`) را برای هر هاست نگه می‌دارد و فایل‌های **کامیت‌شده ولی سینک‌نشده**، **ویرایش‌شده**، **Staged**، **جدید (Untracked)**، **تغییریافته روی سرور**، **تداخل** و **حذف‌شده** را مجزا نمایش می‌دهد.
- **حالت‌های کامل سینک و تداخل:** Push، Pull، **فقط کامیت‌شده‌ها**، **Mirror** با پیش‌نمایش حذف، سینک **دوطرفه هوشمند**، یا انتخاب تکی فایل‌ها؛ به‌همراه تمام سیاست‌های برخورد (جدیدتر با جبران اختلاف ساعت سرور، قدیمی‌تر، اختلاف حجم، همیشه جایگزین، رد کردن، تغییرنام خودکار، مقایسه Diff).
- **مقایسه Diff داخلی:** مشاهده تفاوت خط‌به‌خط فایل محلی با **هاست ریموت** یا **Git HEAD** قبل از آپلود.
- **اکسپلورر دوپنله (`FileZilla++`) و Live Edit:** فیلتر، CHMOD، ایجاد/حذف/تغییرنام، باز کردن در Explorer و ویرایش زنده فایل‌های سرور با آپلود خودکار هنگام Save (با مسدودسازی خودکار فایل‌های اجرایی خطرناک).
- **صف انتقال هوشمند و دانلود اتمیک:** اولویت‌بندی فایل‌های کُد سبک قبل از فایل‌های سنگین، نمودار سرعت زنده، صف‌بندی امن برای کانال تکی FTP/FTPS، و دانلود موقت `.part` برای جلوگیری از خراب شدن فایل در قطع اینترنت.
- **بکاپ و Rollback یک‌کلیک:** قبل از هر بازنویسی یا حذف ریموت، نسخه قبلی با مسیر دقیق جفت‌پوشه ذخیره می‌شود تا در یک لحظه برگردد.
- **مهاجرت ایمن از FileZilla:** ایمپورت `sitemanager.xml` بدون ریسک XXE، با حفظ دسته‌بندی پوشه‌ها و رمزنگاری فوری پسوردها در Windows DPAPI.
- **دوزبانه واقعی و دو تم حرفه‌ای:** فارسی (`RTL`) با فونت `Vazirmatn` و انگلیسی (`LTR`) با تم‌های **Obsidian Dark** و **Porcelain Light**. مسیرها، کدها، هش‌ها و Diff همیشه خوانا و `LTR` باقی می‌مانند.

## معماری امنیتی (Zero-Plaintext)

- **گاوصندوق رمزنگاری‌شده با Windows DPAPI:** هیچ پسورد یا Passphrase به‌صورت متن ساده ذخیره نمی‌شود و اگر رمزنگاری سیستم‌عامل در دسترس نباشد، برنامه از ذخیره خودداری می‌کند.
- **سندباکس سخت‌گیرانه Electron:** `contextIsolation: true`، `nodeIntegration: false`، `sandbox: true`، سیاست CSP سخت‌گیرانه بدون دسترسی به localhost در نسخه نهایی، مسدودسازی کامل دسترسی‌های مرورگر و قفل ناوبری به فایل داخلی برنامه.
- **محافظت در برابر Symlink و Path Traversal:** بررسی `realpathSync`، مسدودسازی NTFS Alternate Data Streams (`:`) و نام‌های رزروشده ویندوز (`CON`, `NUL`, `COM*`, `LPT*`).
- **پین کردن TLS و کلید میزبان SSH:** استفاده از `TLSv1.2+`، نمایش تاریخ انقضا و صادرکننده گواهی، بررسی مجدد اثر انگشت برای جلوگیری از TOCTOU و هشدار فوری در صورت تغییر کلید (MITM).
- **قفل با رمز مادر + قفل خودکار:** مشتق‌سازی `scrypt` (`N=32768`)، قفل موقت ضد Brute-Force پس از ۳ تلاش ناموفق، و تایمر قفل خودکار بی‌کاری (`۱ تا ۶۰ دقیقه`).
- **سپر فایل‌های حساس:** جلوگیری پیش‌فرض از آپلود `.env`، کلیدهای خصوصی، `*.pem`، `*.key`، `.npmrc`، `*.tfstate` و `service-account*.json`.
- **گارد دو‌لایه برای سرور `PROD` و لاگ سانسورشده:** تأیید اجباری در رابط کاربری و لایه IPC برای عملیات تولیدی، و سانسور خودکار رمزها، توکن‌ها و کوکی‌ها در کنسول، Audit Log و خروجی JSON.

## نصب و اجرا از سورس

```bash
git clone https://github.com/remoftp/remoftp.git
cd remoftp
npm install
npm run typecheck
npm test
npm run dev
```

## بیلد نسخه ویندوز (NSIS + Portable)

```bash
npm run dist:win
```

برای بررسی صحت فایل دانلودشده (SHA-256) در PowerShell:

```powershell
Get-FileHash .\RemoFTP-1.0.0-setup-x64.exe -Algorithm SHA256
```

## پیوندها

- **وب‌سایت رسمی:** [remoftp.github.io](https://remoftp.github.io/)
- **معرفی در RemoTeam:** [remoteam.ir/remoftp.html](https://remoteam.ir/remoftp.html)
- **معرفی در وب‌سایت سازنده:** [nimaebrahimi.ir/projects/remoftp.html](https://nimaebrahimi.ir/projects/remoftp.html)
- **سیاست امنیتی:** [SECURITY.md](SECURITY.md) · **لایسنس:** [MIT](LICENSE)

</div>
