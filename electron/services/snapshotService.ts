import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { resolveSafeLocalPath, validateId } from '../security/validator';
import type { SnapshotRecord } from '../types';

const MAX_SNAPSHOTS_PER_SITE = 100;
const MAX_SNAPSHOT_BYTES = 5 * 1024 * 1024;

export class SnapshotService {
  private readonly rootDir: string;
  private readonly indexPath: string;
  private records: SnapshotRecord[] = [];

  constructor(userDataDir: string) {
    this.rootDir = path.resolve(userDataDir, 'snapshots');
    this.indexPath = path.join(this.rootDir, 'index.json');
    this.load();
  }

  private isInsideRoot(filePath: string): boolean {
    const abs = path.resolve(filePath);
    const cmpRoot = process.platform === 'win32' ? this.rootDir.toLowerCase() : this.rootDir;
    const cmpAbs = process.platform === 'win32' ? abs.toLowerCase() : abs;
    const sep = path.sep;
    return cmpAbs.startsWith(cmpRoot.endsWith(sep) ? cmpRoot : cmpRoot + sep);
  }

  private load(): void {
    try {
      if (!fs.existsSync(this.indexPath)) return;
      const parsed = JSON.parse(fs.readFileSync(this.indexPath, 'utf8')) as unknown;
      if (Array.isArray(parsed)) {
        this.records = parsed.filter(
          (r): r is SnapshotRecord =>
            Boolean(r && typeof r === 'object') &&
            typeof (r as SnapshotRecord).id === 'string' &&
            typeof (r as SnapshotRecord).siteId === 'string' &&
            typeof (r as SnapshotRecord).backupFile === 'string' &&
            this.isInsideRoot((r as SnapshotRecord).backupFile),
        );
      }
    } catch {
      this.records = [];
    }
  }

  private save(): void {
    fs.mkdirSync(this.rootDir, { recursive: true, mode: 0o700 });
    const tmp = `${this.indexPath}.${process.pid}.${crypto.randomBytes(4).toString('hex')}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(this.records, null, 2), { encoding: 'utf8', mode: 0o600 });
    fs.renameSync(tmp, this.indexPath);
  }

  saveBackup(
    siteId: string,
    relativePath: string,
    action: 'overwrite' | 'delete-remote',
    data: Buffer,
    meta?: { pairId?: string; remotePath?: string },
  ): SnapshotRecord {
    const safeSiteId = validateId(siteId);
    if (data.length > MAX_SNAPSHOT_BYTES) {
      throw new Error('Snapshot exceeds maximum backup size (5 MB)');
    }
    const id = `snap_${crypto.randomBytes(6).toString('hex')}`;
    const backupFile = resolveSafeLocalPath(this.rootDir, path.join(safeSiteId, `${id}.bak`));
    fs.mkdirSync(path.dirname(backupFile), { recursive: true, mode: 0o700 });
    fs.writeFileSync(backupFile, data, { mode: 0o600 });

    const record: SnapshotRecord = {
      id,
      siteId: safeSiteId,
      pairId: meta?.pairId,
      remotePath: meta?.remotePath,
      relativePath,
      action,
      size: data.length,
      createdAt: new Date().toISOString(),
      backupFile,
    };
    this.records.push(record);

    // Prune oldest beyond per-site limit
    const siteRecs = this.records.filter((r) => r.siteId === safeSiteId);
    if (siteRecs.length > MAX_SNAPSHOTS_PER_SITE) {
      const toRemove = siteRecs.slice(0, siteRecs.length - MAX_SNAPSHOTS_PER_SITE);
      const removeIds = new Set(toRemove.map((r) => r.id));
      for (const old of toRemove) {
        try {
          if (this.isInsideRoot(old.backupFile) && fs.existsSync(old.backupFile)) {
            fs.unlinkSync(old.backupFile);
          }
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
    if (!rec || !this.isInsideRoot(rec.backupFile) || !fs.existsSync(rec.backupFile)) return null;
    if (fs.lstatSync(rec.backupFile).isSymbolicLink()) return null;
    return fs.readFileSync(rec.backupFile);
  }

  remove(id: string): void {
    const rec = this.get(id);
    if (rec) {
      try {
        if (this.isInsideRoot(rec.backupFile) && fs.existsSync(rec.backupFile)) {
          fs.unlinkSync(rec.backupFile);
        }
      } catch {
        // ignore
      }
      this.records = this.records.filter((r) => r.id !== id);
      this.save();
    }
  }

  deleteSiteSnapshots(siteId: string): void {
    const safeSiteId = validateId(siteId);
    const toRemove = this.records.filter((r) => r.siteId === safeSiteId);
    for (const old of toRemove) {
      try {
        if (this.isInsideRoot(old.backupFile) && fs.existsSync(old.backupFile)) {
          fs.unlinkSync(old.backupFile);
        }
      } catch {
        // ignore
      }
    }
    this.records = this.records.filter((r) => r.siteId !== safeSiteId);
    try {
      const siteDir = resolveSafeLocalPath(this.rootDir, safeSiteId);
      if (this.isInsideRoot(siteDir) && fs.existsSync(siteDir)) {
        fs.rmSync(siteDir, { recursive: true, force: true });
      }
    } catch {
      // ignore
    }
    this.save();
  }
}
