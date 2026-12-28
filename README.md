# RemoFTP

> **Zero-Plaintext · Open-Source · Sync with Certainty**  
> **بدون رمز متن‌ساده · متن‌باز · سینک با اطمینان کامل**

An ultra-modern, security-first, Git-aware **FTP / FTPS / SFTP** desktop client for **Windows**, designed to be simpler than traditional clients while offering far smarter deployment and sync controls — completely **open-source (MIT)** with **zero telemetry**.

---

## Highlights (English)

- **Instant Host Overview**: Open any saved host and immediately see folder-by-folder changes, Git deployment status, and one-click sync buttons.
- **Git-Aware Deployment**:
  - Tracks `lastDeployedCommit` per host.
  - Separates **Committed & Unsynced**, **Uncommitted Modified**, **Untracked / New**, **Remote Changed**, **Conflicts**, and **Deleted** files.
  - One-click **Deploy Committed Only**, **Local → Host**, **Host → Local**, **Mirror** (with delete preview), **Two-Way Smart Sync**, or **per-file / per-folder checkboxes**.
- **All Conflict & Duplicate Policies**: Overwrite if Newer (with Server Clock Offset compensation), Older (Rollback), Size Differs, Always Overwrite, Skip, Auto-Rename Copy, or Ask / Compare Diff.
- **Side-by-Side / Unified Text Diff**: Inspect changes against the remote host or Git HEAD before uploading.
- **Dual-Pane Explorer (`FileZilla++`)**: Synced browsing, status dots, filter bars, CHMOD editor, **Live Edit** (auto-upload on Save), Reveal in Explorer.
- **Transfer Queue & Undo Snapshots**: Priority queue (small code files first), live SVG speed sparkline, pause/resume/retry, automatic backup snapshot before overwrite/delete with 1-click rollback.
- **Live File Watcher & System Tray**: Detects local changes automatically and notifies you via Windows notifications.
- **Seamless FileZilla Import**: Reads `sitemanager.xml` safely (XXE-free) and immediately encrypts passwords into Windows DPAPI.
- **Bilingual (`EN` LTR + `فارسی` RTL) & Dual Themes**: Instant switching between **Obsidian Dark** and **Porcelain Light**; paths, hashes, and diffs always remain crisp `LTR` monospace.
- **Command Palette (`Ctrl+K`)**: Jump to any host, action, sync view, or security setting instantly.
- **Security-First by Architecture**: Windows DPAPI encrypted vault, hardened Electron sandbox, strict CSP, TLS/SSH SHA-256 fingerprint pinning (MITM warnings), Sensitive File Shield (`.env`, `*.key`, `*.pem`), redacted audit log, optional Master Passphrase lock (`scrypt`), and Production guardrails. See [SECURITY.md](SECURITY.md).

---

## ویژگی‌های کلیدی (فارسی)

- **سادگی حداکثری:** با باز کردن هر هاست، بلافاصله می‌بینی در هر پوشه دقیقاً چند فایل تغییر کرده و وضعیت گیت چیست.
- **ادغام هوشمند با گیت:** تشخیص فایل‌های **کامیت‌شده ولی سینک‌نشده روی هاست**، ویرایش‌شده (کامیت‌نشده)، جدید/Untracked، تغییریافته روی هاست، تداخل و حذف‌شده.
- **دکمه‌های جداگانه و انتخاب تک‌به‌تک:** سینک همه تغییریافته‌ها (لوکال ← هاست)، دریافت از هاست (هاست ← لوکال)، **فقط کامیت‌شده‌ها**، حالت **Mirror**، سینک دوطرفه هوشمند، یا تیک زدن تک‌به‌تک پوشه‌ها و فایل‌ها.
- **تمام سیاست‌های برخورد فایل تکراری:** جایگزینی اگر جدیدتر بود (با جبران اختلاف ساعت سرور)، قدیمی‌تر (Rollback)، اختلاف حجم، همیشه جایگزین، رد کردن، تغییرنام خودکار، یا مقایسه Diff.
- **نهایت امنیت و شفافیت متن‌باز:** ذخیره صفر رمز متن‌ساده (DPAPI ویندوز)، پین کردن گواهی TLS و کلید SSH با هشدار MITM، محافظت خودکار از فایل‌های حساس (`.env` و کلیدها)، بکاپ و Rollback یک‌کلیک، قفل با رمز مادر، و بدون هیچ تله‌متری.
- **دوزبانه واقعی (`فارسی RTL` و `English LTR`)** با تم‌های **Obsidian Dark** و **Porcelain Light**، فونت `Vazirmatn` و حفظ حالت `LTR` برای مسیرها و کدها.

---

## Quick Start

```bash
git clone https://github.com/remoftp/remoftp.git
cd remoftp
npm install
npm run typecheck
npm test
npm run dev
```

## Build Windows Installer & Portable `.exe`

```bash
npm run dist:win
```

Artifacts are generated in `release/` (`NSIS` setup + `Portable` x64). Automated GitHub Releases with **SHA-256 checksums** are built via `.github/workflows/release.yml` on every `v*` tag.

## License

[MIT License](LICENSE)
