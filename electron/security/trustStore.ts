import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { TrustEntry, TrustPromptRequest } from '../types';
import { validateSafeKey } from './validator';

export type TrustVerifierCallback = (prompt: TrustPromptRequest) => Promise<boolean>;

export function computeSha256Fingerprint(raw: Buffer): string {
  const hash = crypto.createHash('sha256').update(raw).digest('hex').toUpperCase();
  return hash.match(/.{2}/g)?.join(':') ?? hash;
}

export function formatHexFingerprint(hexDigest: string): string {
  const cleaned = hexDigest.replace(/[^0-9a-f]/gi, '').toUpperCase();
  if (!cleaned) return '';
  return cleaned.match(/.{2}/g)?.join(':') ?? cleaned;
}

export class TrustStore {
  private readonly filePath: string;
  private entries: Record<string, TrustEntry> = Object.create(null) as Record<string, TrustEntry>;
  private readonly inFlight = new Map<string, Promise<boolean>>();
  private promptHandler?: TrustVerifierCallback;

  constructor(userDataDir: string) {
    this.filePath = path.join(userDataDir, 'trust-store.json');
    this.load();
  }

  setPromptHandler(handler: TrustVerifierCallback): void {
    this.promptHandler = handler;
  }

  private load(): void {
    try {
      if (!fs.existsSync(this.filePath)) return;
      const parsed = JSON.parse(fs.readFileSync(this.filePath, 'utf8')) as Record<string, TrustEntry>;
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        const clean = Object.create(null) as Record<string, TrustEntry>;
        for (const [k, v] of Object.entries(parsed)) {
          if (!v || typeof v !== 'object' || typeof v.fingerprint !== 'string') continue;
          try {
            clean[validateSafeKey(k)] = v;
          } catch {
            // Skip invalid entry keys
          }
        }
        this.entries = clean;
      }
    } catch {
      this.entries = Object.create(null) as Record<string, TrustEntry>;
    }
  }

  private save(): void {
    fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
    const plain: Record<string, TrustEntry> = {};
    for (const [k, v] of Object.entries(this.entries)) {
      plain[k] = v;
    }
    const tmp = `${this.filePath}.${process.pid}.${crypto.randomBytes(4).toString('hex')}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(plain, null, 2), { encoding: 'utf8', mode: 0o600 });
    fs.renameSync(tmp, this.filePath);
  }

  makeKey(protocol: 'ftps' | 'sftp', host: string, port: number): string {
    return `${protocol}:${host.toLowerCase()}:${port}`;
  }

  list(): TrustEntry[] {
    return Object.values(this.entries).sort((a, b) => b.lastSeen.localeCompare(a.lastSeen));
  }

  revoke(key: string): boolean {
    let safeKey: string;
    try {
      safeKey = validateSafeKey(key);
    } catch {
      return false;
    }
    if (Object.prototype.hasOwnProperty.call(this.entries, safeKey)) {
      delete this.entries[safeKey];
      this.save();
      return true;
    }
    return false;
  }

  async verifyOrPrompt(params: {
    protocol: 'ftps' | 'sftp';
    host: string;
    port: number;
    fingerprint: string;
    subject?: string;
    issuer?: string;
    validTo?: string;
  }): Promise<boolean> {
    const key = this.makeKey(params.protocol, params.host, params.port);
    const flightKey = `${key}|${params.fingerprint}`;
    const existingFlight = this.inFlight.get(flightKey);
    if (existingFlight) {
      return existingFlight;
    }

    const work = this.verifyOrPromptInner(key, params).finally(() => {
      this.inFlight.delete(flightKey);
    });
    this.inFlight.set(flightKey, work);
    return work;
  }

  private async verifyOrPromptInner(
    key: string,
    params: {
      protocol: 'ftps' | 'sftp';
      host: string;
      port: number;
      fingerprint: string;
      subject?: string;
      issuer?: string;
      validTo?: string;
    },
  ): Promise<boolean> {
    const existing = Object.prototype.hasOwnProperty.call(this.entries, key) ? this.entries[key] : undefined;
    const now = new Date().toISOString();

    if (existing && existing.fingerprint === params.fingerprint) {
      existing.lastSeen = now;
      this.save();
      return true;
    }

    if (!this.promptHandler) {
      return false;
    }

    const requestId = crypto.randomUUID();
    const accepted = await this.promptHandler({
      requestId,
      protocol: params.protocol,
      host: params.host,
      port: params.port,
      reason: existing ? 'mismatch' : 'unknown',
      fingerprint: params.fingerprint,
      previousFingerprint: existing?.fingerprint,
      subject: params.subject,
      issuer: params.issuer,
      validTo: params.validTo,
    });

    if (accepted) {
      this.entries[key] = {
        key,
        protocol: params.protocol,
        host: params.host,
        port: params.port,
        fingerprint: params.fingerprint,
        subject: params.subject,
        issuer: params.issuer,
        validTo: params.validTo,
        firstSeen: existing ? existing.firstSeen : now,
        lastSeen: now,
      };
      this.save();
    }
    return accepted;
  }
}
