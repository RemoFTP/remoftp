import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { AppPreferences, SiteConfig, SiteInput } from '../types';

export interface FileSignature {
  size: number;
  localMtime: number;
  remoteMtime: number;
  hash?: string;
  syncedAt: number;
}

interface StoreData {
  version: 1;
  sites: SiteConfig[];
  preferences: AppPreferences;
  syncState: Record<string, Record<string, FileSignature>>;
}

export const DEFAULT_PREFERENCES: AppPreferences = {
  language: 'fa',
  theme: 'dark',
  autoLockMinutes: 0,
  defaultConflictPolicy: 'newer',
  maxConcurrentTransfers: 3,
  editorCommand: 'code',
  minimizeToTray: false,
  notifyOnChanges: true,
  showConsoleByDefault: false,
  protectSensitiveByDefault: true,
  backupBeforeOverwrite: true,
  speedLimitKBps: 0,
  recentSiteIds: [],
};

export class ConfigStore {
  private readonly filePath: string;
  private data: StoreData;

  constructor(userDataDir: string) {
    this.filePath = path.join(userDataDir, 'config.json');
    this.data = {
      version: 1,
      sites: [],
      preferences: { ...DEFAULT_PREFERENCES },
      syncState: {},
    };
    this.load();
  }

  private load(): void {
    try {
      if (!fs.existsSync(this.filePath)) return;
      const parsed = JSON.parse(fs.readFileSync(this.filePath, 'utf8')) as Partial<StoreData>;
      if (parsed && typeof parsed === 'object') {
        this.data = {
          version: 1,
          sites: Array.isArray(parsed.sites) ? parsed.sites : [],
          preferences: { ...DEFAULT_PREFERENCES, ...(parsed.preferences ?? {}) },
          syncState: parsed.syncState && typeof parsed.syncState === 'object' ? parsed.syncState : {},
        };
      }
    } catch {
      // Keep safe defaults
    }
  }

  private save(): void {
    fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
    const tmp = `${this.filePath}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(this.data, null, 2), { encoding: 'utf8', mode: 0o600 });
    fs.renameSync(tmp, this.filePath);
  }

  listSites(): SiteConfig[] {
    return this.data.sites.map((s) => ({ ...s, folderPairs: Array.isArray(s.folderPairs) ? s.folderPairs : [] }));
  }

  getSite(id: string): SiteConfig | undefined {
    const found = this.data.sites.find((s) => s.id === id);
    return found ? { ...found, folderPairs: Array.isArray(found.folderPairs) ? found.folderPairs : [] } : undefined;
  }

  upsertSite(input: SiteInput): SiteConfig {
    const now = new Date().toISOString();
    const existingIdx = input.id ? this.data.sites.findIndex((s) => s.id === input.id) : -1;
    const {
      password: _pw,
      clearPassword: _cpw,
      passphrase: _pp,
      clearPassphrase: _cpp,
      ...nonSecret
    } = input;

    if (existingIdx >= 0) {
      const prev = this.data.sites[existingIdx];
      const updated: SiteConfig = {
        ...prev,
        ...nonSecret,
        id: prev.id,
        createdAt: prev.createdAt,
        updatedAt: now,
      };
      this.data.sites[existingIdx] = updated;
      this.save();
      return { ...updated };
    }

    const created: SiteConfig = {
      ...nonSecret,
      id: input.id ?? `site_${crypto.randomBytes(6).toString('hex')}`,
      createdAt: now,
      updatedAt: now,
    };
    this.data.sites.push(created);
    this.save();
    return { ...created };
  }

  patchSite(
    id: string,
    patch: Partial<Pick<SiteConfig, 'lastDeployedCommit' | 'lastSyncedAt' | 'clockOffsetSeconds' | 'folderPairs'>>,
  ): SiteConfig | undefined {
    const idx = this.data.sites.findIndex((s) => s.id === id);
    if (idx < 0) return undefined;
    this.data.sites[idx] = {
      ...this.data.sites[idx],
      ...patch,
      updatedAt: new Date().toISOString(),
    };
    this.save();
    return { ...this.data.sites[idx] };
  }

  deleteSite(id: string): boolean {
    const before = this.data.sites.length;
    this.data.sites = this.data.sites.filter((s) => s.id !== id);
    delete this.data.syncState[id];
    this.data.preferences.recentSiteIds = this.data.preferences.recentSiteIds.filter((x) => x !== id);
    if (this.data.sites.length !== before) {
      this.save();
      return true;
    }
    return false;
  }

  getPreferences(): AppPreferences {
    return { ...this.data.preferences };
  }

  updatePreferences(patch: Partial<AppPreferences>): AppPreferences {
    this.data.preferences = { ...this.data.preferences, ...patch };
    this.save();
    return this.getPreferences();
  }

  touchRecentSite(id: string): void {
    const next = [id, ...this.data.preferences.recentSiteIds.filter((x) => x !== id)].slice(0, 8);
    this.data.preferences.recentSiteIds = next;
    this.save();
  }

  getSyncState(siteId: string): Record<string, FileSignature> {
    return { ...(this.data.syncState[siteId] ?? {}) };
  }

  setFileSignature(siteId: string, relativePath: string, sig: FileSignature): void {
    if (!this.data.syncState[siteId]) this.data.syncState[siteId] = {};
    this.data.syncState[siteId][relativePath] = sig;
    this.save();
  }

  removeFileSignature(siteId: string, relativePath: string): void {
    if (this.data.syncState[siteId]?.[relativePath]) {
      delete this.data.syncState[siteId][relativePath];
      this.save();
    }
  }
}
