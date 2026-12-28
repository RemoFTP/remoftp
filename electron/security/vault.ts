import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export interface VaultCryptoBackend {
  name: string;
  isAvailable(): boolean;
  encrypt(plaintext: string): string;
  decrypt(ciphertext: string): string;
}

/**
 * AES-256-GCM fallback backend used only in unit tests or environments
 * where an injected key is explicitly provided (never writes plaintext!).
 */
export function createAesTestBackend(passphrase: string): VaultCryptoBackend {
  const key = crypto.scryptSync(passphrase, 'remoftp-test-vault-salt-v1', 32);
  return {
    name: 'AES-256-GCM (test)',
    isAvailable: () => true,
    encrypt(plaintext: string): string {
      const iv = crypto.randomBytes(12);
      const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
      const enc = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
      const tag = cipher.getAuthTag();
      return Buffer.concat([iv, tag, enc]).toString('base64');
    },
    decrypt(ciphertext: string): string {
      const buf = Buffer.from(ciphertext, 'base64');
      const iv = buf.subarray(0, 12);
      const tag = buf.subarray(12, 28);
      const enc = buf.subarray(28);
      const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
      decipher.setAuthTag(tag);
      return Buffer.concat([decipher.update(enc), decipher.final()]).toString('utf8');
    },
  };
}

interface VaultFile {
  version: 1;
  backend: string;
  entries: Record<string, string>;
}

/**
 * Zero-plaintext encrypted credential vault.
 * Uses Windows DPAPI via Electron safeStorage in production; refuses plaintext writes.
 */
export class SecretVault {
  private readonly filePath: string;
  private readonly backend: VaultCryptoBackend;
  private entries: Record<string, string> = {};

  constructor(userDataDir: string, backend: VaultCryptoBackend) {
    this.filePath = path.join(userDataDir, 'vault.enc.json');
    this.backend = backend;
    this.load();
  }

  private load(): void {
    try {
      if (!fs.existsSync(this.filePath)) return;
      const raw = fs.readFileSync(this.filePath, 'utf8');
      const parsed = JSON.parse(raw) as Partial<VaultFile>;
      if (parsed && parsed.entries && typeof parsed.entries === 'object') {
        this.entries = { ...parsed.entries };
      }
    } catch {
      this.entries = {};
    }
  }

  private save(): void {
    fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
    const payload: VaultFile = {
      version: 1,
      backend: this.backend.name,
      entries: this.entries,
    };
    const tmp = `${this.filePath}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(payload, null, 2), { encoding: 'utf8', mode: 0o600 });
    fs.renameSync(tmp, this.filePath);
  }

  isAvailable(): boolean {
    return this.backend.isAvailable();
  }

  getBackendName(): string {
    return this.backend.name;
  }

  count(): number {
    return Object.keys(this.entries).length;
  }

  hasSecret(key: string): boolean {
    return Object.prototype.hasOwnProperty.call(this.entries, key);
  }

  setSecret(key: string, plaintext: string): void {
    if (!this.backend.isAvailable()) {
      throw new Error('OS encrypted storage is unavailable. Refusing to save plaintext credentials.');
    }
    this.entries[key] = this.backend.encrypt(plaintext);
    this.save();
  }

  getSecret(key: string): string | undefined {
    const enc = this.entries[key];
    if (!enc) return undefined;
    if (!this.backend.isAvailable()) {
      throw new Error('OS encrypted storage is unavailable to decrypt stored secret.');
    }
    return this.backend.decrypt(enc);
  }

  deleteSecret(key: string): void {
    if (this.hasSecret(key)) {
      delete this.entries[key];
      this.save();
    }
  }

  deleteByPrefix(prefix: string): void {
    let changed = false;
    for (const key of Object.keys(this.entries)) {
      if (key.startsWith(prefix)) {
        delete this.entries[key];
        changed = true;
      }
    }
    if (changed) this.save();
  }

  wipeAll(): void {
    this.entries = {};
    this.save();
  }
}
