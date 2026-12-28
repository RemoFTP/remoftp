import type { Protocol, RemoteEntry, SiteConfig } from '../types';

export interface RemoteLogFn {
  (direction: 'cmd' | 'res' | 'info' | 'err', text: string): void;
}

export interface RemoteCredentials {
  password?: string;
  passphrase?: string;
}

export interface TransferProgressFn {
  (bytesTransferred: number): void;
}

export interface RemoteConnectResult {
  banner?: string;
  tlsProtocol?: string;
  clockOffsetSeconds: number;
}

export interface IRemoteClient {
  readonly protocol: Protocol;
  connect(site: SiteConfig, creds: RemoteCredentials): Promise<RemoteConnectResult>;
  disconnect(): Promise<void>;
  isConnected(): boolean;
  list(remotePath: string): Promise<RemoteEntry[]>;
  listRecursive(remoteRoot: string, maxDepth?: number): Promise<RemoteEntry[]>;
  stat(remotePath: string): Promise<RemoteEntry | null>;
  ensureDir(remoteDir: string): Promise<void>;
  uploadFile(localPath: string, remotePath: string, onProgress?: TransferProgressFn): Promise<void>;
  downloadFile(remotePath: string, localPath: string, onProgress?: TransferProgressFn): Promise<void>;
  readBuffer(remotePath: string, maxBytes?: number): Promise<Buffer>;
  writeBuffer(remotePath: string, data: Buffer): Promise<void>;
  deleteFile(remotePath: string): Promise<void>;
  deleteDir(remotePath: string): Promise<void>;
  rename(fromPath: string, toPath: string): Promise<void>;
  chmod(remotePath: string, octal: string): Promise<void>;
  detectClockOffset(remoteRoot: string): Promise<number>;
}
