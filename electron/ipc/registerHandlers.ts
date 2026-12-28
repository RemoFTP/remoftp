import fs from 'node:fs';
import path from 'node:path';
import { BrowserWindow, dialog, ipcMain, shell } from 'electron';
import type { AuditLog } from '../security/auditLog';
import type { LockManager } from '../security/lockManager';
import type { TrustStore } from '../security/trustStore';
import {
  containsControlChars,
  isDangerousExecutable,
  joinRemotePath,
  resolveContainedRealPath,
  sanitizeRemotePath,
  toRelativePosix,
  validateChmod,
  validateCommitSha,
  validateConflictPolicy,
  validateId,
  validateQueueItem,
  validateSiteInput,
  validateSyncMode,
} from '../security/validator';
import type { SecretVault } from '../security/vault';
import type { ConfigStore } from '../services/configStore';
import { buildTextDiff } from '../services/diffService';
import { loadFileZillaCandidates } from '../services/filezillaImport';
import { getGitHeadFileContent } from '../services/gitService';
import { IgnoreMatcher, isSensitivePath } from '../services/ignoreMatcher';
import type { LiveEditService } from '../services/liveEditService';
import type { PoolManager } from '../services/poolManager';
import type { SnapshotService } from '../services/snapshotService';
import { buildSyncPlan, runPairsScan } from '../services/syncEngine';
import type { TransferQueue } from '../services/transferQueue';
import type { WatcherService } from '../services/watcherService';
import type {
  AppPreferences,
  LocalEntry,
  SecurityStatus,
  SiteConfig,
  SiteInput,
  SyncPlanRequest,
  SyncScanResult,
} from '../types';

export interface HandlerDeps {
  getWindow: () => BrowserWindow | null;
  configStore: ConfigStore;
  vault: SecretVault;
  trustStore: TrustStore;
  auditLog: AuditLog;
  lockManager: LockManager;
  pool: PoolManager;
  queue: TransferQueue;
  watcher: WatcherService;
  snapshots: SnapshotService;
  liveEdit: LiveEditService;
  resolveTrustPrompt: (requestId: string, accepted: boolean) => void;
  updateTrayMenu: () => void;
}

function decorateSite(site: SiteConfig, vault: SecretVault): SiteConfig {
  return {
    ...site,
    hasPassword: vault.hasSecret(`site:${site.id}:password`),
    hasPassphrase: vault.hasSecret(`site:${site.id}:passphrase`),
  };
}

export function registerIpcHandlers(deps: HandlerDeps): void {
  const {
    getWindow,
    configStore,
    vault,
    trustStore,
    auditLog,
    lockManager,
    pool,
    queue,
    watcher,
    snapshots,
    liveEdit,
    resolveTrustPrompt,
    updateTrayMenu,
  } = deps;

  const scanTokens = new Map<string, symbol>();
  const invalidateScan = (id: string) => {
    scanTokens.delete(id);
    lastScans.delete(id);
  };
  const lastScans = new Map<string, SyncScanResult>();

  const requireUnlocked = () => {
    if (lockManager.isLocked()) {
      throw new Error('Application is locked. Unlock with your master passphrase first.');
    }
  };

  // --- Window controls ---
  ipcMain.handle('window:minimize', () => getWindow()?.minimize());
  ipcMain.handle('window:maximize', () => {
    const win = getWindow();
    if (!win) return false;
    if (win.isMaximized()) win.unmaximize();
    else win.maximize();
    return win.isMaximized();
  });
  ipcMain.handle('window:close', () => {
    const win = getWindow();
    if (!win) return;
    if (configStore.getPreferences().minimizeToTray) win.hide();
    else win.close();
  });
  ipcMain.handle('window:isMaximized', () => getWindow()?.isMaximized() ?? false);

  // --- Preferences ---
  ipcMain.handle('prefs:get', () => configStore.getPreferences());
  ipcMain.handle('prefs:update', (_e, rawPatch: unknown) => {
    requireUnlocked();
    if (!rawPatch || typeof rawPatch !== 'object') throw new Error('Invalid preferences payload');
    const patch = rawPatch as Partial<AppPreferences>;
    const allowed: Partial<AppPreferences> = {};
    if (patch.language === 'en' || patch.language === 'fa') allowed.language = patch.language;
    if (patch.theme === 'dark' || patch.theme === 'light') allowed.theme = patch.theme;
    if (typeof patch.autoLockMinutes === 'number' && Number.isFinite(patch.autoLockMinutes)) {
      allowed.autoLockMinutes = Math.max(0, Math.min(240, Math.round(patch.autoLockMinutes)));
    }
    if (typeof patch.maxConcurrentTransfers === 'number' && Number.isFinite(patch.maxConcurrentTransfers)) {
      allowed.maxConcurrentTransfers = Math.max(1, Math.min(8, Math.round(patch.maxConcurrentTransfers)));
    }
    if (typeof patch.editorCommand === 'string' && !containsControlChars(patch.editorCommand)) {
      allowed.editorCommand = patch.editorCommand.trim().slice(0, 64) === 'code' ? 'code' : 'system';
    }
    if (typeof patch.minimizeToTray === 'boolean') allowed.minimizeToTray = patch.minimizeToTray;
    if (typeof patch.notifyOnChanges === 'boolean') allowed.notifyOnChanges = patch.notifyOnChanges;
    if (typeof patch.showConsoleByDefault === 'boolean') allowed.showConsoleByDefault = patch.showConsoleByDefault;
    if (typeof patch.protectSensitiveByDefault === 'boolean') allowed.protectSensitiveByDefault = patch.protectSensitiveByDefault;
    if (typeof patch.backupBeforeOverwrite === 'boolean') allowed.backupBeforeOverwrite = patch.backupBeforeOverwrite;
    if (typeof patch.speedLimitKBps === 'number' && Number.isFinite(patch.speedLimitKBps)) {
      allowed.speedLimitKBps = Math.max(0, Math.round(patch.speedLimitKBps));
    }
    const allowedPolicies = new Set(['newer', 'older', 'size-diff', 'overwrite', 'skip', 'rename', 'ask']);
    if (patch.defaultConflictPolicy && allowedPolicies.has(patch.defaultConflictPolicy)) {
      allowed.defaultConflictPolicy = patch.defaultConflictPolicy;
    }
    const updated = configStore.updatePreferences(allowed);
    updateTrayMenu();
    return updated;
  });

  // --- Dialogs ---
  ipcMain.handle('dialog:pickFolder', async () => {
    requireUnlocked();
    const win = getWindow();
    const res = await dialog.showOpenDialog(win ?? undefined!, { properties: ['openDirectory'] });
    return res.canceled ? null : res.filePaths[0] ?? null;
  });
  ipcMain.handle('dialog:pickKeyFile', async () => {
    requireUnlocked();
    const win = getWindow();
    const res = await dialog.showOpenDialog(win ?? undefined!, {
      properties: ['openFile'],
      filters: [{ name: 'SSH Keys', extensions: ['pem', 'key', 'ppk', 'id_rsa', 'id_ed25519', '*'] }],
    });
    return res.canceled ? null : res.filePaths[0] ?? null;
  });
  ipcMain.handle('dialog:pickFileZillaXml', async () => {
    requireUnlocked();
    const win = getWindow();
    const res = await dialog.showOpenDialog(win ?? undefined!, {
      properties: ['openFile'],
      filters: [{ name: 'FileZilla XML', extensions: ['xml'] }],
    });
    return res.canceled ? null : res.filePaths[0] ?? null;
  });

  // --- Sites CRUD ---
  ipcMain.handle('sites:list', () => {
    requireUnlocked();
    return configStore.listSites().map((s) => decorateSite(s, vault));
  });

  ipcMain.handle('sites:save', async (_e, raw: SiteInput) => {
    requireUnlocked();
    const validated = validateSiteInput(raw);
    if (validated.id) {
      const existing = configStore.getSite(validated.id);
      if (existing && (existing.host !== validated.host || existing.username !== validated.username ||
          existing.port !== validated.port || existing.protocol !== validated.protocol)) {
        if (!validated.password) validated.clearPassword = true;
        if (!validated.passphrase) validated.clearPassphrase = true;
      }
      if (liveEdit.list().some(session => session.siteId === validated.id)) throw new Error('Stop live edits before editing this host.');
      if (queue.hasPending(validated.id)) throw new Error('Finish transfers before editing this host.');
      await pool.disconnect(validated.id);
      invalidateScan(validated.id);
    }
    const saved = configStore.upsertSite(validated);

    if (validated.clearPassword) {
      vault.deleteSecret(`site:${saved.id}:password`);
    } else if (validated.password && validated.password.length > 0) {
      vault.setSecret(`site:${saved.id}:password`, validated.password);
    }

    if (validated.clearPassphrase) {
      vault.deleteSecret(`site:${saved.id}:passphrase`);
    } else if (validated.passphrase && validated.passphrase.length > 0) {
      vault.setSecret(`site:${saved.id}:passphrase`, validated.passphrase);
    }

    watcher.watchSite(saved);
    auditLog.record('info', 'site', `Saved host profile: ${saved.name}`, saved.id);
    return decorateSite(saved, vault);
  });

  ipcMain.handle('sites:savePairs', (_e, siteId: string, rawPairs: unknown) => {
    requireUnlocked();
    const safeId = validateId(siteId);
    const site = configStore.getSite(safeId);
    if (!site) throw new Error('Site not found');
    if (!Array.isArray(rawPairs) || rawPairs.length > 50) throw new Error('Choose up to 50 folder pairs.');
    const validated = validateSiteInput({
      ...site,
      folderPairs: Array.isArray(rawPairs) ? rawPairs : [],
    });
    if (new Set(validated.folderPairs.map(p => p.id)).size !== rawPairs.length) throw new Error('Invalid or duplicate folder pair.');
    if (queue.hasPending(safeId)) throw new Error('Finish transfers before editing folders.');
    invalidateScan(safeId);
    const updated = configStore.patchSite(safeId, { folderPairs: validated.folderPairs });
    if (updated) {
      watcher.watchSite(updated);
      auditLog.record('info', 'pairs', `Updated ${updated.folderPairs.length} folder pair(s) for ${updated.name}`, safeId);
      return decorateSite(updated, vault);
    }
    throw new Error('Failed to update folder pairs');
  });

  ipcMain.handle('sites:delete', async (_e, id: string) => {
    requireUnlocked();
    const safeId = validateId(id);
    if (queue.hasPending(safeId) || liveEdit.list().some(session => session.siteId === safeId)) {
      throw new Error('Finish transfers and live edits before deleting the host.');
    }
    await pool.disconnect(safeId);
    watcher.unwatchSite(safeId);
    vault.deleteByPrefix(`site:${safeId}:`);
    snapshots.deleteSiteSnapshots(safeId);
    invalidateScan(safeId);
    const ok = configStore.deleteSite(safeId);
    if (ok) auditLog.record('warn', 'site', `Deleted host profile (${safeId})`, safeId);
    return ok;
  });

  // --- Connections ---
  ipcMain.handle('conn:statuses', () => {
    requireUnlocked();
    return pool.listStatuses();
  });
  ipcMain.handle('conn:connect', async (_e, siteId: string) => {
    requireUnlocked();
    return pool.connect(validateId(siteId));
  });
  ipcMain.handle('conn:disconnect', async (_e, siteId: string) => {
    await pool.disconnect(validateId(siteId));
    return true;
  });
  ipcMain.handle('conn:test', async (_e, raw: SiteInput) => {
    requireUnlocked();
    const validated = validateSiteInput(raw);
    const tempSite: SiteConfig = {
      ...validated,
      id: validated.id ?? 'temp_test',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    return pool.testConnection(tempSite, {
      password: validated.password,
      passphrase: validated.passphrase,
    });
  });

  // --- Local Explorer ---
  ipcMain.handle('local:list', (_e, siteId: string, relDir = '') => {
    requireUnlocked();
    const site = configStore.getSite(validateId(siteId));
    if (!site || !site.localRoot) return [];
    const safeRel = toRelativePosix(relDir);
    const absDir = resolveContainedRealPath(site.localRoot, safeRel);
    if (!fs.existsSync(absDir)) return [];

    const matcher = IgnoreMatcher.fromLocalRoot(site.localRoot, {
      respectGitignore: site.respectGitignore,
      customIgnores: site.customIgnores,
      protectSensitive: site.protectSensitive,
    });

    const dirents = fs.readdirSync(absDir, { withFileTypes: true });
    const entries: LocalEntry[] = [];
    for (const d of dirents) {
      if (d.name === '.' || d.name === '..' || d.isSymbolicLink()) continue;
      const full = path.join(absDir, d.name);
      const rel = path.relative(site.localRoot, full).replace(/\\/g, '/');
      try {
        const stat = fs.lstatSync(full);
        if (stat.isSymbolicLink()) continue;
        entries.push({
          name: d.name,
          path: full,
          relativePath: rel,
          type: stat.isDirectory() ? 'dir' : 'file',
          size: stat.isDirectory() ? 0 : stat.size,
          modifiedAt: stat.mtimeMs,
          ignored: matcher.isIgnored(rel),
          sensitive: matcher.isSensitive(rel),
        });
      } catch {
        // skip unreadable
      }
    }
    return entries.sort((a, b) => {
      if (a.type === 'dir' && b.type !== 'dir') return -1;
      if (a.type !== 'dir' && b.type === 'dir') return 1;
      return a.name.localeCompare(b.name);
    });
  });

  ipcMain.handle('local:openInExplorer', async (_e, siteId: string, relPath = '') => {
    requireUnlocked();
    const site = configStore.getSite(validateId(siteId));
    if (!site || !site.localRoot) return false;
    const target = resolveContainedRealPath(site.localRoot, toRelativePosix(relPath));
    if (!fs.existsSync(target)) return false;
    const stat = fs.lstatSync(target);
    if (stat.isSymbolicLink()) throw new Error('Refusing to open symbolic link target');
    if (stat.isFile()) {
      shell.showItemInFolder(target);
    } else if (stat.isDirectory()) {
      await shell.openPath(target);
    }
    return true;
  });

  ipcMain.handle('local:mkdir', (_e, siteId: string, relDir: string) => {
    requireUnlocked();
    const site = configStore.getSite(validateId(siteId));
    if (!site) throw new Error('Site not found');
    const target = resolveContainedRealPath(site.localRoot, toRelativePosix(relDir));
    fs.mkdirSync(target, { recursive: true });
    return true;
  });

  ipcMain.handle('local:delete', (_e, siteId: string, relPath: string) => {
    requireUnlocked();
    const site = configStore.getSite(validateId(siteId));
    if (!site) throw new Error('Site not found');
    const safeRel = toRelativePosix(relPath);
    if (!safeRel) throw new Error('Refusing to delete project root directory');
    const target = resolveContainedRealPath(site.localRoot, safeRel);
    if (fs.existsSync(target) && fs.lstatSync(target).isSymbolicLink()) {
      fs.unlinkSync(target);
    } else {
      fs.rmSync(target, { recursive: true, force: true });
    }
    return true;
  });

  // --- Remote Explorer ---
  ipcMain.handle('remote:list', async (_e, siteId: string, remotePath?: string) => {
    requireUnlocked();
    const safeId = validateId(siteId);
    const site = configStore.getSite(safeId);
    if (!site) throw new Error('Site not found');
    await pool.connect(safeId);
    return pool.runWithClient(safeId, (client) => client.list(sanitizeRemotePath(remotePath ?? site.remoteRoot)));
  });

  ipcMain.handle('remote:mkdir', async (_e, siteId: string, remotePath: string) => {
    requireUnlocked();
    const safeId = validateId(siteId);
    await pool.connect(safeId);
    await pool.runWithClient(safeId, (client) => client.ensureDir(sanitizeRemotePath(remotePath)));
    return true;
  });

  ipcMain.handle('remote:delete', async (_e, siteId: string, remotePath: string, isDir: boolean) => {
    requireUnlocked();
    const safeId = validateId(siteId);
    const safePath = sanitizeRemotePath(remotePath);
    if (safePath === '/') throw new Error('Refusing to delete root directory');
    await pool.connect(safeId);
    await pool.runWithClient(safeId, (client) => (isDir ? client.deleteDir(safePath) : client.deleteFile(safePath)));
    auditLog.record('warn', 'remote-delete', `Deleted ${safePath}`, safeId);
    return true;
  });

  ipcMain.handle('remote:rename', async (_e, siteId: string, fromPath: string, toPath: string) => {
    requireUnlocked();
    const safeId = validateId(siteId);
    await pool.connect(safeId);
    await pool.runWithClient(safeId, (client) =>
      client.rename(sanitizeRemotePath(fromPath), sanitizeRemotePath(toPath)),
    );
    return true;
  });

  ipcMain.handle('remote:chmod', async (_e, siteId: string, remotePath: string, octal: string) => {
    requireUnlocked();
    const safeId = validateId(siteId);
    const mode = validateChmod(octal);
    const safePath = sanitizeRemotePath(remotePath);
    await pool.connect(safeId);
    await pool.runWithClient(safeId, (client) => client.chmod(safePath, mode));
    auditLog.record('info', 'chmod', `Changed permissions of ${safePath} to ${mode}`, safeId);
    return true;
  });

  // --- Sync & Git Engine (Strictly scoped to user-selected Folder Pairs!) ---
  ipcMain.handle('sync:scan', async (_e, siteId: string, connectIfNeeded = false, pairIds?: string[]) => {
    requireUnlocked();
    const safeId = validateId(siteId);
    const site = configStore.getSite(safeId);
    if (!site) throw new Error('Site not found');

    const token = Symbol();
    scanTokens.set(safeId, token);
    lastScans.delete(safeId);
    let remoteConnected = false;
    let remoteError: string | undefined;

    if (connectIfNeeded && site.folderPairs.length > 0) {
      try {
        await pool.connect(safeId);
      } catch (err) {
        remoteError = err instanceof Error ? err.message : String(err);
      }
    }

    const client = pool.getConnectedClient(safeId);
    remoteConnected = Boolean(client);

    const result = await runPairsScan({
      site,
      pairIds: Array.isArray(pairIds) ? pairIds.map(validateId) : undefined,
      remoteConnected,
      remoteError,
      baseline: configStore.getSyncState(safeId),
      listRemoteRecursive: async (remoteDir: string) => {
        return pool.runWithClient(safeId, (c) => c.listRecursive(sanitizeRemotePath(remoteDir), 8));
      },
    });
    if (scanTokens.get(safeId) !== token) throw new Error('Scan superseded');
    lastScans.set(safeId, result);
    return result;
  });

  ipcMain.handle('sync:plan', (_e, req: SyncPlanRequest) => {
    requireUnlocked();
    if (!req || typeof req !== 'object') throw new Error('Invalid sync request');
    const scan = lastScans.get(validateId(req.siteId));
    if (!scan) throw new Error('Run a scan first before planning sync');
    if (req.scannedAt && scan.scannedAt !== req.scannedAt) throw new Error('Scan changed. Review again.');
    const mode = validateSyncMode(req.mode);
    const policy = validateConflictPolicy(req.policy);
    return buildSyncPlan(scan, mode, policy, {
      pairIds: Array.isArray(req.pairIds) ? req.pairIds.map(validateId) : undefined,
      selectedPaths: Array.isArray(req.selectedPaths) ? req.selectedPaths.filter((x) => typeof x === 'string') : undefined,
      dryRun: req.dryRun,
      includeSensitive: Boolean(req.includeSensitive),
    });
  });

  ipcMain.handle('sync:execute', async (_e, req: SyncPlanRequest) => {
    requireUnlocked();
    if (!req || typeof req !== 'object') throw new Error('Invalid sync request');
    const safeId = validateId(req.siteId);
    const site = configStore.getSite(safeId);
    if (!site) throw new Error('Site not found');
    const scan = lastScans.get(safeId);
    if (!scan) throw new Error('Run a scan first');
    if (req.scannedAt && scan.scannedAt !== req.scannedAt) throw new Error('Scan changed. Review again.');
    const mode = validateSyncMode(req.mode);
    const policy = validateConflictPolicy(req.policy);
    if (req.dryRun || !scan.remoteConnected || !pool.getConnectedClient(safeId)) {
      throw new Error('Connect and scan the host before transferring.');
    }
    const plan = buildSyncPlan(scan, mode, policy, {
      pairIds: Array.isArray(req.pairIds) ? req.pairIds.map(validateId) : undefined,
      selectedPaths: Array.isArray(req.selectedPaths) ? req.selectedPaths.filter((x) => typeof x === 'string') : undefined,
      dryRun: false,
      includeSensitive: Boolean(req.includeSensitive),
    });

    if (plan.stats.deletes && (!req.confirmDeletes || !req.scannedAt)) {
      throw new Error('Review and confirm deletions first.');
    }
    if (site.environment === 'prod' && !req.confirmProd && (plan.stats.deletes > 0 || plan.stats.uploads > 0 || plan.stats.renames > 0)) {
      throw new Error('Production sync requires explicit confirmation.');
    }

    const jobsToEnqueue = plan.items
      .filter((i) => i.action === 'upload' || i.action === 'download' || i.action === 'delete-remote' || i.action === 'rename-upload')
      .map((i) => ({
        siteId: safeId,
        pairId: i.pairId,
        pairLabel: i.pairLabel,
        direction:
          i.action === 'rename-upload'
            ? ('upload' as const)
            : (i.action as 'upload' | 'download' | 'delete-remote'),
        relativePath: i.relativePath,
        targetRelativePath: i.action === 'rename-upload' ? i.targetName : undefined,
        totalBytes: i.action === 'download' ? i.remoteSize : i.localSize,
        expected: {
          localMtime: i.localMtime,
          localSize: i.localSize,
          remoteMtime: i.remoteMtime ? i.remoteMtime + scan.clockOffsetSeconds * 1000 : 0,
          remoteSize: i.remoteSize,
        },
      }));

    const head = scan.git.headCommit;
    const completeCommit = req.updateDeployedCommit && mode === 'committed' && head &&
      !req.selectedPaths && !req.pairIds && site.folderPairs.length === 1 &&
      plan.stats.uploads === scan.git.committedUnsynced.length && !scan.git.deleted.length &&
      plan.items.every(item => item.action === 'upload');
    const queued = queue.enqueue(jobsToEnqueue, completeCommit ? () => {
      if (configStore.getSite(safeId)?.lastDeployedCommit !== site.lastDeployedCommit) return;
      configStore.patchSite(safeId, { lastDeployedCommit: head });
      auditLog.record('info', 'git-deploy', 'Marked deployed commit ' + head.slice(0, 7), safeId);
    } : undefined);
    if (queued.length) invalidateScan(safeId);

    return { plan, queuedCount: queued.length };
  });

  ipcMain.handle('sync:markDeployed', (_e, siteId: string, commitSha: string) => {
    requireUnlocked();
    const safeId = validateId(siteId);
    const safeSha = validateCommitSha(commitSha);
    const updated = configStore.patchSite(safeId, { lastDeployedCommit: safeSha });
    auditLog.record('info', 'git-deploy', `Set baseline deployed commit to ${safeSha.slice(0, 7)}`, safeId);
    return updated ? decorateSite(updated, vault) : null;
  });

  // --- Diff ---
  ipcMain.handle(
    'diff:compare',
    async (_e, siteId: string, relativePath: string, compareWith: 'remote' | 'git' = 'remote', pairId?: string) => {
      requireUnlocked();
      const safeId = validateId(siteId);
      const site = configStore.getSite(safeId);
      if (!site) throw new Error('Site not found');
      const pair = pairId ? site.folderPairs.find((p) => p.id === validateId(pairId)) : undefined;
      const baseLocal = pair ? pair.localPath : site.localRoot;
      const baseRemote = pair ? pair.remotePath : site.remoteRoot;
      const safeRel = toRelativePosix(relativePath);
      const localPath = resolveContainedRealPath(baseLocal, safeRel);
      let localBuf: Buffer | null = null;
      if (fs.existsSync(localPath)) {
        const st = fs.lstatSync(localPath);
        if (!st.isSymbolicLink() && st.isFile()) {
          if (st.size > 2 * 1024 * 1024) {
            return {
              relativePath: safeRel,
              leftLabel: compareWith === 'git' ? 'Git HEAD' : 'Remote Host',
              rightLabel: 'Local Computer',
              isBinary: false,
              tooLarge: true,
              lines: [],
              stats: { added: 0, removed: 0 },
            };
          }
          localBuf = fs.readFileSync(localPath);
        }
      }

      if (compareWith === 'git') {
        const headText = await getGitHeadFileContent(baseLocal, safeRel);
        const headBuf = headText !== null ? Buffer.from(headText, 'utf8') : null;
        return buildTextDiff(safeRel, 'Git HEAD', 'Local Working Copy', headBuf, localBuf);
      }

      await pool.connect(safeId);
      let remoteBuf: Buffer | null = null;
      try {
        remoteBuf = await pool.runWithClient(safeId, (c) => c.readBuffer(joinRemotePath(baseRemote, safeRel)));
      } catch {
        remoteBuf = null;
      }
      return buildTextDiff(safeRel, 'Remote Host', 'Local Computer', remoteBuf, localBuf);
    },
  );

  // --- Transfer Queue ---
  ipcMain.handle('queue:get', () => {
    requireUnlocked();
    return queue.getSnapshot();
  });
  ipcMain.handle('queue:enqueue', (_e, rawItems: unknown, confirmProd = false) => {
    requireUnlocked();
    if (!Array.isArray(rawItems) || rawItems.length > 5000) {
      throw new Error('Invalid transfer batch');
    }
    const validated = rawItems.map(validateQueueItem);
    for (const item of validated) {
      if (item.direction !== 'upload') continue;
      const site = configStore.getSite(item.siteId);
      if (site?.environment === 'prod' && confirmProd !== true) throw new Error('Confirm production upload first.');
      if (site?.protectSensitive && isSensitivePath(item.relativePath)) {
        throw new Error('Protected file. Review in Sync & Git.');
      }
    }
    return queue.enqueue(validated);
  });
  ipcMain.handle('queue:pause', () => { requireUnlocked(); queue.pauseAll(); return true; });
  ipcMain.handle('queue:resume', () => { requireUnlocked(); queue.resumeAll(); return true; });
  ipcMain.handle('queue:cancel', (_e, jobId: string) => { requireUnlocked(); queue.cancelJob(validateId(jobId)); return true; });
  ipcMain.handle('queue:retry', () => { requireUnlocked(); queue.retryFailed(); return true; });
  ipcMain.handle('queue:clear', () => { requireUnlocked(); queue.clearCompleted(); return true; });

  // --- Live Edit ---
  ipcMain.handle('liveEdit:list', () => {
    requireUnlocked();
    return liveEdit.list();
  });
  ipcMain.handle('liveEdit:open', (_e, siteId: string, relativePath: string, pairId?: string) => {
    requireUnlocked();
    const safeRel = toRelativePosix(relativePath);
    if (isDangerousExecutable(safeRel)) {
      throw new Error('Refusing to auto-open executable or script file for security reasons.');
    }
    return liveEdit.open(validateId(siteId), safeRel, pairId ? validateId(pairId) : undefined);
  });
  ipcMain.handle('liveEdit:close', (_e, id: string) => {
    requireUnlocked();
    liveEdit.close(validateId(id));
    return true;
  });

  // --- Snapshots / Undo Rollback ---
  ipcMain.handle('snapshots:list', (_e, siteId?: string) => {
    requireUnlocked();
    return snapshots.list(siteId ? validateId(siteId) : undefined);
  });
  ipcMain.handle('snapshots:restore', async (_e, snapshotId: string) => {
    requireUnlocked();
    const rec = snapshots.get(validateId(snapshotId));
    if (!rec) throw new Error('Snapshot not found');
    const site = configStore.getSite(rec.siteId);
    if (!site) throw new Error('Site not found');
    const data = snapshots.readBackup(rec.id);
    if (!data) throw new Error('Snapshot backup file missing');
    const targetRemote = rec.remotePath
      ? sanitizeRemotePath(rec.remotePath)
      : joinRemotePath(
          (rec.pairId ? site.folderPairs.find((p) => p.id === rec.pairId)?.remotePath : undefined) ?? site.remoteRoot,
          rec.relativePath,
        );
    await pool.connect(site.id);
    await pool.runWithClient(site.id, (client) => client.writeBuffer(targetRemote, data));
    auditLog.record('info', 'rollback', `Restored ${targetRemote} from snapshot ${rec.id}`, site.id);
    return true;
  });

  // --- FileZilla Import ---
  ipcMain.handle('import:filezillaScan', (_e, customPath?: string) => {
    requireUnlocked();
    if (customPath !== undefined && (typeof customPath !== 'string' || containsControlChars(customPath) || customPath.length > 512)) {
      throw new Error('Invalid XML file path');
    }
    const parsed = loadFileZillaCandidates(customPath);
    return parsed.map(({ plainPassword: _p, ...pub }) => pub);
  });
  ipcMain.handle('import:filezillaCommit', (_e, selectedHosts: string[], customPath?: string) => {
    requireUnlocked();
    if (!Array.isArray(selectedHosts)) throw new Error('Invalid selection list');
    if (customPath !== undefined && (typeof customPath !== 'string' || containsControlChars(customPath) || customPath.length > 512)) {
      throw new Error('Invalid XML file path');
    }
    const parsed = loadFileZillaCandidates(customPath);
    const allowSet = new Set(selectedHosts);
    const imported: SiteConfig[] = [];
    for (const item of parsed) {
      const key = `${item.name}|${item.host}|${item.port}`;
      if (!allowSet.has(key)) continue;
      const saved = configStore.upsertSite({
        name: item.name,
        group: item.group,
        protocol: item.protocol,
        host: item.host,
        port: item.port,
        username: item.username,
        authMethod: 'password',
        localRoot: item.localRoot,
        remoteRoot: item.remoteRoot || '/',
        folderPairs: [],
        environment: 'dev',
        defaultConflictPolicy: 'newer',
        autoWatch: false,
        respectGitignore: true,
        customIgnores: [],
        protectSensitive: true,
        passiveMode: true,
        strictTls: true,
        clockOffsetSeconds: 0,
        autoDetectClockOffset: true,
        maxConnections: 3,
        encoding: 'utf8',
        backupBeforeOverwrite: true,
      });
      if (item.plainPassword) {
        vault.setSecret(`site:${saved.id}:password`, item.plainPassword);
      }
      imported.push(decorateSite(saved, vault));
    }
    if (imported.length > 0) {
      auditLog.record('security', 'import', `Imported ${imported.length} sites from FileZilla into DPAPI encrypted vault`);
    }
    return imported;
  });

  // --- Console Logs ---
  ipcMain.handle('console:list', (_e, siteId?: string) => {
    requireUnlocked();
    return pool.getConsoleLogs(siteId ? validateId(siteId) : undefined);
  });

  // --- Security Center ---
  ipcMain.handle('security:status', (): SecurityStatus => ({
    vaultAvailable: vault.isAvailable(),
    vaultBackend: vault.getBackendName(),
    masterLockEnabled: lockManager.isEnabled(),
    isLocked: lockManager.isLocked(),
    trustedCount: trustStore.list().length,
    storedSecretsCount: vault.count(),
    sandboxEnabled: true,
    contextIsolation: true,
    cspActive: true,
    telemetryEnabled: false,
  }));
  ipcMain.handle('security:trustList', () => {
    requireUnlocked();
    return trustStore.list();
  });
  ipcMain.handle('security:trustRevoke', (_e, key: string) => {
    requireUnlocked();
    const ok = trustStore.revoke(String(key));
    if (ok) auditLog.record('security', 'trust', `Revoked pinned certificate/host key: ${key}`);
    return ok;
  });
  ipcMain.handle('security:trustRespond', (_e, requestId: string, accepted: boolean) => {
    if (typeof requestId !== 'string' || requestId.length > 80) return false;
    resolveTrustPrompt(requestId, Boolean(accepted));
    return true;
  });
  ipcMain.handle('security:auditList', () => {
    requireUnlocked();
    return auditLog.list(200);
  });
  ipcMain.handle('security:auditExport', async () => {
    requireUnlocked();
    const win = getWindow();
    const res = await dialog.showSaveDialog(win ?? undefined!, {
      defaultPath: `remoftp-audit-${new Date().toISOString().slice(0, 10)}.json`,
      filters: [{ name: 'JSON', extensions: ['json'] }],
    });
    if (res.canceled || !res.filePath) return false;
    fs.writeFileSync(res.filePath, auditLog.exportRedactedJson(), { encoding: 'utf8', mode: 0o600 });
    auditLog.record('security', 'audit', 'Exported redacted security audit log');
    return true;
  });
  ipcMain.handle('security:auditClear', () => {
    requireUnlocked();
    auditLog.clear();
    return true;
  });
  ipcMain.handle('security:lockSet', (_e, passphrase: string) => {
    requireUnlocked();
    lockManager.setPassphrase(String(passphrase));
    auditLog.record('security', 'lock', 'Enabled Master Passphrase Lock');
    return true;
  });
  ipcMain.handle('security:lockDisable', (_e, currentPassphrase: string) => {
    requireUnlocked();
    const ok = lockManager.disable(String(currentPassphrase));
    if (ok) auditLog.record('security', 'lock', 'Disabled Master Passphrase Lock');
    return ok;
  });
  ipcMain.handle('security:lockNow', () => {
    lockManager.lock();
    return true;
  });
  ipcMain.handle('security:unlock', (_e, passphrase: string) => lockManager.unlock(String(passphrase)));
}
