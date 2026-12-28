import { create } from 'zustand';
import { applyDocumentPreferences } from '../i18n';
import type {
  AppPreferences,
  ConnectionStatus,
  ConsoleLogEntry,
  DiffResult,
  FolderPair,
  LiveEditSession,
  SecurityStatus,
  SiteConfig,
  SyncPlanRequest,
  SyncScanResult,
  TransferJob,
  TransferTelemetry,
  TrustPromptRequest,
} from '../types/api';

const scanVersions = new Map<string, number>();

export type ActiveTab = 'overview' | 'sync' | 'explorer';

export interface ToastItem {
  id: string;
  level: 'info' | 'success' | 'warn' | 'error';
  message: string;
}

interface AppState {
  initialized: boolean;
  prefs: AppPreferences;
  securityStatus: SecurityStatus | null;
  sites: SiteConfig[];
  activeSiteId: string | null;
  activeTab: ActiveTab;
  sidebarOpen: boolean;
  dockOpen: boolean;
  dockTab: 'queue' | 'history' | 'snapshots' | 'console';
  connections: Record<string, ConnectionStatus>;
  scans: Record<string, SyncScanResult>;
  scanningSites: Record<string, boolean>;
  jobs: TransferJob[];
  telemetry: TransferTelemetry;
  consoleLogs: ConsoleLogEntry[];
  liveEdits: LiveEditSession[];
  watchBadgeCounts: Record<string, number>;
  toasts: ToastItem[];

  // Modals
  siteModalOpen: boolean;
  editingSite: SiteConfig | null;
  securityModalOpen: boolean;
  commandPaletteOpen: boolean;
  importModalOpen: boolean;
  diffModal: { open: boolean; loading: boolean; data: DiffResult | null; error?: string; relativePath?: string };
  trustPrompt: TrustPromptRequest | null;
  prodGuard: { open: boolean; req?: SyncPlanRequest; summary?: string };

  // Actions
  init: () => Promise<void>;
  refreshSites: () => Promise<void>;
  refreshSecurity: () => Promise<void>;
  setActiveSite: (id: string | null) => void;
  setActiveTab: (tab: ActiveTab) => void;
  toggleSidebar: () => void;
  setDock: (open: boolean, tab?: AppState['dockTab']) => void;
  toggleTheme: () => Promise<void>;
  toggleLanguage: () => Promise<void>;
  updatePrefs: (patch: Partial<AppPreferences>) => Promise<void>;
  scanSite: (siteId: string, connectIfNeeded?: boolean, pairIds?: string[]) => Promise<void>;
  saveFolderPairs: (siteId: string, pairs: FolderPair[]) => Promise<boolean>;
  connectSite: (siteId: string) => Promise<void>;
  disconnectSite: (siteId: string) => Promise<void>;
  openSiteModal: (site?: SiteConfig | null) => void;
  closeSiteModal: () => void;
  setSecurityModalOpen: (open: boolean) => void;
  setCommandPaletteOpen: (open: boolean) => void;
  setImportModalOpen: (open: boolean) => void;
  openDiff: (siteId: string, relativePath: string, compareWith?: 'remote' | 'git', pairId?: string) => Promise<void>;
  closeDiff: () => void;
  respondTrustPrompt: (accepted: boolean) => Promise<void>;
  requestProdGuard: (req: SyncPlanRequest, summary: string) => void;
  closeProdGuard: () => void;
  pushToast: (level: ToastItem['level'], message: string) => void;
  dismissToast: (id: string) => void;
  unlockApp: (passphrase: string) => Promise<boolean>;
  lockNow: () => Promise<void>;
}

const DEFAULT_TELEMETRY: TransferTelemetry = {
  activeSpeedBps: 0,
  speedHistory: Array(30).fill(0),
  queuedCount: 0,
  runningCount: 0,
  completedCount: 0,
  failedCount: 0,
};

const DEFAULT_PREFS: AppPreferences = {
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

export const useAppStore = create<AppState>((set, get) => ({
  initialized: false,
  prefs: DEFAULT_PREFS,
  securityStatus: null,
  sites: [],
  activeSiteId: null,
  activeTab: 'overview',
  sidebarOpen: true,
  dockOpen: false,
  dockTab: 'queue',
  connections: {},
  scans: {},
  scanningSites: {},
  jobs: [],
  telemetry: DEFAULT_TELEMETRY,
  consoleLogs: [],
  liveEdits: [],
  watchBadgeCounts: {},
  toasts: [],

  siteModalOpen: false,
  editingSite: null,
  securityModalOpen: false,
  commandPaletteOpen: false,
  importModalOpen: false,
  diffModal: { open: false, loading: false, data: null },
  trustPrompt: null,
  prodGuard: { open: false },

  async init() {
    if (get().initialized) return;
    const api = window.remoAPI;
    const prefs = await api.prefs.get();
    applyDocumentPreferences(prefs.language, prefs.theme);
    const securityStatus = await api.security.status();
    if (get().initialized) return;
    set({ prefs, securityStatus, dockOpen: prefs.showConsoleByDefault, initialized: true });

    // Subscribe to real-time main-process events
    api.on.connection((status) => {
      set((s) => ({ connections: { ...s.connections, [status.siteId]: status } }));
    });
    api.on.console((entry) => {
      set((s) => ({ consoleLogs: [...s.consoleLogs.slice(-249), entry] }));
    });
    api.on.queue(({ jobs, telemetry }) => {
      set({ jobs, telemetry });
    });
    api.on.trustPrompt((prompt) => {
      set({ trustPrompt: prompt });
    });
    api.on.liveEdit((sessions) => {
      set({ liveEdits: sessions });
    });
    api.on.watch((payload) => {
      set((s) => ({
        watchBadgeCounts: {
          ...s.watchBadgeCounts,
          [payload.siteId]: (s.watchBadgeCounts[payload.siteId] ?? 0) + payload.changedCount,
        },
      }));
      // Re-scan quietly when watched files change
      void get().scanSite(payload.siteId, false);
    });
    api.on.batchComplete((siteId) => {
      void get().scanSite(siteId, false);
      void get().refreshSites();
    });

    if (!securityStatus.isLocked) {
      await get().refreshSites();
      const [queueSnap, statuses, logs, liveEdits] = await Promise.all([
        api.queue.get(),
        api.conn.statuses(),
        api.console.list(),
        api.liveEdit.list(),
      ]);
      const connMap: Record<string, ConnectionStatus> = {};
      for (const st of statuses) connMap[st.siteId] = st;
      set({ liveEdits, jobs: queueSnap.jobs, telemetry: queueSnap.telemetry, connections: connMap, consoleLogs: logs });

      // Automatically scan configured sites locally (fast offline + Git summary!)
      for (const site of get().sites) {
        void get().scanSite(site.id, false);
      }
    }
  },

  async refreshSites() {
    const sites = await window.remoAPI.sites.list();
    set((s) => {
      const validActive = s.activeSiteId && sites.some((x) => x.id === s.activeSiteId)
        ? s.activeSiteId
        : sites[0]?.id ?? null;
      return { sites, activeSiteId: validActive, activeTab: validActive ? s.activeTab : "overview" };
    });
  },

  async refreshSecurity() {
    const securityStatus = await window.remoAPI.security.status();
    set({ securityStatus });
  },

  setActiveSite(id) {
    set({ activeSiteId: id });
    if (id) {
      set((s) => {
        const next = { ...s.watchBadgeCounts };
        delete next[id];
        return { watchBadgeCounts: next };
      });
      if (!get().scans[id]) {
        void get().scanSite(id, false);
      }
    }
  },

  setActiveTab: (tab) => set({ activeTab: tab }),
  toggleSidebar: () => set((s) => ({ sidebarOpen: !s.sidebarOpen })),
  setDock: (open, tab) => set((s) => ({ dockOpen: open, dockTab: tab ?? s.dockTab })),

  async toggleTheme() {
    const next = get().prefs.theme === 'dark' ? 'light' : 'dark';
    const updated = await window.remoAPI.prefs.update({ theme: next });
    applyDocumentPreferences(updated.language, updated.theme);
    set({ prefs: updated });
  },

  async toggleLanguage() {
    const next = get().prefs.language === 'fa' ? 'en' : 'fa';
    const updated = await window.remoAPI.prefs.update({ language: next });
    applyDocumentPreferences(updated.language, updated.theme);
    set({ prefs: updated });
  },

  async updatePrefs(patch) {
    const updated = await window.remoAPI.prefs.update(patch);
    applyDocumentPreferences(updated.language, updated.theme);
    set({ prefs: updated });
  },

  async scanSite(siteId, connectIfNeeded = false, pairIds) {
    const version = (scanVersions.get(siteId) ?? 0) + 1;
    scanVersions.set(siteId, version);
    set((s) => ({ scanningSites: { ...s.scanningSites, [siteId]: true } }));
    try {
      const result = await window.remoAPI.sync.scan(siteId, connectIfNeeded, pairIds);
      if (scanVersions.get(siteId) !== version) return;
      set((s) => ({ scans: { ...s.scans, [siteId]: result } }));
      const errors = result.pairSummaries.filter(p => p.error);
      if (errors.length) get().pushToast('warn', errors.map(p => `${p.label}: ${p.error}`).join(' · '));
      if (result.remoteError && connectIfNeeded) {
        get().pushToast('warn', result.remoteError);
      }
    } catch (err) {
      if (scanVersions.get(siteId) !== version) return;
      set(s => {
        const scans = { ...s.scans };
        delete scans[siteId];
        return { scans };
      });
      get().pushToast('error', err instanceof Error ? err.message : String(err));
    } finally {
      if (scanVersions.get(siteId) !== version) return;
      set((s) => ({ scanningSites: { ...s.scanningSites, [siteId]: false } }));
    }
  },

  async saveFolderPairs(siteId, pairs) {
    try {
      const updated = await window.remoAPI.sites.savePairs(siteId, pairs);
      set((s) => ({
        sites: s.sites.map((x) => (x.id === siteId ? updated : x)),
      }));
      get().pushToast(
        'success',
        get().prefs.language === 'fa'
          ? 'جفت‌های پوشه ذخیره شدند.'
          : 'Folder pairs saved.',
      );
      return true;
    } catch (err) {
      get().pushToast('error', err instanceof Error ? err.message : String(err));
      return false;
    }
  },

  async connectSite(siteId) {
    try {
      const st = await window.remoAPI.conn.connect(siteId);
      set((s) => ({ connections: { ...s.connections, [siteId]: st } }));
      const site = get().sites.find((x) => x.id === siteId);
      const hasPairs = Boolean(site?.folderPairs && site.folderPairs.length > 0);
      get().pushToast(
        'success',
        get().prefs.language === 'fa'
          ? hasPairs
            ? `متصل شد به ${st.host} — در حال بررسی پوشه‌های انتخاب‌شده…`
            : `متصل شد به ${st.host} — حالا پوشه‌هایی که می‌خواهی سینک شوند را انتخاب کن.`
          : hasPairs
            ? `Connected to ${st.host} — scanning selected folder pairs…`
            : `Connected to ${st.host} — pick which folders to sync.`,
      );
      if (hasPairs) {
        await get().scanSite(siteId, false);
      }
    } catch (err) {
      get().pushToast('error', err instanceof Error ? err.message : String(err));
    }
  },

  async disconnectSite(siteId) {
    await window.remoAPI.conn.disconnect(siteId);
    get().pushToast('info', get().prefs.language === 'fa' ? 'اتصال قطع شد' : 'Disconnected');
  },

  openSiteModal: (site = null) => set({ siteModalOpen: true, editingSite: site ?? null }),
  closeSiteModal: () => set({ siteModalOpen: false, editingSite: null }),
  setSecurityModalOpen: (open) => set({ securityModalOpen: open }),
  setCommandPaletteOpen: (open) => set({ commandPaletteOpen: open }),
  setImportModalOpen: (open) => set({ importModalOpen: open }),

  async openDiff(siteId, relativePath, compareWith = 'remote', pairId) {
    set({ diffModal: { open: true, loading: true, data: null, relativePath } });
    try {
      const data = await window.remoAPI.diff.compare(siteId, relativePath, compareWith, pairId);
      set({ diffModal: { open: true, loading: false, data, relativePath } });
    } catch (err) {
      set({
        diffModal: {
          open: true,
          loading: false,
          data: null,
          relativePath,
          error: err instanceof Error ? err.message : String(err),
        },
      });
    }
  },

  closeDiff: () => set({ diffModal: { open: false, loading: false, data: null } }),

  async respondTrustPrompt(accepted) {
    const prompt = get().trustPrompt;
    if (!prompt) return;
    set({ trustPrompt: null });
    await window.remoAPI.security.trustRespond(prompt.requestId, accepted);
  },

  requestProdGuard: (req, summary) => set({ prodGuard: { open: true, req, summary } }),
  closeProdGuard: () => set({ prodGuard: { open: false } }),

  pushToast(level, message) {
    const id = `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    set((s) => ({ toasts: [...s.toasts.slice(-3), { id, level, message }] }));
    setTimeout(() => get().dismissToast(id), 4500);
  },

  dismissToast: (id) => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })),

  async unlockApp(passphrase) {
    const ok = await window.remoAPI.security.unlock(passphrase);
    if (ok) {
      await get().refreshSecurity();
      await get().refreshSites();
      for (const site of get().sites) void get().scanSite(site.id, false);
    }
    return ok;
  },

  async lockNow() {
    await window.remoAPI.security.lockNow();
    await get().refreshSecurity();
  },
}));
