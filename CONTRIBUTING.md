# Contributing to RemoFTP

Thank you for helping keep RemoFTP fast, beautiful, open-source, and security-first!

## Development Setup

```bash
npm install
npm run typecheck
npm test
npm run dev
```

## Building Windows Artifacts

```bash
npm run build
npm run dist:win
```

## Pull Request Guidelines

- Never introduce plaintext secret storage, `exec()` shell interpolation, or disabled TLS verification without explicit user TOFU verification.
- Keep UI strings bilingual in both `src/i18n/en.ts` and `src/i18n/fa.ts`.
- Keep paths, hostnames, commit SHAs, sizes, and diffs strictly `LTR` (`font-mono-code`).
- Add tests under `tests/` using Node's built-in `node:test` runner for any new backend/security/sync logic.
- Ensure `npm run typecheck`, `npm test`, and `npm run build` pass before opening a PR.
