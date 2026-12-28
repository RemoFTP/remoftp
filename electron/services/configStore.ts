import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { AppPreferences, SiteConfig, SiteInput } from '../types';
import { validateSafeKey } from '../security/validator';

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
        const cleanSyncState = Object.create(null) as Record<string, Record<string, FileSignature>>;
        if (parsed.syncState && typeof parsed.syncState === 'object' && !Array.isArray(parsed.syncState)) {
          for (const [siteKey, files] of Object.entries(parsed.syncState)) {
            if (!files || typeof files !== 'object' || Array.isArray(files)) continue;
            try {
              const safeSite = validateSafeKey(siteKey);
              const inner = Object.create(null) as Record<string, FileSignature>;
              for (const [fileKey, sig] of Object.entries(files)) {
                if (!sig || typeof sig !== 'object') continue;
                try {
                  inner[validateSafeKey(fileKey)] = sig;
                } catch {
                  // skip invalid key
                }
              }
              cleanSyncState[safeSite] = inner;
            } catch {
              // skip invalid key
            }
          }
        }
        const mergedPrefs = { ...DEFAULT_PREFERENCES, ...(parsed.preferences ?? {}) };
        if (!Array.isArray(mergedPrefs.recentSiteIds)) mergedPrefs.recentSiteIds = [];
        this.data = {
          version: 1,
          sites: Array.isArray(parsed.sites) ? parsed.sites : [],
          preferences: mergedPrefs,
          syncState: cleanSyncState,
        };
      }
    } catch {
      // Preserve corrupt config file for manual recovery instead of wiping sites on next save
      try {
        if (fs.existsSync(this.filePath)) {
          fs.copyFileSync(this.filePath, `${this.filePath}.corrupt-${Date.now()}`);
        }
      } catch {
        // Best-effort backup
      }
    }
  }

  private save(): void {
    fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
    const plainSync: Record<string, Record<string, FileSignature>> = {};
    for (const [siteKey, files] of Object.entries(this.data.syncState)) {
      const inner: Record<string, FileSignature> = {};
      for (const [fileKey, sig] of Object.entries(files)) {
        inner[fileKey] = sig;
      }
      plainSync[siteKey] = inner;
    }
    const payload: StoreData = {
      version: 1,
      sites: this.data.sites,
      preferences: this.data.preferences,
      syncState: plainSync,
    };
    const tmp = `${this.filePath}.${process.pid}.${crypto.randomBytes(4).toString('hex')}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(payload, null, 2), { encoding: 'utf8', mode: 0o600 });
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
    const safeSite = validateSafeKey(siteId);
    const found = Object.prototype.hasOwnProperty.call(this.data.syncState, safeSite)
      ? this.data.syncState[safeSite]
      : undefined;
    return { ...(found ?? {}) };
  }

  setFileSignature(siteId: string, relativePath: string, sig: FileSignature): void {
    const safeSite = validateSafeKey(siteId);
    const safeFile = validateSafeKey(relativePath);
    if (!Object.prototype.hasOwnProperty.call(this.data.syncState, safeSite)) {
      this.data.syncState[safeSite] = Object.create(null) as Record<string, FileSignature>;
    }
    this.data.syncState[safeSite][safeFile] = sig;
    this.save();
  }

  removeFileSignature(siteId: string, relativePath: string): void {
    if (this.data.syncState[siteId]?.[relativePath]) {
      delete this.data.syncState[siteId][relativePath];
      this.save();
    }
  }
}
