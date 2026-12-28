import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { AuditEntry } from '../types';
import { containsControlChars, redactSensitiveText } from './validator';

const MAX_ENTRIES = 500;
const VALID_LEVELS = new Set<AuditEntry['level']>(['info', 'warn', 'security', 'error']);

export class AuditLog {
  private readonly filePath: string;
  private entries: AuditEntry[] = [];
  private listener?: (entry: AuditEntry) => void;

  constructor(userDataDir: string) {
    this.filePath = path.join(userDataDir, 'audit-log.json');
    this.load();
  }

  onEntry(listener: (entry: AuditEntry) => void): void {
    this.listener = listener;
  }

  private load(): void {
    try {
      if (!fs.existsSync(this.filePath)) return;
      const parsed = JSON.parse(fs.readFileSync(this.filePath, 'utf8')) as unknown;
      if (Array.isArray(parsed)) {
        this.entries = parsed
          .filter(
            (e): e is AuditEntry =>
              Boolean(e && typeof e === 'object') &&
              typeof (e as AuditEntry).id === 'string' &&
              typeof (e as AuditEntry).timestamp === 'string' &&
              VALID_LEVELS.has((e as AuditEntry).level) &&
              typeof (e as AuditEntry).category === 'string' &&
              typeof (e as AuditEntry).message === 'string',
          )
          .slice(-MAX_ENTRIES);
      }
    } catch {
      this.entries = [];
    }
  }

  private persist(): void {
    try {
      fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
      const tmp = `${this.filePath}.${process.pid}.${crypto.randomBytes(4).toString('hex')}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(this.entries, null, 2), { encoding: 'utf8', mode: 0o600 });
      fs.renameSync(tmp, this.filePath);
    } catch {
      // Non-fatal
    }
  }

  record(level: AuditEntry['level'], category: string, message: string, siteId?: string): AuditEntry {
    const safeCategory = containsControlChars(category) ? 'general' : category.slice(0, 40);
    const entry: AuditEntry = {
      id: crypto.randomUUID(),
      timestamp: new Date().toISOString(),
      level: VALID_LEVELS.has(level) ? level : 'info',
      category: safeCategory,
      siteId: siteId && !containsControlChars(siteId) ? siteId.slice(0, 80) : undefined,
      message: redactSensitiveText(message).slice(0, 1000),
    };
    this.entries.push(entry);
    if (this.entries.length > MAX_ENTRIES) {
      this.entries = this.entries.slice(-MAX_ENTRIES);
    }
    this.persist();
    this.listener?.(entry);
    return entry;
  }

  list(limit = 200): AuditEntry[] {
    const bounded = Math.max(1, Math.min(MAX_ENTRIES, Math.floor(Number(limit) || 200)));
    return this.entries.slice(-bounded).reverse();
  }

  exportRedactedJson(): string {
    return JSON.stringify(
      {
        exportedAt: new Date().toISOString(),
        app: 'RemoFTP',
        redacted: true,
        entries: this.entries.map((e) => ({ ...e, message: redactSensitiveText(e.message) })),
      },
      null,
      2,
    );
  }

  clear(): void {
    this.entries = [];
    this.persist();
  }
}
