export type Protocol = 'ftp' | 'ftps-explicit' | 'ftps-implicit' | 'sftp';
export type AuthMethod = 'password' | 'ssh-key' | 'ssh-agent';
export type EnvironmentTag = 'dev' | 'staging' | 'prod';
export type ConflictPolicy =
  | 'newer'
  | 'older'
  | 'size-diff'
  | 'overwrite'
  | 'skip'
  | 'rename'
  | 'ask';
export type SyncMode = 'push' | 'pull' | 'committed' | 'mirror' | 'two-way';
export type Language = 'en' | 'fa';
export type ThemeMode = 'dark' | 'light';

export interface FolderPair {
  id: string;
  label: string;
  localPath: string;
  remotePath: string;
  enabled: boolean;
  lastSyncedAt?: string;
}

export interface SiteConfig {
  id: string;
  name: string;
  group: string;
  protocol: Protocol;
  host: string;
  port: number;
  username: string;
  authMethod: AuthMethod;
  privateKeyPath?: string;
  localRoot: string;
  remoteRoot: string;
  folderPairs: FolderPair[];
  environment: EnvironmentTag;
  defaultConflictPolicy: ConflictPolicy;
  autoWatch: boolean;
  respectGitignore: boolean;
  customIgnores: string[];
  protectSensitive: boolean;
  passiveMode: boolean;
  strictTls: boolean;
  clockOffsetSeconds: number;
  autoDetectClockOffset: boolean;
  lastDeployedCommit?: string;
  lastSyncedAt?: string;
  maxConnections: number;
  encoding: 'utf8' | 'latin1';
  backupBeforeOverwrite: boolean;
  notes?: string;
  createdAt: string;
  updatedAt: string;
  hasPassword?: boolean;
  hasPassphrase?: boolean;
}

export interface SiteInput extends Omit<SiteConfig, 'id' | 'createdAt' | 'updatedAt' | 'hasPassword' | 'hasPassphrase'> {
  id?: string;
  password?: string;
  clearPassword?: boolean;
  passphrase?: string;
  clearPassphrase?: boolean;
}

export interface AppPreferences {
  language: Language;
  theme: ThemeMode;
  autoLockMinutes: number;
  defaultConflictPolicy: ConflictPolicy;
  maxConcurrentTransfers: number;
  editorCommand: string;
  minimizeToTray: boolean;
  notifyOnChanges: boolean;
  showConsoleByDefault: boolean;
  protectSensitiveByDefault: boolean;
  backupBeforeOverwrite: boolean;
  speedLimitKBps: number;
  recentSiteIds: string[];
}

export interface RemoteEntry {
  name: string;
  path: string;
  type: 'file' | 'dir' | 'symlink';
  size: number;
  modifiedAt: number; // epoch ms
  permissions?: string; // e.g. "0644"
  rawPermissions?: string;
}

export interface LocalEntry {
  name: string;
  path: string; // absolute path
  relativePath: string; // posix relative path from localRoot
  type: 'file' | 'dir';
  size: number;
  modifiedAt: number; // epoch ms
  ignored?: boolean;
  sensitive?: boolean;
}

export type GitFileState =
  | 'committed-unsynced'
  | 'modified'
  | 'staged'
  | 'untracked'
  | 'deleted'
  | 'clean';

export interface GitStatusReport {
  isRepo: boolean;
  repoRoot?: string;
  branch?: string;
  headCommit?: string;
  headShort?: string;
  headMessage?: string;
  lastDeployedCommit?: string;
  commitsBehindDeploy: number;
  committedUnsynced: string[];
  modified: string[];
  staged: string[];
  untracked: string[];
  deleted: string[];
  fileStates: Record<string, GitFileState>;
}

export type SyncItemStatus =
  | 'local-new'
  | 'local-modified'
  | 'committed-unsynced'
  | 'remote-new'
  | 'remote-modified'
  | 'conflict'
  | 'local-deleted'
  | 'remote-deleted'
  | 'synced';

export type SyncAction = 'upload' | 'download' | 'delete-remote' | 'delete-local' | 'skip' | 'rename-upload' | 'ask';

export interface SyncItem {
  pairId?: string;
  pairLabel?: string;
  relativePath: string;
  folder: string;
  status: SyncItemStatus;
  gitState?: GitFileState;
  sensitive?: boolean;
  localSize?: number;
  localMtime?: number;
  localHash?: string;
  remoteSize?: number;
  remoteMtime?: number; // adjusted for clockOffset
  recommendedAction: SyncAction;
  reason: string;
}

export interface PairScanSummary {
  pairId: string;
  label: string;
  localPath: string;
  remotePath: string;
  enabled: boolean;
  scanned: boolean;
  error?: string;
  localExists: boolean;
  totalChanged: number;
  committedUnsynced: number;
  localModified: number;
  localNew: number;
  remoteChanged: number;
  conflicts: number;
  deleted: number;
  sensitiveBlocked: number;
  lastSyncedAt?: string;
}

export interface FolderSummary {
  folder: string;
  totalChanged: number;
  committedUnsynced: number;
  localModified: number;
  localNew: number;
  remoteChanged: number;
  conflicts: number;
  deleted: number;
}

export interface SyncScanResult {
  siteId: string;
  scannedAt: string;
  remoteConnected: boolean;
  remoteError?: string;
  needsPairSelection?: boolean;
  scannedPairsOnly?: boolean;
  clockOffsetSeconds: number;
  git: GitStatusReport;
  items: SyncItem[];
  folders: FolderSummary[];
  pairSummaries: PairScanSummary[];
  counts: {
    totalChanged: number;
    committedUnsynced: number;
    localModified: number;
    localNew: number;
    remoteChanged: number;
    conflicts: number;
    deleted: number;
    sensitiveBlocked: number;
  };
}

export interface SyncPlanRequest {
  scannedAt?: string;
  confirmDeletes?: boolean;
  siteId: string;
  mode: SyncMode;
  policy: ConflictPolicy;
  pairIds?: string[];
  selectedPaths?: string[];
  dryRun?: boolean;
  includeSensitive?: boolean;
  updateDeployedCommit?: boolean;
  confirmProd?: boolean;
}

export interface SyncPlanItem {
  pairId?: string;
  pairLabel?: string;
  relativePath: string;
  action: SyncAction;
  status: SyncItemStatus;
  localSize?: number;
  remoteSize?: number;
  remoteMtime?: number;
  localMtime?: number;
  reason: string;
  sensitive?: boolean;
  targetName?: string;
}

export interface SyncPlanResult {
  siteId: string;
  mode: SyncMode;
  policy: ConflictPolicy;
  dryRun: boolean;
  items: SyncPlanItem[];
  stats: {
    uploads: number;
    downloads: number;
    deletes: number;
    skips: number;
    renames: number;
    conflicts: number;
  };
}

export interface TransferJob {
  id: string;
  siteId: string;
  siteName: string;
  pairId?: string;
  pairLabel?: string;
  direction: 'upload' | 'download' | 'delete-remote' | 'delete-local';
  relativePath: string;
  localPath: string;
  remotePath: string;
  totalBytes: number;
  transferredBytes: number;
  speedBps: number;
  status: 'queued' | 'running' | 'paused' | 'completed' | 'failed' | 'cancelled';
  error?: string;
  priority: number; // lower = higher priority
  attempts: number;
  createdAt: string;
  completedAt?: string;
}

export interface TransferTelemetry {
  paused?: boolean;
  activeSpeedBps: number;
  speedHistory: number[];
  queuedCount: number;
  runningCount: number;
  completedCount: number;
  failedCount: number;
}

export interface DiffResult {
  relativePath: string;
  leftLabel: string;
  rightLabel: string;
  isBinary: boolean;
  tooLarge: boolean;
  lines: Array<{
    type: 'same' | 'add' | 'remove';
    leftLine?: number;
    rightLine?: number;
    content: string;
  }>;
  stats: { added: number; removed: number };
}

export interface TrustEntry {
  key: string; // e.g. "ftps:example.com:21" or "sftp:example.com:22"
  protocol: 'ftps' | 'sftp';
  host: string;
  port: number;
  fingerprint: string; // SHA-256 hex/base64
  subject?: string;
  issuer?: string;
  validTo?: string;
  firstSeen: string;
  lastSeen: string;
}

export interface TrustPromptRequest {
  requestId: string;
  protocol: 'ftps' | 'sftp';
  host: string;
  port: number;
  reason: 'unknown' | 'mismatch';
  fingerprint: string;
  previousFingerprint?: string;
  subject?: string;
  issuer?: string;
  validTo?: string;
}

export interface AuditEntry {
  id: string;
  timestamp: string;
  level: 'info' | 'warn' | 'security' | 'error';
  category: string;
  siteId?: string;
  message: string;
}

export interface ConsoleLogEntry {
  id: string;
  timestamp: string;
  siteId: string;
  direction: 'cmd' | 'res' | 'info' | 'err';
  text: string;
}

export interface SnapshotRecord {
  id: string;
  siteId: string;
  pairId?: string;
  remotePath?: string;
  relativePath: string;
  action: 'overwrite' | 'delete-remote';
  size: number;
  createdAt: string;
  backupFile: string;
}

export interface FileZillaImportCandidate {
  name: string;
  group: string;
  protocol: Protocol;
  host: string;
  port: number;
  username: string;
  remoteRoot: string;
  localRoot: string;
  hasPassword: boolean;
  selected?: boolean;
}

export interface SecurityStatus {
  vaultAvailable: boolean;
  vaultBackend: string;
  masterLockEnabled: boolean;
  isLocked: boolean;
  trustedCount: number;
  storedSecretsCount: number;
  sandboxEnabled: boolean;
  contextIsolation: boolean;
  cspActive: boolean;
  telemetryEnabled: false;
}

export interface ConnectionStatus {
  siteId: string;
  connected: boolean;
  protocol: Protocol;
  host: string;
  clockOffsetSeconds: number;
  serverBanner?: string;
  error?: string;
}

export interface TestConnectionResult {
  ok: boolean;
  latencyMs: number;
  banner?: string;
  clockOffsetSeconds?: number;
  error?: string;
  tlsProtocol?: string;
}

export interface WatchEventPayload {
  siteId: string;
  changedCount: number;
  lastPath: string;
}

export interface LiveEditSession {
  id: string;
  siteId: string;
  relativePath: string;
  tempPath: string;
  lastUploadedAt?: string;
  status: 'watching' | 'uploading' | 'error';
  error?: string;
}
