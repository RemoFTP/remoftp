import fs from 'node:fs';
import path from 'node:path';
import { BrowserWindow, dialog, ipcMain, shell } from 'electron';
import type { AuditLog } from '../security/auditLog';
import type { LockManager } from '../security/lockManager';
import type { TrustStore } from '../security/trustStore';
import {
  joinRemotePath,
  resolveSafeLocalPath,
  sanitizeRemotePath,
  toRelativePosix,
  validateChmod,
  validateId,
  validateSiteInput,
} from '../security/validator';
import type { SecretVault } from '../security/vault';
import type { ConfigStore } from '../services/configStore';
import { buildTextDiff } from '../services/diffService';
import { loadFileZillaCandidates } from '../services/filezillaImport';
import { getGitHeadFileContent } from '../services/gitService';
import { IgnoreMatcher } from '../services/ignoreMatcher';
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
  ipcMain.handle('prefs:update', (_e, patch: Partial<AppPreferences>) => {
    const allowed: Partial<AppPreferences> = {};
    if (patch.language === 'en' || patch.language === 'fa') allowed.language = patch.language;
    if (patch.theme === 'dark' || patch.theme === 'light') allowed.theme = patch.theme;
    if (typeof patch.autoLockMinutes === 'number') allowed.autoLockMinutes = Math.max(0, Math.min(240, patch.autoLockMinutes));
    if (typeof patch.maxConcurrentTransfers === 'number') {
      allowed.maxConcurrentTransfers = Math.max(1, Math.min(8, Math.round(patch.maxConcurrentTransfers)));
    }
    if (typeof patch.editorCommand === 'string') allowed.editorCommand = patch.editorCommand.slice(0, 64);
    if (typeof patch.minimizeToTray === 'boolean') allowed.minimizeToTray = patch.minimizeToTray;
    if (typeof patch.notifyOnChanges === 'boolean') allowed.notifyOnChanges = patch.notifyOnChanges;
    if (typeof patch.showConsoleByDefault === 'boolean') allowed.showConsoleByDefault = patch.showConsoleByDefault;
    if (typeof patch.protectSensitiveByDefault === 'boolean') allowed.protectSensitiveByDefault = patch.protectSensitiveByDefault;
    if (typeof patch.backupBeforeOverwrite === 'boolean') allowed.backupBeforeOverwrite = patch.backupBeforeOverwrite;
    if (typeof patch.speedLimitKBps === 'number') allowed.speedLimitKBps = Math.max(0, Math.round(patch.speedLimitKBps));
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
    const win = getWindow();
    const res = await dialog.showOpenDialog(win ?? undefined!, { properties: ['openDirectory'] });
    return res.canceled ? null : res.filePaths[0] ?? null;
  });
  ipcMain.handle('dialog:pickKeyFile', async () => {
    const win = getWindow();
    const res = await dialog.showOpenDialog(win ?? undefined!, {
      properties: ['openFile'],
      filters: [{ name: 'SSH Keys', extensions: ['pem', 'key', 'ppk', 'id_rsa', 'id_ed25519', '*'] }],
    });
    return res.canceled ? null : res.filePaths[0] ?? null;
  });
  ipcMain.handle('dialog:pickFileZillaXml', async () => {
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

  ipcMain.handle('sites:save', (_e, raw: SiteInput) => {
    requireUnlocked();
    const validated = validateSiteInput(raw);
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
    const validated = validateSiteInput({
      ...site,
      folderPairs: Array.isArray(rawPairs) ? rawPairs : [],
    });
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
    await pool.disconnect(safeId);
    watcher.unwatchSite(safeId);
    vault.deleteByPrefix(`site:${safeId}:`);
    lastScans.delete(safeId);
    const ok = configStore.deleteSite(safeId);
    if (ok) auditLog.record('warn', 'site', `Deleted host profile (${safeId})`, safeId);
    return ok;
  });

  // --- Connections ---
  ipcMain.handle('conn:statuses', () => pool.listStatuses());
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
    const absDir = resolveSafeLocalPath(site.localRoot, safeRel);
    if (!fs.existsSync(absDir)) return [];

    const matcher = IgnoreMatcher.fromLocalRoot(site.localRoot, {
      respectGitignore: site.respectGitignore,
      customIgnores: site.customIgnores,
      protectSensitive: site.protectSensitive,
    });

    const dirents = fs.readdirSync(absDir, { withFileTypes: true });
    const entries: LocalEntry[] = [];
    for (const d of dirents) {
      if (d.name === '.' || d.name === '..') continue;
      const full = path.join(absDir, d.name);
      const rel = path.relative(site.localRoot, full).replace(/\\/g, '/');
      try {
        const stat = fs.statSync(full);
        entries.push({
          name: d.name,
          path: full,
          relativePath: rel,
          type: d.isDirectory() ? 'dir' : 'file',
          size: d.isDirectory() ? 0 : stat.size,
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
    const target = resolveSafeLocalPath(site.localRoot, toRelativePosix(relPath));
    if (fs.existsSync(target) && fs.statSync(target).isFile()) {
      shell.showItemInFolder(target);
    } else if (fs.existsSync(target)) {
      await shell.openPath(target);
    }
    return true;
  });

  ipcMain.handle('local:mkdir', (_e, siteId: string, relDir: string) => {
    requireUnlocked();
    const site = configStore.getSite(validateId(siteId));
    if (!site) throw new Error('Site not found');
    const target = resolveSafeLocalPath(site.localRoot, toRelativePosix(relDir));
    fs.mkdirSync(target, { recursive: true });
    return true;
  });

  ipcMain.handle('local:delete', (_e, siteId: string, relPath: string) => {
    requireUnlocked();
    const site = configStore.getSite(validateId(siteId));
    if (!site) throw new Error('Site not found');
    const safeRel = toRelativePosix(relPath);
    if (!safeRel) throw new Error('Refusing to delete project root directory');
    const target = resolveSafeLocalPath(site.localRoot, safeRel);
    fs.rmSync(target, { recursive: true, force: true });
    return true;
  });

  // --- Remote Explorer ---
  ipcMain.handle('remote:list', async (_e, siteId: string, remotePath?: string) => {
    requireUnlocked();
    const safeId = validateId(siteId);
    const site = configStore.getSite(safeId);
    if (!site) throw new Error('Site not found');
    await pool.connect(safeId);
    const client = pool.getConnectedClient(safeId);
    if (!client) throw new Error('Not connected');
    return client.list(sanitizeRemotePath(remotePath ?? site.remoteRoot));
  });

  ipcMain.handle('remote:mkdir', async (_e, siteId: string, remotePath: string) => {
    requireUnlocked();
    const safeId = validateId(siteId);
    await pool.connect(safeId);
    const client = pool.getConnectedClient(safeId);
    if (!client) throw new Error('Not connected');
    await client.ensureDir(sanitizeRemotePath(remotePath));
    return true;
  });

  ipcMain.handle('remote:delete', async (_e, siteId: string, remotePath: string, isDir: boolean) => {
    requireUnlocked();
    const safeId = validateId(siteId);
    const safePath = sanitizeRemotePath(remotePath);
    if (safePath === '/') throw new Error('Refusing to delete root directory');
    await pool.connect(safeId);
    const client = pool.getConnectedClient(safeId);
    if (!client) throw new Error('Not connected');
    if (isDir) await client.deleteDir(safePath);
    else await client.deleteFile(safePath);
    auditLog.record('warn', 'remote-delete', `Deleted ${safePath}`, safeId);
    return true;
  });

  ipcMain.handle('remote:rename', async (_e, siteId: string, fromPath: string, toPath: string) => {
    requireUnlocked();
    const safeId = validateId(siteId);
    await pool.connect(safeId);
    const client = pool.getConnectedClient(safeId);
    if (!client) throw new Error('Not connected');
    await client.rename(sanitizeRemotePath(fromPath), sanitizeRemotePath(toPath));
    return true;
  });

  ipcMain.handle('remote:chmod', async (_e, siteId: string, remotePath: string, octal: string) => {
    requireUnlocked();
    const safeId = validateId(siteId);
    const mode = validateChmod(octal);
    await pool.connect(safeId);
    const client = pool.getConnectedClient(safeId);
    if (!client) throw new Error('Not connected');
    await client.chmod(sanitizeRemotePath(remotePath), mode);
    auditLog.record('info', 'chmod', `Changed permissions of ${remotePath} to ${mode}`, safeId);
    return true;
  });

  // --- Sync & Git Engine (Strictly scoped to user-selected Folder Pairs!) ---
  ipcMain.handle('sync:scan', async (_e, siteId: string, connectIfNeeded = false, pairIds?: string[]) => {
    requireUnlocked();
    const safeId = validateId(siteId);
    const site = configStore.getSite(safeId);
    if (!site) throw new Error('Site not found');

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
      pairIds: Array.isArray(pairIds) && pairIds.length > 0 ? pairIds.map(validateId) : undefined,
      remoteConnected,
      remoteError,
      baseline: configStore.getSyncState(safeId),
      listRemoteRecursive: async (remoteDir: string) => {
        if (!client) throw new Error('Not connected');
        return client.listRecursive(sanitizeRemotePath(remoteDir), 8);
      },
    });
    lastScans.set(safeId, result);
    return result;
  });

  ipcMain.handle('sync:plan', (_e, req: SyncPlanRequest) => {
    requireUnlocked();
    const scan = lastScans.get(validateId(req.siteId));
    if (!scan) throw new Error('Run a scan first before planning sync');
    return buildSyncPlan(scan, req.mode, req.policy, {
      pairIds: req.pairIds,
      selectedPaths: req.selectedPaths,
      dryRun: req.dryRun,
      includeSensitive: req.includeSensitive,
    });
  });

  ipcMain.handle('sync:execute', async (_e, req: SyncPlanRequest) => {
    requireUnlocked();
    const safeId = validateId(req.siteId);
    const scan = lastScans.get(safeId);
    if (!scan) throw new Error('Run a scan first');
    const plan = buildSyncPlan(scan, req.mode, req.policy, {
      pairIds: req.pairIds,
      selectedPaths: req.selectedPaths,
      dryRun: false,
      includeSensitive: req.includeSensitive,
    });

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
      }));

    const queued = queue.enqueue(jobsToEnqueue);

    if (req.updateDeployedCommit && scan.git.headCommit && jobsToEnqueue.length > 0) {
      configStore.patchSite(safeId, { lastDeployedCommit: scan.git.headCommit });
      auditLog.record('info', 'git-deploy', `Marked deployed commit ${scan.git.headShort ?? scan.git.headCommit.slice(0, 7)}`, safeId);
    }

    return { plan, queuedCount: queued.length };
  });

  ipcMain.handle('sync:markDeployed', (_e, siteId: string, commitSha: string) => {
    requireUnlocked();
    const safeId = validateId(siteId);
    if (!/^[0-9a-f]{7,40}$/i.test(commitSha)) throw new Error('Invalid commit SHA');
    const updated = configStore.patchSite(safeId, { lastDeployedCommit: commitSha });
    auditLog.record('info', 'git-deploy', `Set baseline deployed commit to ${commitSha.slice(0, 7)}`, safeId);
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
      const pair = pairId ? site.folderPairs.find((p) => p.id === pairId) : undefined;
      const baseLocal = pair ? pair.localPath : site.localRoot;
      const baseRemote = pair ? pair.remotePath : site.remoteRoot;
      const safeRel = toRelativePosix(relativePath);
      const localPath = resolveSafeLocalPath(baseLocal, safeRel);
      const localBuf = fs.existsSync(localPath) && fs.statSync(localPath).isFile() ? fs.readFileSync(localPath) : null;

      if (compareWith === 'git') {
        const headText = await getGitHeadFileContent(baseLocal, safeRel);
        const headBuf = headText !== null ? Buffer.from(headText, 'utf8') : null;
        return buildTextDiff(safeRel, 'Git HEAD', 'Local Working Copy', headBuf, localBuf);
      }

      await pool.connect(safeId);
      const client = pool.getConnectedClient(safeId);
      if (!client) throw new Error('Connect to host first to compare with remote file');
      let remoteBuf: Buffer | null = null;
      try {
        remoteBuf = await client.readBuffer(joinRemotePath(baseRemote, safeRel));
      } catch {
        remoteBuf = null;
      }
      return buildTextDiff(safeRel, 'Remote Host', 'Local Computer', remoteBuf, localBuf);
    },
  );

  // --- Transfer Queue ---
  ipcMain.handle('queue:get', () => queue.getSnapshot());
  ipcMain.handle(
    'queue:enqueue',
    (
      _e,
      items: Array<{
        siteId: string;
        pairId?: string;
        pairLabel?: string;
        direction: 'upload' | 'download';
        relativePath: string;
        targetRelativePath?: string;
      }>,
    ) => {
      requireUnlocked();
      return queue.enqueue(items);
    },
  );
  ipcMain.handle('queue:pause', () => { queue.pauseAll(); return true; });
  ipcMain.handle('queue:resume', () => { queue.resumeAll(); return true; });
  ipcMain.handle('queue:cancel', (_e, jobId: string) => { queue.cancelJob(validateId(jobId)); return true; });
  ipcMain.handle('queue:retry', () => { queue.retryFailed(); return true; });
  ipcMain.handle('queue:clear', () => { queue.clearCompleted(); return true; });

  // --- Live Edit ---
  ipcMain.handle('liveEdit:list', () => liveEdit.list());
  ipcMain.handle('liveEdit:open', (_e, siteId: string, relativePath: string) => {
    requireUnlocked();
    return liveEdit.open(validateId(siteId), toRelativePosix(relativePath));
  });
  ipcMain.handle('liveEdit:close', (_e, id: string) => { liveEdit.close(validateId(id)); return true; });

  // --- Snapshots / Undo Rollback ---
  ipcMain.handle('snapshots:list', (_e, siteId?: string) => snapshots.list(siteId ? validateId(siteId) : undefined));
  ipcMain.handle('snapshots:restore', async (_e, snapshotId: string) => {
    requireUnlocked();
    const rec = snapshots.get(validateId(snapshotId));
    if (!rec) throw new Error('Snapshot not found');
    const site = configStore.getSite(rec.siteId);
    if (!site) throw new Error('Site not found');
    const data = snapshots.readBackup(rec.id);
    if (!data) throw new Error('Snapshot backup file missing');
    await pool.connect(site.id);
    const client = pool.getConnectedClient(site.id);
    if (!client) throw new Error('Not connected');
    await client.writeBuffer(joinRemotePath(site.remoteRoot, rec.relativePath), data);
    auditLog.record('info', 'rollback', `Restored ${rec.relativePath} from snapshot ${rec.id}`, site.id);
    return true;
  });

  // --- FileZilla Import ---
  ipcMain.handle('import:filezillaScan', (_e, customPath?: string) => {
    requireUnlocked();
    const parsed = loadFileZillaCandidates(customPath);
    return parsed.map(({ plainPassword: _p, ...pub }) => pub);
  });
  ipcMain.handle('import:filezillaCommit', (_e, selectedHosts: string[], customPath?: string) => {
    requireUnlocked();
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
  ipcMain.handle('console:list', (_e, siteId?: string) => pool.getConsoleLogs(siteId ? validateId(siteId) : undefined));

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
  ipcMain.handle('security:trustList', () => trustStore.list());
  ipcMain.handle('security:trustRevoke', (_e, key: string) => {
    const ok = trustStore.revoke(String(key));
    if (ok) auditLog.record('security', 'trust', `Revoked pinned certificate/host key: ${key}`);
    return ok;
  });
  ipcMain.handle('security:trustRespond', (_e, requestId: string, accepted: boolean) => {
    resolveTrustPrompt(String(requestId), Boolean(accepted));
    return true;
  });
  ipcMain.handle('security:auditList', () => auditLog.list(200));
  ipcMain.handle('security:auditClear', () => { auditLog.clear(); return true; });
  ipcMain.handle('security:lockSet', (_e, passphrase: string) => {
    lockManager.setPassphrase(String(passphrase));
    auditLog.record('security', 'lock', 'Enabled Master Passphrase Lock');
    return true;
  });
  ipcMain.handle('security:lockDisable', (_e, currentPassphrase: string) => {
    const ok = lockManager.disable(String(currentPassphrase));
    if (ok) auditLog.record('security', 'lock', 'Disabled Master Passphrase Lock');
    return ok;
  });
  ipcMain.handle('security:lockNow', () => { lockManager.lock(); return true; });
  ipcMain.handle('security:unlock', (_e, passphrase: string) => lockManager.unlock(String(passphrase)));
}
