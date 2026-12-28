# Security Policy

> **Motto:** *Zero-Plaintext. Open-Source. Sync with Certainty.*

RemoFTP treats credential safety, transport integrity, and local host isolation as first-order design requirements.

## Built-in Security Controls

| Control | Implementation |
| --- | --- |
| **Zero-Plaintext Credential Vault** | Passwords and SSH key passphrases are encrypted via OS-backed `safeStorage` (**Windows DPAPI**, bound to the current Windows user). Non-secret config JSON never contains secrets. Writes are refused if OS encryption is unavailable. |
| **Hardened Electron Sandbox** | `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`, strict Content-Security-Policy (`default-src 'self'`), blocked external navigation and popups, single-instance lock. |
| **Validated IPC & Path Traversal Guards** | Every IPC endpoint validates input types/bounds (`electron/security/validator.ts`). Local paths are canonicalized and confined inside `localRoot`. Remote paths reject control characters/null bytes and normalize `..`. |
| **TLS & SSH Identity Pinning** | FTPS verifies certificates with `TLSv1.2+` by default; self-signed certificates require interactive **TOFU SHA-256 fingerprint pinning** with TOCTOU re-check. SFTP verifies server host keys via pinned SHA-256 fingerprints and alerts loudly on mismatch (MITM warning). |
| **Command Injection Immunity** | Git integration runs strictly via `child_process.execFile('git', args)` with no shell interpolation. |
| **XXE-Safe FileZilla Import** | `sitemanager.xml` strips `DOCTYPE` / `ENTITY` declarations and re-encrypts imported credentials straight into the DPAPI vault. |
| **Sensitive File Shield** | `.git/`, `.env`, `.env.*` (except `.env.example`), `*.pem`, `*.key`, `id_rsa*`, `id_ed25519*`, `*.p12`, `*.pfx` are shielded from accidental upload by default. |
| **Redacted Logging** | Protocol console and Security Audit Log scrub `PASS`, tokens, URIs with passwords, and private key blocks before display or storage. |
| **Optional Master Passphrase Lock** | `scrypt` key derivation with 32-byte random salt and constant-time `timingSafeEqual` verification. |
| **Production Safety Guardrails & Undo** | Destructive/overwrite sync actions on `PROD` hosts require explicit confirmation, and previous remote files are backed up locally for 1-click rollback. |
| **Zero Telemetry** | RemoFTP sends zero analytics, crash reports, or usage pings anywhere. |

## Reporting a Vulnerability

Please **do not** open a public issue for security vulnerabilities.
1. Use GitHub Security Advisories (**Report a vulnerability**) on this repository.
2. Include reproduction steps, affected version, and potential impact.
3. We aim to acknowledge reports within 48 hours and release verified fixes with SHA-256 checksums.

## Supported Versions

| Version | Supported |
| --- | --- |
| `1.x` | Yes |
