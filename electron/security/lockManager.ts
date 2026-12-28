import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

interface LockFile {
  salt: string;
  hash: string;
  algorithm: 'scrypt';
  N?: number;
  r?: number;
  p?: number;
}

const SCRYPT_N = 32768;
const SCRYPT_R = 8;
const SCRYPT_P = 1;
const SCRYPT_MAXMEM = 64 * 1024 * 1024;
const MAX_FREE_ATTEMPTS = 3;
const MAX_LOCKOUT_MS = 30_000;

export class LockManager {
  private readonly filePath: string;
  private config: LockFile | null = null;
  private locked = false;
  private failedAttempts = 0;
  private lockoutUntil = 0;

  constructor(userDataDir: string) {
    this.filePath = path.join(userDataDir, 'master-lock.json');
    this.load();
    if (this.config) this.locked = true;
  }

  private load(): void {
    try {
      if (!fs.existsSync(this.filePath)) return;
      const parsed = JSON.parse(fs.readFileSync(this.filePath, 'utf8')) as LockFile;
      if (parsed && typeof parsed.salt === 'string' && typeof parsed.hash === 'string') {
        this.config = parsed;
      }
    } catch {
      this.config = null;
    }
  }

  private save(): void {
    fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
    if (!this.config) {
      if (fs.existsSync(this.filePath)) fs.unlinkSync(this.filePath);
      return;
    }
    const tmp = `${this.filePath}.${process.pid}.${crypto.randomBytes(4).toString('hex')}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(this.config, null, 2), { encoding: 'utf8', mode: 0o600 });
    fs.renameSync(tmp, this.filePath);
  }

  isEnabled(): boolean {
    return this.config !== null;
  }

  isLocked(): boolean {
    return this.config !== null && this.locked;
  }

  getLockoutRemainingSeconds(): number {
    const remaining = this.lockoutUntil - Date.now();
    return remaining > 0 ? Math.ceil(remaining / 1000) : 0;
  }

  setPassphrase(passphrase: string): void {
    if (typeof passphrase !== 'string' || passphrase.length < 6) {
      throw new Error('Master passphrase must be at least 6 characters');
    }
    if (passphrase.length > 512) {
      throw new Error('Master passphrase is too long');
    }
    const salt = crypto.randomBytes(32);
    const derived = crypto.scryptSync(passphrase, salt, 64, {
      N: SCRYPT_N,
      r: SCRYPT_R,
      p: SCRYPT_P,
      maxmem: SCRYPT_MAXMEM,
    });
    this.config = {
      salt: salt.toString('base64'),
      hash: derived.toString('base64'),
      algorithm: 'scrypt',
      N: SCRYPT_N,
      r: SCRYPT_R,
      p: SCRYPT_P,
    };
    this.locked = false;
    this.failedAttempts = 0;
    this.lockoutUntil = 0;
    this.save();
  }

  verify(passphrase: string): boolean {
    if (!this.config) return true;
    const waitSec = this.getLockoutRemainingSeconds();
    if (waitSec > 0) {
      throw new Error(`Too many failed attempts. Try again in ${waitSec}s.`);
    }
    if (typeof passphrase !== 'string' || passphrase.length > 512) {
      this.registerFailure();
      return false;
    }
    const salt = Buffer.from(this.config.salt, 'base64');
    const expected = Buffer.from(this.config.hash, 'base64');
    const n = Number.isInteger(this.config.N) && (this.config.N ?? 0) >= 16384 ? this.config.N! : 16384;
    const r = Number.isInteger(this.config.r) && (this.config.r ?? 0) >= 8 ? this.config.r! : 8;
    const p = Number.isInteger(this.config.p) && (this.config.p ?? 0) >= 1 ? this.config.p! : 1;
    const actual = crypto.scryptSync(passphrase, salt, 64, {
      N: n,
      r,
      p,
      maxmem: SCRYPT_MAXMEM,
    });
    const ok = expected.length === actual.length && crypto.timingSafeEqual(expected, actual);
    if (ok) {
      this.failedAttempts = 0;
      this.lockoutUntil = 0;
    } else {
      this.registerFailure();
    }
    return ok;
  }

  private registerFailure(): void {
    this.failedAttempts++;
    if (this.failedAttempts >= MAX_FREE_ATTEMPTS) {
      const exponent = Math.min(5, this.failedAttempts - MAX_FREE_ATTEMPTS);
      const delayMs = Math.min(MAX_LOCKOUT_MS, 2000 * 2 ** exponent);
      this.lockoutUntil = Date.now() + delayMs;
    }
  }

  unlock(passphrase: string): boolean {
    if (!this.config) return true;
    const ok = this.verify(passphrase);
    if (ok) this.locked = false;
    return ok;
  }

  lock(): void {
    if (this.config) this.locked = true;
  }

  disable(currentPassphrase: string): boolean {
    if (!this.config) return true;
    if (!this.verify(currentPassphrase)) return false;
    this.config = null;
    this.locked = false;
    this.failedAttempts = 0;
    this.lockoutUntil = 0;
    this.save();
    return true;
  }
}
