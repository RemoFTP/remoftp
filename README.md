<div align="center">

<a href="https://remoftp.github.io/">
  <img src="docs/assets/banner.png" alt="RemoFTP — Zero-Plaintext, Git-Aware FTP/FTPS/SFTP Client for Windows" width="100%" />
</a>

<br />

# RemoFTP

### Zero-Plaintext · Git-Aware · Modern FTP / FTPS / SFTP Client for Windows

**English** · [فارسی (Persian)](README.fa.md) · [Website](https://remoftp.github.io/) · [Security Policy](SECURITY.md) · [Download](https://github.com/remoftp/remoftp/releases/latest)

[![License: MIT](https://img.shields.io/badge/License-MIT-22d3ee?style=flat-square)](LICENSE)
[![Platform: Windows x64](https://img.shields.io/badge/Windows-x64%20(NSIS%20%2B%20Portable)-6366f1?style=flat-square)](https://github.com/remoftp/remoftp/releases/latest)
[![Security: Zero-Plaintext DPAPI](https://img.shields.io/badge/Vault-Windows%20DPAPI-10b981?style=flat-square)](SECURITY.md)
[![Telemetry: Zero](https://img.shields.io/badge/Telemetry-Zero-0ea5e9?style=flat-square)](SECURITY.md)
[![UI: EN / فارسی](https://img.shields.io/badge/UI-English%20LTR%20%2B%20%D9%81%D8%A7%D8%B1%D8%B3%DB%8C%20RTL-8b5cf6?style=flat-square)](README.fa.md)
[![Build & Test](https://img.shields.io/badge/Tests-25%20Passing-10b981?style=flat-square)](.github/workflows/release.yml)

</div>

---

**RemoFTP** is an ultra-modern, open-source (**MIT**), security-first, Git-aware **FTP / FTPS / SFTP** desktop client for **Windows** — built as a cleaner, safer, smarter alternative to FileZilla and WinSCP, with **zero plaintext passwords**, **folder-pair smart sync**, **1-click Undo rollback snapshots**, **dual-pane explorer**, **Live Edit**, and **zero telemetry**.

> **Why RemoFTP?** Legacy FTP clients store passwords in base64 XML, lack Git awareness, force blind full-root uploads, and leave zero safety net when overwriting production files. RemoFTP fixes every single one of those flaws by architecture.

---

## Screenshots (Captured from RemoFTP App)

<p align="center">
  <img src="docs/assets/preview-overview.png" alt="RemoFTP Host Overview — Git-Aware Folder Pairs & One-Click Sync" width="49%" />
  <img src="docs/assets/preview-security.png" alt="RemoFTP Security Center — DPAPI Vault, TLS/SSH Pinning & Redacted Audit Log" width="49%" />
</p>
<p align="center">
  <img src="docs/assets/preview-explorer.png" alt="RemoFTP Dual-Pane Explorer" width="49%" />
  <img src="docs/assets/preview-sync-fa.png" alt="RemoFTP Sync Center — Persian RTL" width="49%" />
</p>
<p align="center">
  <img src="docs/assets/preview-light.png" alt="RemoFTP Porcelain Light Theme" width="82%" />
</p>

---

## Key Features

### Git-Aware Folder-Pair Deployment
- **Never scans your whole host by accident** — every scan and sync is strictly scoped to the folder pairs you select (`localFolder ↔ remoteFolder`).
- Tracks `lastDeployedCommit` per host and separates **Committed & Unsynced**, **Modified (Uncommitted)**, **Staged**, **Untracked / New**, **Remote Changed**, **Conflicts**, and **Deleted** files.
- One-click modes: **Deploy Committed Only**, **Local → Host (Push)**, **Host → Local (Pull)**, **Mirror** (with delete preview), **Two-Way Smart Sync**, or per-file / per-folder checkboxes.

### Complete Conflict & Duplicate Policies
- Overwrite if **Newer** (with Server Clock Offset compensation), **Older** (Rollback), **Size Differs**, **Always Overwrite**, **Skip**, **Auto-Rename Copy**, or **Ask / Compare Diff**.
- Built-in **Unified Text Diff** comparing your working copy against the **Remote Host** or **Git HEAD** before pushing.

### Dual-Pane Explorer (`FileZilla++`) & Live Edit
- Side-by-side Local & Remote panes, status dots, filters, CHMOD editor, rename/mkdir/delete, and Reveal in Explorer.
- **Live Edit** opens remote text files locally and auto-uploads on Save (blocks dangerous executable extensions such as `.exe`, `.bat`, `.ps1`, `.js`, `.hta`).

### Transfer Queue, Atomic Downloads & Undo Rollback
- Priority queue (uploads small code files before large media assets) with live SVG speed sparkline, pause/resume/retry, and **per-site single-channel serialization** for FTP/FTPS (prevents control-socket corruption).
- **Atomic downloads** write to a random `.part` sibling file before renaming so interrupted transfers never corrupt local files.
- Automatic **backup snapshots** before overwrite or remote delete (including exact folder-pair `remotePath`) for **1-click rollback**.

### FileZilla Migration, Command Palette & Bilingual UX
- **XXE-Safe FileZilla Importer** reads `sitemanager.xml`, preserves folder groups, strips DTD/ENTITY blocks, and immediately encrypts passwords into Windows DPAPI.
- **Command Palette (`Ctrl+K`)**, live file watcher with Windows toast notifications, System Tray support.
- Native **English (LTR)** + **فارسی (RTL)** UI with **Vazirmatn** font, **Obsidian Dark** and **Porcelain Light** themes (paths, hashes, and diffs always stay crisp `LTR` monospace).

---

## RemoFTP vs. Legacy FTP Clients

| Capability | RemoFTP | FileZilla | WinSCP |
| --- | :---: | :---: | :---: |
| Zero-Plaintext OS Vault (Windows DPAPI) | ✅ Enforced (refuses plaintext) | ⚠️ Base64 by default | ⚠️ Optional master password |
| Git-Aware Deployment (`lastDeployedCommit`) | ✅ Built-in | ❌ | ❌ |
| Folder-Pair Scoped Smart Sync | ✅ Built-in | ❌ | ⚠️ Manual sync |
| 1-Click Remote Undo Snapshots | ✅ Automatic | ❌ | ❌ |
| Built-in Remote & Git Text Diff | ✅ Built-in | ❌ | ❌ |
| TLS / SSH SHA-256 Pinning + MITM Alert | ✅ TOFU + TOCTOU check | ⚠️ Basic prompt | ✅ |
| Sensitive File Shield (`.env`, `*.key`, `.npmrc`) | ✅ On by default | ❌ | ❌ |
| PROD Confirmation Guard (UI + IPC) | ✅ Dual-layer | ❌ | ❌ |
| Bilingual EN (LTR) + فارسی (RTL) | ✅ First-class | Partial | Partial |
| Open-Source License & Zero Telemetry | ✅ MIT · Zero | GPLv2 · Bundled ads* | GPLv3 |

<sub>*Official Windows FileZilla installer bundles optional third-party offers unless downloaded via separate ad-free build.</sub>

---

## Security-First Architecture

RemoFTP is engineered so **zero plaintext credentials ever touch disk** and every trust boundary is enforced in the Electron main process:

- **DPAPI Credential Vault** — `safeStorage` encryption bound to your Windows user; refuses writes if OS encryption is unavailable; backs up corrupt files instead of wiping.
- **Hardened Electron Sandbox** — `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`, strict HTTP-header & build-time CSP (`connect-src 'self'`, `form-action 'none'`), all browser permissions denied, navigation locked to bundled `index.html`.
- **Symlink & Path Traversal Guards** — `realpathSync` containment checks, NTFS Alternate Data Stream (`:`) blocking, Windows reserved device name blocking (`CON`, `NUL`, `COM*`, `LPT*`).
- **Transport Hardening** — FTPS `TLSv1.2+` with CR/LF credential rejection and post-connect TOCTOU certificate fingerprint re-check; SFTP SHA-256 host key pinning and 256 KB key-read cap; credential-exfiltration guard on Test Connection.
- **Untrusted Git Hardening** — `execFile('git', args)` with no shell, `-c core.fsmonitor=false -c core.hooksPath= -c protocol.ext.allow=never`, and `GIT_TERMINAL_PROMPT=0`.
- **Hardened Master Lock & Auto-Lock** — `scrypt` (`N=32768, r=8, p=1`), brute-force exponential lockout after 3 failures, configurable idle Auto-Lock (`1–60 min`).
- **Redacted Logging & Export** — Scrubs `PASS`, `ACCT`, `Authorization`, `Cookie`, `Bearer`, URIs, and private key blocks in console, audit log, and JSON export.

Read the full specification in [SECURITY.md](SECURITY.md).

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

### Build Windows Installer & Portable `.exe`

```bash
npm run dist:win
```

Artifacts are generated in `release/`:
- `RemoFTP-1.0.0-setup-x64.exe` (NSIS installer)
- `RemoFTP-1.0.0-portable-x64.exe` (portable executable)

Automated GitHub Releases with **SHA-256 checksums** (`SHA256SUMS.txt`) are built via [.github/workflows/release.yml](.github/workflows/release.yml) on every `v*` tag. Verify downloads in PowerShell:

```powershell
Get-FileHash .\RemoFTP-1.0.0-setup-x64.exe -Algorithm SHA256
```

---

## Project Links

- **Official Website:** [https://remoftp.github.io/](https://remoftp.github.io/)
- **Persian Documentation:** [README.fa.md](README.fa.md)
- **Security Policy:** [SECURITY.md](SECURITY.md)
- **Contributing Guide:** [CONTRIBUTING.md](CONTRIBUTING.md)
- **License:** [MIT License](LICENSE)
- **Ecosystem:** [RemoTeam](https://remoteam.ir/remoftp.html) · [Nima Ebrahimi](https://nimaebrahimi.ir/projects/remoftp.html)

---

## خلاصه فارسی

**RemoFTP** یک کلاینت مدرن، متن‌باز (**MIT**)، امن و هوشـمند **FTP / FTPS / SFTP** برای **ویندوز** است که با هدف جایگزینی ایمن‌تر و ساده‌تر برای FileZilla و WinSCP ساخته شده:

- **ذخیره‌سازی صفر رمز متن‌ساده:** رمزها فقط با **Windows DPAPI** رمزنگاری می‌شوند و هیچ فایل کانفیگ متنی حاوی پسورد نیست.
- **سینک هوشمند و آگاه به گیت:** فقط روی پوشه‌های جفت‌شده (Folder Pairs) کار می‌کند، کامیت‌های سینک‌نشده را جدا می‌کند و بکاپ خودکار برای **Rollback یک‌کلیک** می‌سازد.
- **نهایت امنیت:** پین کردن گواهی TLS/SSH با هشدار MITM، محافظت از فایل‌های حساس (`.env`، کلیدها، `.npmrc`)، قفل با رمز مادر (`scrypt` + ضد Brute-Force)، قفل خودکار بی‌کاری، گارد دو‌لایه برای سرورهای `PROD`، بدون هیچ تله‌متری.
- **دوزبانه واقعی (`فارسی RTL` + `English LTR`)** با تم تاریک Obsidian و روشن Porcelain و فونت `Vazirmatn`.

برای مستندات کامل فارسی: **[README.fa.md](README.fa.md)**
