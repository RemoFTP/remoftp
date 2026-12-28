export type {
  Protocol,
  AuthMethod,
  EnvironmentTag,
  ConflictPolicy,
  SyncMode,
  Language,
  ThemeMode,
  SiteConfig,
  SiteInput,
  FolderPair,
  PairScanSummary,
  AppPreferences,
  RemoteEntry,
  LocalEntry,
  GitFileState,
  GitStatusReport,
  SyncItemStatus,
  SyncAction,
  SyncItem,
  FolderSummary,
  SyncScanResult,
  SyncPlanRequest,
  SyncPlanItem,
  SyncPlanResult,
  TransferJob,
  TransferTelemetry,
  DiffResult,
  TrustEntry,
  TrustPromptRequest,
  AuditEntry,
  ConsoleLogEntry,
  SnapshotRecord,
  FileZillaImportCandidate,
  SecurityStatus,
  ConnectionStatus,
  TestConnectionResult,
  WatchEventPayload,
  LiveEditSession,
} from '../../electron/types';

import type { RemoAPI } from '../../electron/preload';

declare global {
  interface Window {
    remoAPI: RemoAPI;
  }
}
