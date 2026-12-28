import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { redactSensitiveText } from './validator';
import type { AuditEntry } from '../types';

const MAX_ENTRIES = 500;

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
      const parsed = JSON.parse(fs.readFileSync(this.filePath, 'utf8')) as AuditEntry[];
      if (Array.isArray(parsed)) this.entries = parsed.slice(-MAX_ENTRIES);
    } catch {
      this.entries = [];
    }
  }

  private persist(): void {
    try {
      fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
      fs.writeFileSync(this.filePath, JSON.stringify(this.entries, null, 2), 'utf8');
    } catch {
      // Non-fatal
    }
  }

  record(level: AuditEntry['level'], category: string, message: string, siteId?: string): AuditEntry {
    const entry: AuditEntry = {
      id: crypto.randomUUID(),
      timestamp: new Date().toISOString(),
      level,
      category,
      siteId,
      message: redactSensitiveText(message),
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
    return this.entries.slice(-limit).reverse();
  }

  clear(): void {
    this.entries = [];
    this.persist();
  }
}
