import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { AuditLog } from '../security/auditLog';
import { joinRemotePath, resolveContainedRealPath } from '../security/validator';
import type { TransferJob, TransferTelemetry } from '../types';
import type { ConfigStore } from './configStore';
import type { PoolManager } from './poolManager';
import type { SnapshotService } from './snapshotService';

const HISTORY_LIMIT = 200;

export class TransferQueue {
  private jobs: TransferJob[] = [];
  private activeCount = 0;
  private paused = false;
  private speedHistory: number[] = Array(30).fill(0);
  private lastSampleBytes = 0;
  private lastSampleTime = Date.now();
  private totalTransferredAccumulator = 0;
  private telemetryTimer: NodeJS.Timeout | null = null;
  private onUpdate?: (jobs: TransferJob[], telemetry: TransferTelemetry) => void;
  private onBatchComplete?: (siteId: string) => void;

  constructor(
    private readonly configStore: ConfigStore,
    private readonly pool: PoolManager,
    private readonly snapshots: SnapshotService,
    private readonly auditLog: AuditLog,
  ) {}

  start(
    onUpdate: (jobs: TransferJob[], telemetry: TransferTelemetry) => void,
    onBatchComplete: (siteId: string) => void,
  ): void {
    this.onUpdate = onUpdate;
    this.onBatchComplete = onBatchComplete;
    if (!this.telemetryTimer) {
      this.telemetryTimer = setInterval(() => this.sampleTelemetry(), 1000);
    }
  }

  stop(): void {
    if (this.telemetryTimer) {
      clearInterval(this.telemetryTimer);
      this.telemetryTimer = null;
    }
  }

  private sampleTelemetry(): void {
    const now = Date.now();
    const dt = Math.max(0.25, (now - this.lastSampleTime) / 1000);
    const delta = Math.max(0, this.totalTransferredAccumulator - this.lastSampleBytes);
    const speed = this.activeCount > 0 ? Math.round(delta / dt) : 0;
    this.lastSampleBytes = this.totalTransferredAccumulator;
    this.lastSampleTime = now;
    this.speedHistory = [...this.speedHistory.slice(1), speed];
    if (this.activeCount > 0 || speed > 0) {
      this.emitUpdate();
    }
  }

  getSnapshot(): { jobs: TransferJob[]; telemetry: TransferTelemetry } {
    return {
      jobs: this.jobs.map((j) => ({ ...j })),
      telemetry: this.getTelemetry(),
    };
  }

  getTelemetry(): TransferTelemetry {
    const queuedCount = this.jobs.filter((j) => j.status === 'queued').length;
    const runningCount = this.jobs.filter((j) => j.status === 'running').length;
    const completedCount = this.jobs.filter((j) => j.status === 'completed').length;
    const failedCount = this.jobs.filter((j) => j.status === 'failed').length;
    const activeSpeedBps = this.speedHistory[this.speedHistory.length - 1] ?? 0;
    return { activeSpeedBps, speedHistory: [...this.speedHistory], queuedCount, runningCount, completedCount, failedCount };
  }

  private emitUpdate(): void {
    this.onUpdate?.(this.jobs.map((j) => ({ ...j })), this.getTelemetry());
  }

  enqueue(items: Array<{
    siteId: string;
    pairId?: string;
    pairLabel?: string;
    direction: TransferJob['direction'];
    relativePath: string;
    targetRelativePath?: string;
    totalBytes?: number;
  }>): TransferJob[] {
    const created: TransferJob[] = [];
    for (const item of items) {
      const site = this.configStore.getSite(item.siteId);
      if (!site) continue;
      const pair = item.pairId ? site.folderPairs.find((p) => p.id === item.pairId) : undefined;
      const baseLocal = pair ? pair.localPath : site.localRoot;
      const baseRemote = pair ? pair.remotePath : site.remoteRoot;
      const targetRel = item.targetRelativePath ?? item.relativePath;
      const localPath = resolveContainedRealPath(
        baseLocal,
        item.direction === 'download' ? targetRel : item.relativePath,
      );
      const remotePath = joinRemotePath(baseRemote, targetRel);
      let totalBytes = item.totalBytes ?? 0;
      if (item.direction === 'upload' && totalBytes === 0 && fs.existsSync(localPath)) {
        try {
          totalBytes = fs.statSync(localPath).size;
        } catch {
          totalBytes = 0;
        }
      }
      // Smart priority: small code files upload before large media assets!
      const priority = totalBytes < 128 * 1024 ? 1 : totalBytes < 2 * 1024 * 1024 ? 2 : 3;

      const job: TransferJob = {
        id: `job_${crypto.randomBytes(5).toString('hex')}`,
        siteId: site.id,
        siteName: site.name,
        pairId: pair?.id,
        pairLabel: pair?.label ?? item.pairLabel,
        direction: item.direction,
        relativePath: item.relativePath,
        localPath,
        remotePath,
        totalBytes,
        transferredBytes: 0,
        speedBps: 0,
        status: 'queued',
        priority,
        attempts: 0,
        createdAt: new Date().toISOString(),
      };
      this.jobs.unshift(job);
      created.push(job);
    }

    if (this.jobs.length > HISTORY_LIMIT) {
      const active = this.jobs.filter((j) => j.status === 'queued' || j.status === 'running' || j.status === 'paused');
      const finished = this.jobs
        .filter((j) => j.status === 'completed' || j.status === 'failed' || j.status === 'cancelled')
        .slice(0, Math.max(0, HISTORY_LIMIT - active.length));
      this.jobs = [...active, ...finished];
    }

    this.emitUpdate();
    this.pump();
    return created;
  }

  pauseAll(): void {
    this.paused = true;
    for (const j of this.jobs) {
      if (j.status === 'queued') j.status = 'paused';
    }
    this.emitUpdate();
  }

  resumeAll(): void {
    this.paused = false;
    for (const j of this.jobs) {
      if (j.status === 'paused') j.status = 'queued';
    }
    this.emitUpdate();
    this.pump();
  }

  cancelJob(jobId: string): void {
    const job = this.jobs.find((j) => j.id === jobId);
    if (job && (job.status === 'queued' || job.status === 'paused')) {
      job.status = 'cancelled';
      this.emitUpdate();
    }
  }

  retryFailed(): void {
    for (const j of this.jobs) {
      if (j.status === 'failed' || j.status === 'cancelled') {
        j.status = 'queued';
        j.error = undefined;
      }
    }
    this.paused = false;
    this.emitUpdate();
    this.pump();
  }

  clearCompleted(): void {
    this.jobs = this.jobs.filter((j) => j.status === 'queued' || j.status === 'running' || j.status === 'paused');
    this.emitUpdate();
  }

  private pump(): void {
    if (this.paused) return;
    const prefs = this.configStore.getPreferences();
    const maxConcurrent = Math.min(8, Math.max(1, prefs.maxConcurrentTransfers || 3));

    while (this.activeCount < maxConcurrent) {
      const activeFtpSites = new Set(
        this.jobs
          .filter((j) => j.status === 'running')
          .filter((j) => {
            const s = this.configStore.getSite(j.siteId);
            return s && s.protocol !== 'sftp';
          })
          .map((j) => j.siteId),
      );
      const next = this.jobs
        .filter((j) => {
          if (j.status !== 'queued') return false;
          const s = this.configStore.getSite(j.siteId);
          // basic-ftp shares one control channel per site; serialize FTP/FTPS jobs per site
          if (s && s.protocol !== 'sftp' && activeFtpSites.has(j.siteId)) return false;
          return true;
        })
        .sort((a, b) => a.priority - b.priority)[0];
      if (!next) break;
      this.runJob(next).catch(() => {
        // Handled inside runJob
      });
    }
  }

  private async runJob(job: TransferJob): Promise<void> {
    this.activeCount++;
    job.status = 'running';
    job.attempts++;
    this.emitUpdate();

    const site = this.configStore.getSite(job.siteId);
    const affectedSiteId = job.siteId;

    try {
      if (!site) throw new Error('Site no longer exists');
      await this.pool.connect(site.id);

      let prevBytes = 0;
      const startedAt = Date.now();
      const onProgress = (bytes: number) => {
        const delta = Math.max(0, bytes - prevBytes);
        prevBytes = bytes;
        this.totalTransferredAccumulator += delta;
        job.transferredBytes = bytes;
        const elapsed = Math.max(0.1, (Date.now() - startedAt) / 1000);
        job.speedBps = Math.round(bytes / elapsed);
      };

      const pair = job.pairId ? site.folderPairs.find((p) => p.id === job.pairId) : undefined;
      const baseLocal = pair ? pair.localPath : site.localRoot;

      await this.pool.runWithClient(site.id, async (client) => {
        if (job.direction === 'upload') {
          resolveContainedRealPath(baseLocal, job.relativePath);
          if (site.backupBeforeOverwrite) {
            try {
              const existing = await client.stat(job.remotePath);
              if (existing && existing.type === 'file' && existing.size <= 5 * 1024 * 1024) {
                const oldData = await client.readBuffer(job.remotePath, 5 * 1024 * 1024);
                this.snapshots.saveBackup(site.id, job.relativePath, 'overwrite', oldData, {
                  pairId: job.pairId,
                  remotePath: job.remotePath,
                });
              }
            } catch {
              // New file or unreadable backup — proceed cleanly
            }
          }
          await client.uploadFile(job.localPath, job.remotePath, onProgress);
          const stat = fs.statSync(job.localPath);
          const remoteStat = await client.stat(job.remotePath).catch(() => null);
          const sigKey = job.pairId ? `${job.pairId}:${job.relativePath}` : job.relativePath;
          this.configStore.setFileSignature(site.id, sigKey, {
            size: stat.size,
            localMtime: stat.mtimeMs,
            remoteMtime: remoteStat?.modifiedAt ?? stat.mtimeMs,
            syncedAt: Date.now(),
          });
          this.auditLog.record('info', 'upload', `Uploaded ${job.relativePath} → ${site.name}`, site.id);
        } else if (job.direction === 'download') {
          const safeDest = resolveContainedRealPath(baseLocal, path.relative(baseLocal, job.localPath));
          fs.mkdirSync(path.dirname(safeDest), { recursive: true });
          const tempPart = `${safeDest}.remoftp-${crypto.randomBytes(6).toString('hex')}.part`;
          try {
            await client.downloadFile(job.remotePath, tempPart, onProgress);
            fs.renameSync(tempPart, safeDest);
          } catch (dlErr) {
            try {
              if (fs.existsSync(tempPart)) fs.unlinkSync(tempPart);
            } catch {
              // ignore cleanup failure
            }
            throw dlErr;
          }
          const stat = fs.statSync(safeDest);
          const remoteStat = await client.stat(job.remotePath).catch(() => null);
          const sigKey = job.pairId ? `${job.pairId}:${job.relativePath}` : job.relativePath;
          this.configStore.setFileSignature(site.id, sigKey, {
            size: stat.size,
            localMtime: stat.mtimeMs,
            remoteMtime: remoteStat?.modifiedAt ?? stat.mtimeMs,
            syncedAt: Date.now(),
          });
          this.auditLog.record('info', 'download', `Downloaded ${job.relativePath} ← ${site.name}`, site.id);
        } else if (job.direction === 'delete-remote') {
          if (site.backupBeforeOverwrite) {
            try {
              const existing = await client.stat(job.remotePath);
              if (existing && existing.type === 'file' && existing.size <= 5 * 1024 * 1024) {
                const oldData = await client.readBuffer(job.remotePath, 5 * 1024 * 1024);
                this.snapshots.saveBackup(site.id, job.relativePath, 'delete-remote', oldData, {
                  pairId: job.pairId,
                  remotePath: job.remotePath,
                });
              }
            } catch {
              // ignore
            }
          }
          await client.deleteFile(job.remotePath);
          const sigKey = job.pairId ? `${job.pairId}:${job.relativePath}` : job.relativePath;
          this.configStore.removeFileSignature(site.id, sigKey);
          this.auditLog.record('warn', 'delete', `Deleted remote ${job.relativePath} on ${site.name}`, site.id);
        } else if (job.direction === 'delete-local') {
          const safeTarget = resolveContainedRealPath(baseLocal, job.relativePath);
          if (fs.existsSync(safeTarget) && !fs.lstatSync(safeTarget).isSymbolicLink()) {
            fs.unlinkSync(safeTarget);
          }
          const sigKey = job.pairId ? `${job.pairId}:${job.relativePath}` : job.relativePath;
          this.configStore.removeFileSignature(site.id, sigKey);
        }
      });

      job.status = 'completed';
      job.transferredBytes = job.totalBytes || job.transferredBytes;
      job.completedAt = new Date().toISOString();
      const freshSite = this.configStore.getSite(site.id);
      if (freshSite) {
        if (job.pairId) {
          const nextPairs = freshSite.folderPairs.map((p) =>
            p.id === job.pairId ? { ...p, lastSyncedAt: job.completedAt } : p,
          );
          this.configStore.patchSite(site.id, { lastSyncedAt: job.completedAt, folderPairs: nextPairs });
        } else {
          this.configStore.patchSite(site.id, { lastSyncedAt: job.completedAt });
        }
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (job.attempts < 2) {
        job.status = 'queued';
        job.error = msg;
      } else {
        job.status = 'failed';
        job.error = msg;
        this.auditLog.record('error', 'transfer', `Failed ${job.direction} ${job.relativePath}: ${msg}`, job.siteId);
      }
    } finally {
      this.activeCount--;
      this.emitUpdate();
      const remaining = this.jobs.some(
        (j) => j.siteId === affectedSiteId && (j.status === 'queued' || j.status === 'running'),
      );
      if (!remaining) {
        this.onBatchComplete?.(affectedSiteId);
      }
      this.pump();
    }
  }
}
