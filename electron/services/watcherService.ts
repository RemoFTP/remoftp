import fs from 'node:fs';
import path from 'node:path';
import chokidar, { type FSWatcher } from 'chokidar';
import type { SiteConfig, WatchEventPayload } from '../types';
import { IgnoreMatcher } from './ignoreMatcher';

function matchRoot(roots: Array<{ root: string; matcher: IgnoreMatcher }>, filePath: string): {
  root: string;
  matcher: IgnoreMatcher;
  rel: string;
} | null {
  const absFile = path.resolve(filePath);
  for (const item of roots) {
    const rel = path.relative(item.root, absFile);
    if (!rel) return { ...item, rel: '' };
    if (!rel.startsWith('..') && !path.isAbsolute(rel)) {
      return { ...item, rel: rel.replace(/\\/g, '/') };
    }
  }
  return null;
}

export class WatcherService {
  private readonly watchers = new Map<string, FSWatcher>();
  private readonly pending = new Map<string, Set<string>>();
  private readonly timers = new Map<string, NodeJS.Timeout>();
  private onChange?: (payload: WatchEventPayload) => void;

  setListener(cb: (payload: WatchEventPayload) => void): void {
    this.onChange = cb;
  }

  watchSite(site: SiteConfig): void {
    this.unwatchSite(site.id);
    if (!site.autoWatch) return;

    const pairRoots =
      Array.isArray(site.folderPairs) && site.folderPairs.length > 0
        ? site.folderPairs
            .filter((p) => p.enabled && p.localPath && fs.existsSync(p.localPath))
            .map((p) => path.resolve(p.localPath))
        : [];
    if (pairRoots.length === 0) return;

    const rootConfigs = pairRoots.map((root) => ({
      root,
      matcher: IgnoreMatcher.fromLocalRoot(root, {
        respectGitignore: site.respectGitignore,
        customIgnores: site.customIgnores,
        protectSensitive: site.protectSensitive,
      }),
    }));

    const watcher = chokidar.watch(pairRoots, {
      ignoreInitial: true,
      followSymlinks: false,
      awaitWriteFinish: { stabilityThreshold: 250, pollInterval: 100 },
      ignored: (filePath: string) => {
        const hit = matchRoot(rootConfigs, filePath);
        if (!hit || !hit.rel) return false;
        return hit.matcher.isIgnored(hit.rel);
      },
    });

    const handleEvent = (filePath: string) => {
      const hit = matchRoot(rootConfigs, filePath);
      if (!hit || !hit.rel || hit.matcher.isIgnored(hit.rel)) return;
      if (!this.pending.has(site.id)) this.pending.set(site.id, new Set());
      this.pending.get(site.id)!.add(hit.rel);

      const prevTimer = this.timers.get(site.id);
      if (prevTimer) clearTimeout(prevTimer);

      this.timers.set(
        site.id,
        setTimeout(() => {
          const set = this.pending.get(site.id);
          const count = set?.size ?? 0;
          this.pending.delete(site.id);
          this.onChange?.({ siteId: site.id, changedCount: count, lastPath: hit.rel });
        }, 700),
      );
    };

    watcher.on('add', handleEvent);
    watcher.on('change', handleEvent);
    watcher.on('unlink', handleEvent);

    this.watchers.set(site.id, watcher);
  }

  unwatchSite(siteId: string): void {
    const timer = this.timers.get(siteId);
    if (timer) {
      clearTimeout(timer);
      this.timers.delete(siteId);
    }
    this.pending.delete(siteId);
    const w = this.watchers.get(siteId);
    if (w) {
      void w.close();
      this.watchers.delete(siteId);
    }
  }

  syncAll(sites: SiteConfig[]): void {
    const activeIds = new Set(sites.filter((s) => s.autoWatch).map((s) => s.id));
    for (const existingId of this.watchers.keys()) {
      if (!activeIds.has(existingId)) this.unwatchSite(existingId);
    }
    for (const site of sites) {
      if (site.autoWatch) this.watchSite(site);
    }
  }

  closeAll(): void {
    for (const id of Array.from(this.watchers.keys())) {
      this.unwatchSite(id);
    }
  }
}
