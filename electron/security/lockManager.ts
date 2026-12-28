import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

interface LockFile {
  salt: string;
  hash: string;
  algorithm: 'scrypt';
}

export class LockManager {
  private readonly filePath: string;
  private config: LockFile | null = null;
  private locked = false;

  constructor(userDataDir: string) {
    this.filePath = path.join(userDataDir, 'master-lock.json');
    this.load();
    if (this.config) this.locked = true;
  }

  private load(): void {
    try {
      if (!fs.existsSync(this.filePath)) return;
      const parsed = JSON.parse(fs.readFileSync(this.filePath, 'utf8')) as LockFile;
      if (parsed && parsed.salt && parsed.hash) this.config = parsed;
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
    fs.writeFileSync(this.filePath, JSON.stringify(this.config, null, 2), { encoding: 'utf8', mode: 0o600 });
  }

  isEnabled(): boolean {
    return this.config !== null;
  }

  isLocked(): boolean {
    return this.config !== null && this.locked;
  }

  setPassphrase(passphrase: string): void {
    if (passphrase.length < 6) {
      throw new Error('Master passphrase must be at least 6 characters');
    }
    const salt = crypto.randomBytes(32);
    const derived = crypto.scryptSync(passphrase, salt, 64);
    this.config = {
      salt: salt.toString('base64'),
      hash: derived.toString('base64'),
      algorithm: 'scrypt',
    };
    this.locked = false;
    this.save();
  }

  verify(passphrase: string): boolean {
    if (!this.config) return true;
    const salt = Buffer.from(this.config.salt, 'base64');
    const expected = Buffer.from(this.config.hash, 'base64');
    const actual = crypto.scryptSync(passphrase, salt, 64);
    if (expected.length !== actual.length) return false;
    return crypto.timingSafeEqual(expected, actual);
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
    this.save();
    return true;
  }
}
