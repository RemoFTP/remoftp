import { contextBridge, ipcRenderer } from 'electron';
import type {
  AppPreferences,
  ConnectionStatus,
  ConsoleLogEntry,
  DiffResult,
  FileZillaImportCandidate,
  LiveEditSession,
  LocalEntry,
  RemoteEntry,
  SecurityStatus,
  SiteConfig,
  SiteInput,
  SnapshotRecord,
  SyncPlanRequest,
  SyncPlanResult,
  SyncScanResult,
  TestConnectionResult,
  TransferJob,
  TransferTelemetry,
  TrustEntry,
  TrustPromptRequest,
  WatchEventPayload,
  AuditEntry,
} from './types';

function subscribe<T>(channel: string, cb: (payload: T) => void): () => void {
  const listener = (_e: Electron.IpcRendererEvent, data: T) => cb(data);
  ipcRenderer.on(channel, listener);
  return () => ipcRenderer.removeListener(channel, listener);
}

const api = {
  window: {
    minimize: () => ipcRenderer.invoke('window:minimize') as Promise<void>,
    maximize: () => ipcRenderer.invoke('window:maximize') as Promise<boolean>,
    close: () => ipcRenderer.invoke('window:close') as Promise<void>,
    isMaximized: () => ipcRenderer.invoke('window:isMaximized') as Promise<boolean>,
  },
  prefs: {
    get: () => ipcRenderer.invoke('prefs:get') as Promise<AppPreferences>,
    update: (patch: Partial<AppPreferences>) => ipcRenderer.invoke('prefs:update', patch) as Promise<AppPreferences>,
  },
  dialogs: {
    pickFolder: () => ipcRenderer.invoke('dialog:pickFolder') as Promise<string | null>,
    pickKeyFile: () => ipcRenderer.invoke('dialog:pickKeyFile') as Promise<string | null>,
    pickFileZillaXml: () => ipcRenderer.invoke('dialog:pickFileZillaXml') as Promise<string | null>,
  },
  sites: {
    list: () => ipcRenderer.invoke('sites:list') as Promise<SiteConfig[]>,
    save: (input: SiteInput) => ipcRenderer.invoke('sites:save', input) as Promise<SiteConfig>,
    savePairs: (siteId: string, pairs: SiteConfig['folderPairs']) =>
      ipcRenderer.invoke('sites:savePairs', siteId, pairs) as Promise<SiteConfig>,
    delete: (id: string) => ipcRenderer.invoke('sites:delete', id) as Promise<boolean>,
  },
  conn: {
    statuses: () => ipcRenderer.invoke('conn:statuses') as Promise<ConnectionStatus[]>,
    connect: (siteId: string) => ipcRenderer.invoke('conn:connect', siteId) as Promise<ConnectionStatus>,
    disconnect: (siteId: string) => ipcRenderer.invoke('conn:disconnect', siteId) as Promise<boolean>,
    test: (input: SiteInput) => ipcRenderer.invoke('conn:test', input) as Promise<TestConnectionResult>,
  },
  local: {
    list: (siteId: string, relDir?: string) => ipcRenderer.invoke('local:list', siteId, relDir) as Promise<LocalEntry[]>,
    openInExplorer: (siteId: string, relPath?: string) => ipcRenderer.invoke('local:openInExplorer', siteId, relPath) as Promise<boolean>,
    mkdir: (siteId: string, relDir: string) => ipcRenderer.invoke('local:mkdir', siteId, relDir) as Promise<boolean>,
    delete: (siteId: string, relPath: string) => ipcRenderer.invoke('local:delete', siteId, relPath) as Promise<boolean>,
  },
  remote: {
    list: (siteId: string, remotePath?: string) => ipcRenderer.invoke('remote:list', siteId, remotePath) as Promise<RemoteEntry[]>,
    mkdir: (siteId: string, remotePath: string) => ipcRenderer.invoke('remote:mkdir', siteId, remotePath) as Promise<boolean>,
    delete: (siteId: string, remotePath: string, isDir: boolean) => ipcRenderer.invoke('remote:delete', siteId, remotePath, isDir) as Promise<boolean>,
    rename: (siteId: string, fromPath: string, toPath: string) => ipcRenderer.invoke('remote:rename', siteId, fromPath, toPath) as Promise<boolean>,
    chmod: (siteId: string, remotePath: string, octal: string) => ipcRenderer.invoke('remote:chmod', siteId, remotePath, octal) as Promise<boolean>,
  },
  sync: {
    scan: (siteId: string, connectIfNeeded?: boolean, pairIds?: string[]) =>
      ipcRenderer.invoke('sync:scan', siteId, connectIfNeeded, pairIds) as Promise<SyncScanResult>,
    plan: (req: SyncPlanRequest) => ipcRenderer.invoke('sync:plan', req) as Promise<SyncPlanResult>,
    execute: (req: SyncPlanRequest) => ipcRenderer.invoke('sync:execute', req) as Promise<{ plan: SyncPlanResult; queuedCount: number }>,
    markDeployed: (siteId: string, commitSha: string) => ipcRenderer.invoke('sync:markDeployed', siteId, commitSha) as Promise<SiteConfig | null>,
  },
  diff: {
    compare: (siteId: string, relativePath: string, compareWith?: 'remote' | 'git', pairId?: string) =>
      ipcRenderer.invoke('diff:compare', siteId, relativePath, compareWith, pairId) as Promise<DiffResult>,
  },
  queue: {
    get: () => ipcRenderer.invoke('queue:get') as Promise<{ jobs: TransferJob[]; telemetry: TransferTelemetry }>,
    enqueue: (
      items: Array<{
        siteId: string;
        pairId?: string;
        pairLabel?: string;
        direction: 'upload' | 'download';
        relativePath: string;
        targetRelativePath?: string;
      }>,
      confirmProd = false,
    ) => ipcRenderer.invoke('queue:enqueue', items, confirmProd) as Promise<TransferJob[]>,
    pause: () => ipcRenderer.invoke('queue:pause') as Promise<boolean>,
    resume: () => ipcRenderer.invoke('queue:resume') as Promise<boolean>,
    cancel: (jobId: string) => ipcRenderer.invoke('queue:cancel', jobId) as Promise<boolean>,
    retry: () => ipcRenderer.invoke('queue:retry') as Promise<boolean>,
    clear: () => ipcRenderer.invoke('queue:clear') as Promise<boolean>,
  },
  liveEdit: {
    list: () => ipcRenderer.invoke('liveEdit:list') as Promise<LiveEditSession[]>,
    open: (siteId: string, relativePath: string, pairId?: string) =>
      ipcRenderer.invoke('liveEdit:open', siteId, relativePath, pairId) as Promise<LiveEditSession>,
    close: (id: string) => ipcRenderer.invoke('liveEdit:close', id) as Promise<boolean>,
  },
  snapshots: {
    list: (siteId?: string) => ipcRenderer.invoke('snapshots:list', siteId) as Promise<SnapshotRecord[]>,
    restore: (snapshotId: string) => ipcRenderer.invoke('snapshots:restore', snapshotId) as Promise<boolean>,
  },
  importer: {
    scanFileZilla: (customPath?: string) => ipcRenderer.invoke('import:filezillaScan', customPath) as Promise<FileZillaImportCandidate[]>,
    commitFileZilla: (selectedKeys: string[], customPath?: string) => ipcRenderer.invoke('import:filezillaCommit', selectedKeys, customPath) as Promise<SiteConfig[]>,
  },
  console: {
    list: (siteId?: string) => ipcRenderer.invoke('console:list', siteId) as Promise<ConsoleLogEntry[]>,
  },
  security: {
    status: () => ipcRenderer.invoke('security:status') as Promise<SecurityStatus>,
    trustList: () => ipcRenderer.invoke('security:trustList') as Promise<TrustEntry[]>,
    trustRevoke: (key: string) => ipcRenderer.invoke('security:trustRevoke', key) as Promise<boolean>,
    trustRespond: (requestId: string, accepted: boolean) => ipcRenderer.invoke('security:trustRespond', requestId, accepted) as Promise<boolean>,
    auditList: () => ipcRenderer.invoke('security:auditList') as Promise<AuditEntry[]>,
    auditExport: () => ipcRenderer.invoke('security:auditExport') as Promise<boolean>,
    auditClear: () => ipcRenderer.invoke('security:auditClear') as Promise<boolean>,
    lockSet: (passphrase: string) => ipcRenderer.invoke('security:lockSet', passphrase) as Promise<boolean>,
    lockDisable: (currentPassphrase: string) => ipcRenderer.invoke('security:lockDisable', currentPassphrase) as Promise<boolean>,
    lockNow: () => ipcRenderer.invoke('security:lockNow') as Promise<boolean>,
    unlock: (passphrase: string) => ipcRenderer.invoke('security:unlock', passphrase) as Promise<boolean>,
  },
  on: {
    console: (cb: (entry: ConsoleLogEntry) => void) => subscribe('event:console', cb),
    connection: (cb: (status: ConnectionStatus) => void) => subscribe('event:connection', cb),
    queue: (cb: (payload: { jobs: TransferJob[]; telemetry: TransferTelemetry }) => void) => subscribe('event:queue', cb),
    watch: (cb: (payload: WatchEventPayload) => void) => subscribe('event:watch', cb),
    trustPrompt: (cb: (prompt: TrustPromptRequest) => void) => subscribe('event:trustPrompt', cb),
    liveEdit: (cb: (sessions: LiveEditSession[]) => void) => subscribe('event:liveEdit', cb),
    audit: (cb: (entry: AuditEntry) => void) => subscribe('event:audit', cb),
    batchComplete: (cb: (siteId: string) => void) => subscribe('event:batchComplete', cb),
  },
};

contextBridge.exposeInMainWorld('remoAPI', api);

export type RemoAPI = typeof api;
