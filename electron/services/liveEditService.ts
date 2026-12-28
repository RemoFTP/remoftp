import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import chokidar, { type FSWatcher } from 'chokidar';
import { shell } from 'electron';
import { isDangerousExecutable, joinRemotePath } from '../security/validator';
import type { LiveEditSession } from '../types';
import type { ConfigStore } from './configStore';
import type { PoolManager } from './poolManager';

interface InternalSession extends LiveEditSession {
  watcher: FSWatcher;
  remotePath: string;
  uploading: boolean;
  pendingUpload: boolean;
}

export class LiveEditService {
  private readonly sessions = new Map<string, InternalSession>();
  private readonly tempRoot = path.join(os.tmpdir(), 'remoftp-live-edit');
  private onUpdate?: (sessions: LiveEditSession[]) => void;

  constructor(
    private readonly configStore: ConfigStore,
    private readonly pool: PoolManager,
  ) {}

  setListener(cb: (sessions: LiveEditSession[]) => void): void {
    this.onUpdate = cb;
  }

  cleanupTempRoot(): void {
    try {
      if (fs.existsSync(this.tempRoot)) {
        fs.rmSync(this.tempRoot, { recursive: true, force: true });
      }
    } catch {
      // Best-effort cleanup
    }
  }

  list(): LiveEditSession[] {
    return Array.from(this.sessions.values()).map(
      ({ watcher: _w, remotePath: _r, uploading: _u, pendingUpload: _p, ...rest }) => rest,
    );
  }

  private emit(): void {
    this.onUpdate?.(this.list());
  }

  async open(siteId: string, relativePath: string, pairId?: string): Promise<LiveEditSession> {
    const site = this.configStore.getSite(siteId);
    if (!site) throw new Error('Site not found');

    const safeName = path.basename(relativePath).replace(/[^a-zA-Z0-9._-]/g, '_') || 'file.txt';
    if (isDangerousExecutable(safeName)) {
      throw new Error('Refusing to auto-open executable or script file for security reasons.');
    }

    const pair = pairId ? site.folderPairs.find((p) => p.id === pairId) : undefined;
    const baseRemote = pair ? pair.remotePath : site.remoteRoot;
    const remotePath = joinRemotePath(baseRemote, relativePath);

    await this.pool.connect(siteId);

    const id = `edit_${crypto.randomBytes(16).toString('hex')}`;
    const dir = path.join(this.tempRoot, id);
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    const tempPath = path.join(dir, safeName);

    await this.pool.runWithClient(siteId, (client) => client.downloadFile(remotePath, tempPath));

    // Launch configured editor safely without shell interpolation
    const editorCmd = (this.configStore.getPreferences().editorCommand || 'code').trim();
    if (editorCmd === 'code') {
      const child = spawn('code', [tempPath], {
        detached: true,
        stdio: 'ignore',
        shell: false,
        windowsHide: true,
      });
      child.on('error', () => {
        void shell.openPath(tempPath);
      });
      child.unref();
    } else {
      await shell.openPath(tempPath);
    }

    const watcher = chokidar.watch(tempPath, {
      awaitWriteFinish: { stabilityThreshold: 250, pollInterval: 100 },
    });

    const session: InternalSession = {
      id,
      siteId,
      relativePath,
      tempPath,
      remotePath,
      watcher,
      status: 'watching',
      uploading: false,
      pendingUpload: false,
    };

    const runUpload = async () => {
      if (session.uploading) {
        session.pendingUpload = true;
        return;
      }
      session.uploading = true;
      session.pendingUpload = false;
      session.status = 'uploading';
      this.emit();
      try {
        await this.pool.connect(siteId);
        await this.pool.runWithClient(siteId, (c) => c.uploadFile(tempPath, remotePath));
        session.status = 'watching';
        session.lastUploadedAt = new Date().toISOString();
        session.error = undefined;
      } catch (err) {
        session.status = 'error';
        session.error = err instanceof Error ? err.message : String(err);
      } finally {
        session.uploading = false;
        this.emit();
        if (session.pendingUpload && this.sessions.has(id)) {
          void runUpload();
        }
      }
    };

    watcher.on('change', () => {
      void runUpload();
    });

    this.sessions.set(id, session);
    this.emit();
    return this.list().find((s) => s.id === id)!;
  }

  close(id: string): void {
    const s = this.sessions.get(id);
    if (!s) return;
    void s.watcher.close();
    try {
      fs.rmSync(path.dirname(s.tempPath), { recursive: true, force: true });
    } catch {
      // ignore
    }
    this.sessions.delete(id);
    this.emit();
  }

  closeAll(): void {
    for (const id of Array.from(this.sessions.keys())) {
      this.close(id);
    }
    this.cleanupTempRoot();
  }
}
