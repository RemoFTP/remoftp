# Security Policy

> **Motto:** *Zero-Plaintext. Open-Source. Sync with Certainty.*

RemoFTP treats credential safety, transport integrity, and local host isolation as first-order design requirements.

## Built-in Security Controls

| Control | Implementation |
| --- | --- |
| **Zero-Plaintext Credential Vault** | Passwords and SSH key passphrases are encrypted via OS-backed `safeStorage` (**Windows DPAPI**, bound to the current Windows user). Non-secret config JSON never contains secrets. Writes are refused if OS encryption is unavailable. Prototype-pollution keys are rejected, writes are atomic (`0600`), and corrupted vault/config files are backed up instead of wiped. |
| **Hardened Electron Sandbox** | `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`, strict HTTP-header & build-time Content-Security-Policy (`default-src 'self'`, `connect-src 'self'`, `form-action 'none'`, zero localhost allowance in production), `X-Content-Type-Options: nosniff`, all Chromium permissions denied, navigation locked strictly to bundled `index.html`, webviews & popups blocked, single-instance lock. |
| **Validated IPC & Symlink-Safe Path Guards** | Every IPC endpoint requires unlock (except status/unlock/disconnect) and validates payloads (`electron/security/validator.ts`). `queue:enqueue` restricts directions strictly to `upload`/`download`. Local paths reject traversal, NTFS Alternate Data Streams (`:`), Windows reserved device names (`CON`, `NUL`, `COM*`, `LPT*`), and symlink/junction escapes via `realpathSync` containment checks. |
| **TLS & SSH Identity Pinning** | FTPS enforces `TLSv1.2+` and rejects CR/LF in credentials; self-signed certificates require interactive **TOFU SHA-256 fingerprint pinning** with certificate expiry/issuer display and fingerprint verification before login. SFTP verifies SHA-256 server host keys (formatted without double-hashing), caps private key reads to 256 KB, and warns loudly on mismatch (MITM). Concurrent prompts coalesce per host+fingerprint. |
| **Credential Exfiltration Prevention** | Testing a modified host profile only reuses stored vault credentials if `host`, `port`, `protocol`, and `username` match the saved entry exactly. |
| **Single-Channel FTP Serialization & Atomic Writes** | FTP/FTPS operations are serialized per site via an exclusive mutex so control connections cannot interleave or corrupt transfers. Downloads write to a random `.part` sibling file and atomically rename on completion. |
| **Command Injection & Untrusted Git Hardening** | Git runs strictly via `child_process.execFile('git', args)` with no shell, plus `-c core.fsmonitor=false -c core.hooksPath= -c protocol.ext.allow=never` and `GIT_TERMINAL_PROMPT=0` so untrusted repos cannot execute code via `.git/config`. |
| **Safe Live Edit** | Remote executable and script extensions (`.exe`, `.bat`, `.cmd`, `.ps1`, `.vbs`, `.js`, `.hta`, `.lnk`, `.scr`, etc.) are blocked from auto-opening. Temp folders use random 128-bit IDs with `0700` permissions and are cleaned up on boot and exit. |
| **XXE-Safe FileZilla Import** | Pre-read `lstatSync` symlink and 5 MB checks, full `DOCTYPE` (including internal DTD subsets) / `ENTITY` / `NOTATION` stripping, and immediate DPAPI encryption of imported passwords. |
| **Sensitive File Shield** | `.git/`, `.env`, `.env.*` (except `.env.example`/`.sample`/`.template`/`.dist`), `*.pem`, `*.key`, `*.p12`, `*.pfx`, `*.jks`, `*.keystore`, `*.ovpn`, `*.tfstate`, `id_rsa*`, `id_ed25519*`, `.npmrc`, `.pypirc`, `.netrc`, `.htpasswd`, `credentials.json`, `service-account*.json`, and `secrets.*` are shielded from accidental upload by default. Ignore patterns are bounded and normalized to prevent ReDoS. |
| **Redacted Logging & Export** | Protocol console and Security Audit Log scrub `PASS`, `ACCT`, `Authorization`, `Cookie`, `Set-Cookie`, `X-API-Key`, `Bearer`, URIs with passwords, and private key blocks before display, persistence, or JSON export. |
| **Master Passphrase Lock & Auto-Lock** | Hardened `scrypt` (`N=32768, r=8, p=1`, 32-byte salt, constant-time `timingSafeEqual`), brute-force exponential lockout after 3 failed attempts, and configurable idle Auto-Lock timer (`1–60 min`). |
| **Production Safety Guardrails & Folder-Pair Undo** | Destructive or upload sync actions on `PROD` hosts require explicit confirmation enforced in **both** renderer and IPC main handler. Previous remote files are backed up locally with exact folder-pair `remotePath` metadata for 1-click rollback (`0600`, validated containment, auto-cleaned on site delete). |
| **Zero Telemetry** | RemoFTP sends zero analytics, crash reports, or usage pings anywhere. |

## Known Upstream Dependency Advisories (Tracking)

RemoFTP enforces input validation mitigations for `basic-ftp` (CR/LF credential rejection, bounded recursive directory listings) while awaiting a SemVer-major compatibility upgrade test for `basic-ftp@6.x` and `diff@10.x`.

## Reporting a Vulnerability

Please **do not** open a public issue for security vulnerabilities.
1. Use GitHub Security Advisories (**Report a vulnerability**) on this repository.
2. Include reproduction steps, affected version, and potential impact.
3. We aim to acknowledge reports within 48 hours and release verified fixes with SHA-256 checksums.

## Supported Versions

| Version | Supported |
| --- | --- |
| `1.x` | Yes |
