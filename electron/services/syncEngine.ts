import fs from 'node:fs';
import path from 'node:path';
import type {
  ConflictPolicy,
  FolderPair,
  FolderSummary,
  PairScanSummary,
  RemoteEntry,
  SiteConfig,
  SyncAction,
  SyncItem,
  SyncMode,
  SyncPlanItem,
  SyncPlanResult,
  SyncScanResult,
} from '../types';
import type { FileSignature } from './configStore';
import { IgnoreMatcher } from './ignoreMatcher';
import { inspectGitStatus } from './gitService';
import { sanitizeRemotePath } from '../security/validator';

const MTIME_TOLERANCE_MS = 2000;

interface LocalFileInfo {
  relativePath: string;
  size: number;
  mtime: number;
  sensitive: boolean;
}

export function walkLocalProject(localRoot: string, matcher: IgnoreMatcher, maxFiles = 10000): LocalFileInfo[] {
  const results: LocalFileInfo[] = [];
  if (!localRoot || !fs.existsSync(localRoot)) return results;

  const walk = (dir: string) => {
    if (results.length >= maxFiles) throw new Error('Local scan limit reached. Choose a smaller folder.');
    const entries = fs.readdirSync(dir, { withFileTypes: true });
    for (const entry of entries) {
      if (results.length >= maxFiles) throw new Error('Local scan limit reached. Choose a smaller folder.');
      const fullPath = path.join(dir, entry.name);
      const rel = path.relative(localRoot, fullPath).replace(/\\/g, '/');
      if (matcher.isIgnored(rel)) continue;
      if (entry.isDirectory()) {
        walk(fullPath);
      } else if (entry.isFile()) {
        try {
          const stat = fs.statSync(fullPath);
          results.push({
            relativePath: rel,
            size: stat.size,
            mtime: stat.mtimeMs,
            sensitive: matcher.isSensitive(rel),
          });
        } catch {
          // Skip unreadable files only by aborting the scan, never infer deletion.
          throw new Error(`Cannot read ${rel}`);
        }
      }
    }
  };

  walk(localRoot);
  return results;
}

export function resolveDuplicateAction(
  direction: 'upload' | 'download',
  policy: ConflictPolicy,
  localSize: number,
  localMtime: number,
  remoteSize: number,
  remoteMtime: number,
): { action: SyncAction; reason: string } {
  const isLocalNewer = localMtime > remoteMtime + MTIME_TOLERANCE_MS;
  const isRemoteNewer = remoteMtime > localMtime + MTIME_TOLERANCE_MS;
  const sizeDiffers = localSize !== remoteSize;

  switch (policy) {
    case 'overwrite':
      return { action: direction, reason: 'Policy: always overwrite' };
    case 'skip':
      return { action: 'skip', reason: 'Policy: skip duplicates' };
    case 'rename':
      return { action: direction === 'upload' ? 'rename-upload' : 'download', reason: 'Policy: auto-rename duplicate' };
    case 'ask':
      return { action: 'ask', reason: 'Policy: ask / compare diff' };
    case 'older':
      if (direction === 'upload') {
        return isRemoteNewer
          ? { action: 'upload', reason: 'Local is older (rollback policy)' }
          : { action: 'skip', reason: 'Local is not older' };
      }
      return isLocalNewer
        ? { action: 'download', reason: 'Remote is older (rollback policy)' }
        : { action: 'skip', reason: 'Remote is not older' };
    case 'size-diff':
      return sizeDiffers
        ? { action: direction, reason: `Size differs (${localSize} vs ${remoteSize})` }
        : { action: 'skip', reason: 'Same size' };
    case 'newer':
    default:
      if (direction === 'upload') {
        return isLocalNewer || (!isRemoteNewer && sizeDiffers)
          ? { action: 'upload', reason: isLocalNewer ? 'Local is newer' : 'Same time, size differs' }
          : { action: 'skip', reason: isRemoteNewer ? 'Remote is newer' : 'Up to date' };
      }
      return isRemoteNewer || (!isLocalNewer && sizeDiffers)
        ? { action: 'download', reason: isRemoteNewer ? 'Remote is newer' : 'Same time, size differs' }
        : { action: 'skip', reason: isLocalNewer ? 'Local is newer' : 'Up to date' };
  }
}

export function buildAutoRenamedPath(relativePath: string, timestamp = new Date().toISOString()): string {
  const dir = path.posix.dirname(relativePath);
  const ext = path.posix.extname(relativePath);
  const base = path.posix.basename(relativePath, ext);
  const stamp = timestamp.replace(/[:.]/g, '-').slice(0, 19);
  const name = `${base}.copy-${stamp}${ext}`;
  return dir === '.' ? name : `${dir}/${name}`;
}

export function computeSyncComparison(params: {
  site: SiteConfig;
  localFiles: LocalFileInfo[];
  remoteEntries: RemoteEntry[] | null;
  remoteConnected: boolean;
  remoteError?: string;
  git: SyncScanResult['git'];
  baseline: Record<string, FileSignature>;
  matcher: IgnoreMatcher;
}): SyncScanResult {
  const { site, localFiles, remoteEntries, remoteConnected, remoteError, git, baseline, matcher } = params;
  const clockOffsetMs = (site.clockOffsetSeconds ?? 0) * 1000;
  const remoteRoot = sanitizeRemotePath(site.remoteRoot);
  const rootPrefix = remoteRoot === '/' ? '/' : remoteRoot + '/';

  const localMap = new Map<string, LocalFileInfo>();
  for (const lf of localFiles) localMap.set(lf.relativePath, lf);

  const remoteMap = new Map<string, { size: number; mtime: number }>();
  if (remoteEntries) {
    for (const entry of remoteEntries) {
      if (entry.type !== 'file') continue;
      if (!entry.path.startsWith(rootPrefix)) continue;
      const rel = entry.path.slice(rootPrefix.length);
      if (!rel || matcher.isIgnored(rel)) continue;
      remoteMap.set(rel, {
        size: entry.size,
        mtime: entry.modifiedAt ? entry.modifiedAt - clockOffsetMs : 0,
      });
    }
  }

  const allPaths = new Set<string>([...localMap.keys(), ...remoteMap.keys(), ...Object.keys(git.fileStates)]);
  const items: SyncItem[] = [];

  for (const rel of allPaths) {
    if (matcher.isIgnored(rel)) continue;
    const local = localMap.get(rel);
    const remote = remoteMap.get(rel);
    const base = baseline[rel];
    const gitState = git.fileStates[rel];
    const sensitive = local?.sensitive ?? matcher.isSensitive(rel);
    const folder = path.posix.dirname(rel) === '.' ? '/' : path.posix.dirname(rel);

    let status: SyncItem['status'] = 'synced';
    let recommendedAction: SyncAction = 'skip';
    let reason = 'In sync';

    if (!remoteConnected) {
      // Offline mode: use Git + saved baseline signatures to surface local changes immediately!
      if (local) {
        if (gitState === 'committed-unsynced') {
          status = 'committed-unsynced';
          recommendedAction = 'upload';
          reason = 'Committed in Git, not deployed yet';
        } else if (gitState === 'untracked') {
          status = 'local-new';
          recommendedAction = 'upload';
          reason = 'Untracked local file';
        } else if (gitState === 'modified' || gitState === 'staged') {
          status = 'local-modified';
          recommendedAction = 'upload';
          reason = gitState === 'staged' ? 'Staged locally' : 'Modified locally (uncommitted)';
        } else if (base && (base.size !== local.size || Math.abs(local.mtime - base.localMtime) > MTIME_TOLERANCE_MS)) {
          status = 'local-modified';
          recommendedAction = 'upload';
          reason = 'Changed since last sync';
        } else if (!base && git.isRepo && gitState !== 'clean') {
          // Wait until remote connects before labeling clean tracked files
          continue;
        } else if (!base) {
          status = 'local-new';
          recommendedAction = 'upload';
          reason = 'Never synced to host';
        } else {
          continue;
        }
      } else if (gitState === 'deleted' || base) {
        status = 'local-deleted';
        recommendedAction = 'delete-remote';
        reason = 'Deleted locally';
      } else {
        continue;
      }
    } else {
      // Connected mode: full 3-way comparison (Local + Remote + Baseline + Git)
      if (local && !remote) {
        status = gitState === 'committed-unsynced' ? 'committed-unsynced' : 'local-new';
        recommendedAction = 'upload';
        reason = status === 'committed-unsynced' ? 'Committed in Git, missing on host' : 'Only exists locally';
      } else if (!local && remote) {
        if (gitState === 'deleted' || base) {
          status = 'local-deleted';
          recommendedAction = 'delete-remote';
          reason = 'Deleted locally, still on host';
        } else {
          status = 'remote-new';
          recommendedAction = 'download';
          reason = 'Only exists on host';
        }
      } else if (local && remote) {
        const localChangedVsBase = base
          ? local.size !== base.size || Math.abs(local.mtime - base.localMtime) > MTIME_TOLERANCE_MS
          : false;
        const remoteChangedVsBase = base
          ? remote.size !== base.size || Math.abs(remote.mtime + clockOffsetMs - base.remoteMtime) > MTIME_TOLERANCE_MS
          : false;
        const differs =
          local.size !== remote.size ||
          Math.abs(local.mtime - remote.mtime) > MTIME_TOLERANCE_MS;

        if (base && !localChangedVsBase && !remoteChangedVsBase && gitState !== 'committed-unsynced') continue;
        if (base && localChangedVsBase && remoteChangedVsBase) {
          status = 'conflict';
          recommendedAction = 'ask';
          reason = 'Modified both locally and on host';
        } else if (gitState === 'committed-unsynced' && (differs || !base)) {
          status = 'committed-unsynced';
          recommendedAction = 'upload';
          reason = 'Committed in Git, differs from host';
        } else if (
          local.size === remote.size &&
          Math.abs(local.mtime - remote.mtime) <= MTIME_TOLERANCE_MS &&
          !localChangedVsBase &&
          !remoteChangedVsBase
        ) {
          if (gitState === 'modified' || gitState === 'staged') {
            status = 'local-modified';
            recommendedAction = 'upload';
            reason = 'Uncommitted Git change';
          } else {
            continue; // Fully synced
          }
        } else if ((!base && local.mtime > remote.mtime + MTIME_TOLERANCE_MS) || localChangedVsBase) {
          status = 'local-modified';
          recommendedAction = 'upload';
          reason = local.size !== remote.size ? 'Local changed (size & time)' : 'Local is newer than host';
        } else if (remote.mtime > local.mtime + MTIME_TOLERANCE_MS || remoteChangedVsBase) {
          status = 'remote-modified';
          recommendedAction = 'download';
          reason = remote.size !== local.size ? 'Host changed (size & time)' : 'Host is newer than local';
        } else if (local.size !== remote.size) {
          status = 'conflict';
          recommendedAction = 'ask';
          reason = 'Same timestamp, different file size';
        } else {
          continue;
        }
      }
    }

    if (sensitive && recommendedAction === 'upload') {
      reason = `[Protected sensitive file] ${reason}`;
    }

    items.push({
      relativePath: rel,
      folder,
      status,
      gitState,
      sensitive,
      localSize: local?.size,
      localMtime: local?.mtime,
      remoteSize: remote?.size,
      remoteMtime: remote?.mtime,
      recommendedAction,
      reason,
    });
  }

  items.sort((a, b) => a.relativePath.localeCompare(b.relativePath));

  // Build folder summary rollups
  const folderMap = new Map<string, FolderSummary>();
  const counts: SyncScanResult['counts'] = {
    totalChanged: items.length,
    committedUnsynced: 0,
    localModified: 0,
    localNew: 0,
    remoteChanged: 0,
    conflicts: 0,
    deleted: 0,
    sensitiveBlocked: 0,
  };

  for (const item of items) {
    if (!folderMap.has(item.folder)) {
      folderMap.set(item.folder, {
        folder: item.folder,
        totalChanged: 0,
        committedUnsynced: 0,
        localModified: 0,
        localNew: 0,
        remoteChanged: 0,
        conflicts: 0,
        deleted: 0,
      });
    }
    const f = folderMap.get(item.folder)!;
    f.totalChanged++;
    if (item.sensitive) counts.sensitiveBlocked++;

    switch (item.status) {
      case 'committed-unsynced':
        counts.committedUnsynced++;
        f.committedUnsynced++;
        break;
      case 'local-modified':
        counts.localModified++;
        f.localModified++;
        break;
      case 'local-new':
        counts.localNew++;
        f.localNew++;
        break;
      case 'remote-new':
      case 'remote-modified':
        counts.remoteChanged++;
        f.remoteChanged++;
        break;
      case 'conflict':
        counts.conflicts++;
        f.conflicts++;
        break;
      case 'local-deleted':
      case 'remote-deleted':
        counts.deleted++;
        f.deleted++;
        break;
    }
  }

  const folders = Array.from(folderMap.values()).sort((a, b) => b.totalChanged - a.totalChanged);

  return {
    siteId: site.id,
    scannedAt: new Date().toISOString(),
    remoteConnected,
    remoteError,
    clockOffsetSeconds: site.clockOffsetSeconds ?? 0,
    git,
    items,
    folders,
    pairSummaries: [],
    counts,
  };
}

export function buildSyncPlan(
  scan: SyncScanResult,
  mode: SyncMode,
  policy: ConflictPolicy,
  opts: { pairIds?: string[]; selectedPaths?: string[]; dryRun?: boolean; includeSensitive?: boolean } = {},
): SyncPlanResult {
  const pairSet = opts.pairIds ? new Set(opts.pairIds) : null;
  const selectedSet = opts.selectedPaths ? new Set(opts.selectedPaths) : null;
  const planItems: SyncPlanItem[] = [];
  const stats: SyncPlanResult['stats'] = {
    uploads: 0,
    downloads: 0,
    deletes: 0,
    skips: 0,
    renames: 0,
    conflicts: 0,
  };

  const blocked = new Set(scan.pairSummaries?.filter(p => !p.enabled || !p.scanned || !p.localExists || p.error).map(p => p.pairId));
  for (const item of scan.items) {
    if (item.pairId && blocked.has(item.pairId)) continue;
    if (pairSet && (!item.pairId || !pairSet.has(item.pairId))) continue;
    const itemKey = item.pairId ? `${item.pairId}:${item.relativePath}` : item.relativePath;
    if (selectedSet && !selectedSet.has(itemKey)) continue;

    let action: SyncAction = 'skip';
    let reason = item.reason;
    let targetName: string | undefined;

    if (mode === 'committed') {
      if (item.status === 'committed-unsynced' || item.gitState === 'committed-unsynced') {
        if (item.localSize !== undefined && item.remoteSize !== undefined) {
          const dup = resolveDuplicateAction(
            'upload',
            policy,
            item.localSize,
            item.localMtime ?? 0,
            item.remoteSize,
            item.remoteMtime ?? 0,
          );
          action = dup.action;
          reason = `Git committed · ${dup.reason}`;
        } else {
          action = 'upload';
          reason = 'Committed in Git, deploy to host';
        }
      } else {
        continue;
      }
    } else if (mode === 'push') {
      if (item.status === 'local-new' || (item.status === 'committed-unsynced' && item.remoteSize === undefined)) {
        action = 'upload';
      } else if (item.status === 'committed-unsynced' || item.status === 'local-modified' || item.status === 'conflict' || item.status === 'remote-modified') {
        if (item.localSize !== undefined && item.remoteSize !== undefined) {
          const dup = resolveDuplicateAction(
            'upload',
            policy,
            item.localSize,
            item.localMtime ?? 0,
            item.remoteSize,
            item.remoteMtime ?? 0,
          );
          action = dup.action;
          reason = dup.reason;
        }
      } else {
        continue;
      }
    } else if (mode === 'pull') {
      if (item.status === 'remote-new') {
        action = 'download';
      } else if (item.status === 'remote-modified' || item.status === 'conflict' || item.status === 'local-modified') {
        if (item.localSize !== undefined && item.remoteSize !== undefined) {
          const dup = resolveDuplicateAction(
            'download',
            policy,
            item.localSize,
            item.localMtime ?? 0,
            item.remoteSize,
            item.remoteMtime ?? 0,
          );
          action = dup.action;
          reason = dup.reason;
        }
      } else {
        continue;
      }
    } else if (mode === 'mirror') {
      if (item.status === 'local-new' || item.status === 'committed-unsynced') {
        action = 'upload';
      } else if (item.status === 'local-modified' || item.status === 'conflict' || item.status === 'remote-modified') {
        action = 'upload';
        reason = 'Mirror: local is source of truth';
      } else if (item.status === 'remote-new' || item.status === 'local-deleted') {
        action = 'delete-remote';
        reason = 'Mirror: extra file not present locally';
      } else {
        continue;
      }
    } else if (mode === 'two-way') {
      if (item.status === 'local-new' || item.status === 'committed-unsynced') {
        action = 'upload';
      } else if (item.status === 'remote-new') {
        action = 'download';
      } else if (item.status === 'conflict') {
        action = policy === 'overwrite' ? 'upload' : 'ask';
        reason = 'Conflict: modified on both sides';
      } else if (item.status === 'local-modified') {
        action = 'upload';
      } else if (item.status === 'remote-modified') {
        action = 'download';
      } else if (item.status === 'local-deleted') {
        action = 'delete-remote';
      } else {
        continue;
      }
    }

    // Sensitive file shield blocks uploads of sensitive files unless user explicitly overrides
    if (
      item.sensitive &&
      !opts.includeSensitive &&
      (action === 'upload' || action === 'rename-upload' || action === 'delete-remote')
    ) {
      action = 'skip';
      reason = 'Blocked by Sensitive File Shield';
      targetName = undefined;
    }

    if (action === 'rename-upload') {
      targetName = buildAutoRenamedPath(item.relativePath, scan.scannedAt);
      stats.renames++;
    } else if (action === 'upload') stats.uploads++;
    else if (action === 'download') stats.downloads++;
    else if (action === 'delete-remote' || action === 'delete-local') stats.deletes++;
    else if (action === 'ask') stats.conflicts++;
    else stats.skips++;

    planItems.push({
      pairId: item.pairId,
      pairLabel: item.pairLabel,
      relativePath: item.relativePath,
      action,
      status: item.status,
      localSize: item.localSize,
      remoteSize: item.remoteSize,
      localMtime: item.localMtime,
      remoteMtime: item.remoteMtime,
      reason,
      sensitive: item.sensitive,
      targetName,
    });
  }

  return {
    siteId: scan.siteId,
    mode,
    policy,
    dryRun: Boolean(opts.dryRun),
    items: planItems,
    stats,
  };
}

export async function runPairsScan(params: {
  site: SiteConfig;
  pairIds?: string[];
  listRemoteRecursive: (remoteDir: string) => Promise<RemoteEntry[]>;
  remoteConnected: boolean;
  remoteError?: string;
  baseline: Record<string, FileSignature>;
}): Promise<SyncScanResult> {
  const { site, pairIds, listRemoteRecursive, remoteConnected, remoteError, baseline } = params;
  const allPairs: FolderPair[] = Array.isArray(site.folderPairs) ? site.folderPairs : [];

  // CRITICAL: Never blindly scan the entire FTP root before user picks folder pairs!
  if (allPairs.length === 0) {
    const emptyGit = site.localRoot
      ? await inspectGitStatus(site.localRoot, site.lastDeployedCommit)
      : {
          isRepo: false,
          commitsBehindDeploy: 0,
          committedUnsynced: [],
          modified: [],
          staged: [],
          untracked: [],
          deleted: [],
          fileStates: {},
        };
    return {
      siteId: site.id,
      scannedAt: new Date().toISOString(),
      remoteConnected,
      remoteError,
      needsPairSelection: true,
      scannedPairsOnly: true,
      clockOffsetSeconds: site.clockOffsetSeconds ?? 0,
      git: emptyGit,
      items: [],
      folders: [],
      pairSummaries: [],
      counts: {
        totalChanged: 0,
        committedUnsynced: 0,
        localModified: 0,
        localNew: 0,
        remoteChanged: 0,
        conflicts: 0,
        deleted: 0,
        sensitiveBlocked: 0,
      },
    };
  }

  const filterSet = pairIds ? new Set(pairIds) : null;
  const targetPairs = allPairs.filter((p) => p.enabled && (!filterSet || filterSet.has(p.id)));

  const mergedItems: SyncItem[] = [];
  const pairSummaries: PairScanSummary[] = [];
  let combinedGit: SyncScanResult['git'] = {
    isRepo: false,
    commitsBehindDeploy: 0,
    committedUnsynced: [],
    modified: [],
    staged: [],
    untracked: [],
    deleted: [],
    fileStates: {},
  };

  for (const pair of allPairs) {
    const shouldScan = targetPairs.some((t) => t.id === pair.id);
    const localExists = Boolean(pair.localPath && fs.existsSync(pair.localPath));

    if (!shouldScan || !localExists) {
      pairSummaries.push({
        pairId: pair.id,
        label: pair.label,
        localPath: pair.localPath,
        remotePath: pair.remotePath,
        enabled: pair.enabled,
        scanned: false,
        error: shouldScan ? 'Local folder not found' : undefined,
        localExists,
        totalChanged: 0,
        committedUnsynced: 0,
        localModified: 0,
        localNew: 0,
        remoteChanged: 0,
        conflicts: 0,
        deleted: 0,
        sensitiveBlocked: 0,
        lastSyncedAt: pair.lastSyncedAt,
      });
      continue;
    }

    const matcher = IgnoreMatcher.fromLocalRoot(pair.localPath, {
      respectGitignore: site.respectGitignore,
      customIgnores: site.customIgnores,
      protectSensitive: site.protectSensitive,
    });
    const localFiles = localExists ? walkLocalProject(pair.localPath, matcher) : [];
    const git = localExists ? await inspectGitStatus(pair.localPath, site.lastDeployedCommit) : combinedGit;
    if (git.isRepo && !combinedGit.isRepo) combinedGit = git;

    let remoteEntries: RemoteEntry[] | null = null;
    let pairRemoteConnected = false;
    let pairError: string | undefined;

    if (remoteConnected) {
      try {
        remoteEntries = await listRemoteRecursive(pair.remotePath);
        pairRemoteConnected = true;
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        // Missing remote folder is fine (will be created on first upload!)
        // Recursive errors can also mean denied access or missing children.
        pairError = msg || 'Remote scan failed';
      }
    }

    // Map baseline keys strictly to this pair (`${pair.id}:${rel}`)
    const scopedBaseline: Record<string, FileSignature> = {};
    const prefix = `${pair.id}:`;
    for (const [k, v] of Object.entries(baseline)) {
      if (k.startsWith(prefix)) scopedBaseline[k.slice(prefix.length)] = v;
    }

    const virtualSite: SiteConfig = {
      ...site,
      localRoot: pair.localPath,
      remoteRoot: sanitizeRemotePath(pair.remotePath),
    };
    const sub = computeSyncComparison({
      site: virtualSite,
      localFiles,
      remoteEntries,
      remoteConnected: pairRemoteConnected,
      remoteError: pairError,
      git,
      baseline: scopedBaseline,
      matcher,
    });

    for (const item of sub.items) {
      mergedItems.push({
        ...item,
        pairId: pair.id,
        pairLabel: pair.label,
      });
    }

    pairSummaries.push({
      pairId: pair.id,
      label: pair.label,
      localPath: pair.localPath,
      remotePath: pair.remotePath,
      enabled: pair.enabled,
      scanned: true,
      error: pairError ?? (localExists ? undefined : 'Local folder not found'),
      localExists,
      totalChanged: sub.counts.totalChanged,
      committedUnsynced: sub.counts.committedUnsynced,
      localModified: sub.counts.localModified,
      localNew: sub.counts.localNew,
      remoteChanged: sub.counts.remoteChanged,
      conflicts: sub.counts.conflicts,
      deleted: sub.counts.deleted,
      sensitiveBlocked: sub.counts.sensitiveBlocked,
      lastSyncedAt: pair.lastSyncedAt,
    });
  }

  const counts: SyncScanResult['counts'] = {
    totalChanged: mergedItems.length,
    committedUnsynced: 0,
    localModified: 0,
    localNew: 0,
    remoteChanged: 0,
    conflicts: 0,
    deleted: 0,
    sensitiveBlocked: 0,
  };
  const folderMap = new Map<string, FolderSummary>();
  for (const item of mergedItems) {
    if (item.sensitive) counts.sensitiveBlocked++;
    const fKey = item.pairLabel ? `${item.pairLabel} / ${item.folder === '/' ? '' : item.folder}`.replace(/ \/ $/, '') : item.folder;
    if (!folderMap.has(fKey)) {
      folderMap.set(fKey, {
        folder: fKey,
        totalChanged: 0,
        committedUnsynced: 0,
        localModified: 0,
        localNew: 0,
        remoteChanged: 0,
        conflicts: 0,
        deleted: 0,
      });
    }
    const f = folderMap.get(fKey)!;
    f.totalChanged++;
    switch (item.status) {
      case 'committed-unsynced':
        counts.committedUnsynced++;
        f.committedUnsynced++;
        break;
      case 'local-modified':
        counts.localModified++;
        f.localModified++;
        break;
      case 'local-new':
        counts.localNew++;
        f.localNew++;
        break;
      case 'remote-new':
      case 'remote-modified':
        counts.remoteChanged++;
        f.remoteChanged++;
        break;
      case 'conflict':
        counts.conflicts++;
        f.conflicts++;
        break;
      case 'local-deleted':
      case 'remote-deleted':
        counts.deleted++;
        f.deleted++;
        break;
    }
  }

  return {
    siteId: site.id,
    scannedAt: new Date().toISOString(),
    remoteConnected,
    remoteError,
    needsPairSelection: false,
    scannedPairsOnly: true,
    clockOffsetSeconds: site.clockOffsetSeconds ?? 0,
    git: combinedGit,
    items: mergedItems,
    folders: Array.from(folderMap.values()).sort((a, b) => b.totalChanged - a.totalChanged),
    pairSummaries,
    counts,
  };
}

export async function runSiteScan(params: {
  site: SiteConfig;
  remoteEntries: RemoteEntry[] | null;
  remoteConnected: boolean;
  remoteError?: string;
  baseline: Record<string, FileSignature>;
}): Promise<SyncScanResult> {
  const { site, remoteEntries, remoteConnected, remoteError, baseline } = params;
  const matcher = IgnoreMatcher.fromLocalRoot(site.localRoot, {
    respectGitignore: site.respectGitignore,
    customIgnores: site.customIgnores,
    protectSensitive: site.protectSensitive,
  });
  const localFiles = walkLocalProject(site.localRoot, matcher);
  const git = await inspectGitStatus(site.localRoot, site.lastDeployedCommit);
  return computeSyncComparison({
    site,
    localFiles,
    remoteEntries,
    remoteConnected,
    remoteError,
    git,
    baseline,
    matcher,
  });
}
