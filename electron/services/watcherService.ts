import fs from 'node:fs';
import path from 'node:path';
import chokidar, { type FSWatcher } from 'chokidar';
import type { SiteConfig, WatchEventPayload } from '../types';
import { IgnoreMatcher } from './ignoreMatcher';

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
    if (!site.autoWatch || !site.localRoot || !fs.existsSync(site.localRoot)) return;

    const matcher = IgnoreMatcher.fromLocalRoot(site.localRoot, {
      respectGitignore: site.respectGitignore,
      customIgnores: site.customIgnores,
      protectSensitive: site.protectSensitive,
    });

    const watcher = chokidar.watch(site.localRoot, {
      ignoreInitial: true,
      awaitWriteFinish: { stabilityThreshold: 250, pollInterval: 100 },
      ignored: (filePath: string) => {
        const rel = path.relative(site.localRoot, filePath).replace(/\\/g, '/');
        if (!rel) return false;
        return matcher.isIgnored(rel);
      },
    });

    const handleEvent = (filePath: string) => {
      const rel = path.relative(site.localRoot, filePath).replace(/\\/g, '/');
      if (!rel || matcher.isIgnored(rel)) return;
      if (!this.pending.has(site.id)) this.pending.set(site.id, new Set());
      this.pending.get(site.id)!.add(rel);

      const prevTimer = this.timers.get(site.id);
      if (prevTimer) clearTimeout(prevTimer);

      this.timers.set(
        site.id,
        setTimeout(() => {
          const set = this.pending.get(site.id);
          const count = set?.size ?? 0;
          this.pending.delete(site.id);
          this.onChange?.({ siteId: site.id, changedCount: count, lastPath: rel });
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
