import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { SnapshotRecord } from '../types';

const MAX_SNAPSHOTS_PER_SITE = 100;

export class SnapshotService {
  private readonly rootDir: string;
  private readonly indexPath: string;
  private records: SnapshotRecord[] = [];

  constructor(userDataDir: string) {
    this.rootDir = path.join(userDataDir, 'snapshots');
    this.indexPath = path.join(this.rootDir, 'index.json');
    this.load();
  }

  private load(): void {
    try {
      if (!fs.existsSync(this.indexPath)) return;
      const parsed = JSON.parse(fs.readFileSync(this.indexPath, 'utf8')) as SnapshotRecord[];
      if (Array.isArray(parsed)) this.records = parsed;
    } catch {
      this.records = [];
    }
  }

  private save(): void {
    fs.mkdirSync(this.rootDir, { recursive: true });
    fs.writeFileSync(this.indexPath, JSON.stringify(this.records, null, 2), 'utf8');
  }

  saveBackup(siteId: string, relativePath: string, action: 'overwrite' | 'delete-remote', data: Buffer): SnapshotRecord {
    const id = `snap_${crypto.randomBytes(6).toString('hex')}`;
    const siteDir = path.join(this.rootDir, siteId);
    fs.mkdirSync(siteDir, { recursive: true });
    const backupFile = path.join(siteDir, `${id}.bak`);
    fs.writeFileSync(backupFile, data);

    const record: SnapshotRecord = {
      id,
      siteId,
      relativePath,
      action,
      size: data.length,
      createdAt: new Date().toISOString(),
      backupFile,
    };
    this.records.push(record);

    // Prune oldest beyond per-site limit
    const siteRecs = this.records.filter((r) => r.siteId === siteId);
    if (siteRecs.length > MAX_SNAPSHOTS_PER_SITE) {
      const toRemove = siteRecs.slice(0, siteRecs.length - MAX_SNAPSHOTS_PER_SITE);
      const removeIds = new Set(toRemove.map((r) => r.id));
      for (const old of toRemove) {
        try {
          if (fs.existsSync(old.backupFile)) fs.unlinkSync(old.backupFile);
        } catch {
          // ignore
        }
      }
      this.records = this.records.filter((r) => !removeIds.has(r.id));
    }

    this.save();
    return record;
  }

  list(siteId?: string): SnapshotRecord[] {
    const list = siteId ? this.records.filter((r) => r.siteId === siteId) : this.records;
    return [...list].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  get(id: string): SnapshotRecord | undefined {
    return this.records.find((r) => r.id === id);
  }

  readBackup(id: string): Buffer | null {
    const rec = this.get(id);
    if (!rec || !fs.existsSync(rec.backupFile)) return null;
    return fs.readFileSync(rec.backupFile);
  }

  remove(id: string): void {
    const rec = this.get(id);
    if (rec) {
      try {
        if (fs.existsSync(rec.backupFile)) fs.unlinkSync(rec.backupFile);
      } catch {
        // ignore
      }
      this.records = this.records.filter((r) => r.id !== id);
      this.save();
    }
  }
}
