import crypto from 'node:crypto';
import type { AuditLog } from '../security/auditLog';
import type { SecretVault } from '../security/vault';
import type { TrustStore } from '../security/trustStore';
import { redactSensitiveText } from '../security/validator';
import type { ConnectionStatus, ConsoleLogEntry, SiteConfig, TestConnectionResult } from '../types';
import { BasicFtpAdapter } from './basicFtpAdapter';
import type { ConfigStore } from './configStore';
import type { IRemoteClient, RemoteCredentials } from './ftpClient';
import { SftpAdapter } from './sftpAdapter';

export class PoolManager {
  private readonly connecting = new Map<string, Promise<ConnectionStatus>>();
  private readonly clients = new Map<string, IRemoteClient>();
  private readonly statuses = new Map<string, ConnectionStatus>();
  private readonly siteLocks = new Map<string, Promise<void>>();
  private readonly consoleBuffer: ConsoleLogEntry[] = [];
  private onConsole?: (entry: ConsoleLogEntry) => void;
  private onStatus?: (status: ConnectionStatus) => void;

  constructor(
    private readonly configStore: ConfigStore,
    private readonly vault: SecretVault,
    private readonly trustStore: TrustStore,
    private readonly auditLog: AuditLog,
  ) {}

  setListeners(
    onConsole: (entry: ConsoleLogEntry) => void,
    onStatus: (status: ConnectionStatus) => void,
  ): void {
    this.onConsole = onConsole;
    this.onStatus = onStatus;
  }

  private pushLog(siteId: string, direction: ConsoleLogEntry['direction'], text: string): void {
    const entry: ConsoleLogEntry = {
      id: crypto.randomUUID(),
      timestamp: new Date().toISOString(),
      siteId,
      direction,
      text: redactSensitiveText(text),
    };
    this.consoleBuffer.push(entry);
    if (this.consoleBuffer.length > 300) {
      this.consoleBuffer.shift();
    }
    this.onConsole?.(entry);
  }

  getConsoleLogs(siteId?: string): ConsoleLogEntry[] {
    return siteId ? this.consoleBuffer.filter((e) => e.siteId === siteId) : [...this.consoleBuffer];
  }

  /**
   * Serializes operations on single-channel protocols (FTP/FTPS via basic-ftp)
   * so concurrent queue/diff/explorer calls cannot corrupt the control socket.
   */
  async runWithClient<T>(siteId: string, fn: (client: IRemoteClient) => Promise<T>): Promise<T> {
    const site = this.configStore.getSite(siteId);
    if (!site) throw new Error('Site not found');
    const client = this.getConnectedClient(siteId);
    if (!client) throw new Error('Not connected');
    if (site.protocol === 'sftp') {
      return fn(client);
    }
    const prev = this.siteLocks.get(siteId) ?? Promise.resolve();
    let release!: () => void;
    const next = new Promise<void>((res) => {
      release = res;
    });
    const chained = prev.then(() => next);
    this.siteLocks.set(siteId, chained);
    await prev;
    try {
      const fresh = this.getConnectedClient(siteId);
      if (!fresh) throw new Error('Not connected');
      return await fn(fresh);
    } finally {
      release();
      if (this.siteLocks.get(siteId) === chained) {
        this.siteLocks.delete(siteId);
      }
    }
  }

  private getCredentials(site: SiteConfig, override?: RemoteCredentials, allowVault = true): RemoteCredentials {
    return {
      password: override?.password ?? (allowVault ? this.vault.getSecret(`site:${site.id}:password`) : undefined),
      passphrase: override?.passphrase ?? (allowVault ? this.vault.getSecret(`site:${site.id}:passphrase`) : undefined),
    };
  }

  private createAdapter(site: SiteConfig): IRemoteClient {
    const logger = (dir: 'cmd' | 'res' | 'info' | 'err', text: string) => this.pushLog(site.id, dir, text);
    if (site.protocol === 'sftp') {
      return new SftpAdapter(this.trustStore, logger);
    }
    return new BasicFtpAdapter(site.protocol, this.trustStore, logger);
  }

  getStatus(siteId: string): ConnectionStatus | undefined {
    return this.statuses.get(siteId);
  }

  listStatuses(): ConnectionStatus[] {
    return Array.from(this.statuses.values());
  }

  getConnectedClient(siteId: string): IRemoteClient | undefined {
    const client = this.clients.get(siteId);
    if (client && client.isConnected()) return client;
    return undefined;
  }

  connect(siteId: string): Promise<ConnectionStatus> {
    const current = this.connecting.get(siteId);
    if (current) return current;
    const pending = this.openConnection(siteId).finally(() => this.connecting.delete(siteId));
    this.connecting.set(siteId, pending);
    return pending;
  }

  private async openConnection(siteId: string): Promise<ConnectionStatus> {
    const site = this.configStore.getSite(siteId);
    if (!site) throw new Error('Site not found');

    const existing = this.clients.get(siteId);
    if (existing && existing.isConnected()) {
      return this.statuses.get(siteId)!;
    }

    await this.closeClient(siteId);
    const adapter = this.createAdapter(site);
    const creds = this.getCredentials(site);

    try {
      this.pushLog(siteId, 'info', `Connecting (${site.protocol.toUpperCase()}) → ${site.host}:${site.port}`);
      const res = await adapter.connect(site, creds);
      this.clients.set(siteId, adapter);
      this.configStore.patchSite(siteId, { clockOffsetSeconds: res.clockOffsetSeconds });
      this.configStore.touchRecentSite(siteId);

      const status: ConnectionStatus = {
        siteId,
        connected: true,
        protocol: site.protocol,
        host: site.host,
        clockOffsetSeconds: res.clockOffsetSeconds,
        serverBanner: res.banner,
      };
      this.statuses.set(siteId, status);
      this.onStatus?.(status);
      this.auditLog.record('info', 'connect', `Connected to ${site.name} (${site.protocol})`, siteId);
      return status;
    } catch (err) {
      const msg = redactSensitiveText(err instanceof Error ? err.message : String(err));
      const status: ConnectionStatus = {
        siteId,
        connected: false,
        protocol: site.protocol,
        host: site.host,
        clockOffsetSeconds: site.clockOffsetSeconds,
        error: msg,
      };
      this.statuses.set(siteId, status);
      this.onStatus?.(status);
      this.pushLog(siteId, 'err', msg);
      this.auditLog.record('error', 'connect', `Connection failed for ${site.name}: ${msg}`, siteId);
      throw new Error(msg);
    }
  }

  async testConnection(site: SiteConfig, creds?: RemoteCredentials): Promise<TestConnectionResult> {
    const adapter = this.createAdapter(site);
    const start = Date.now();
    try {
      // Prevent credential exfiltration if user edits host/port/protocol/username before clicking Test
      const existing = site.id && site.id !== 'temp_test' ? this.configStore.getSite(site.id) : undefined;
      const targetMatchesSaved = Boolean(
        existing &&
          existing.host.toLowerCase() === site.host.toLowerCase() &&
          existing.port === site.port &&
          existing.protocol === site.protocol &&
          existing.username === site.username,
      );
      const resolvedCreds = this.getCredentials(site, creds, targetMatchesSaved);
      const res = await adapter.connect(site, resolvedCreds);
      await adapter.list(site.remoteRoot);
      const latencyMs = Date.now() - start;
      await adapter.disconnect();
      return {
        ok: true,
        latencyMs,
        banner: res.banner,
        tlsProtocol: res.tlsProtocol,
        clockOffsetSeconds: res.clockOffsetSeconds,
      };
    } catch (err) {
      await adapter.disconnect();
      return {
        ok: false,
        latencyMs: Date.now() - start,
        error: redactSensitiveText(err instanceof Error ? err.message : String(err)),
      };
    }
  }

  async disconnect(siteId: string): Promise<void> {
    await this.connecting.get(siteId)?.catch(() => undefined);
    await this.closeClient(siteId);
  }

  private async closeClient(siteId: string): Promise<void> {
    const client = this.clients.get(siteId);
    if (client) {
      await client.disconnect();
      this.clients.delete(siteId);
    }
    const prev = this.statuses.get(siteId);
    if (prev && prev.connected) {
      const next: ConnectionStatus = { ...prev, connected: false };
      this.statuses.set(siteId, next);
      this.onStatus?.(next);
    }
  }

  async disconnectAll(): Promise<void> {
    const ids = Array.from(this.clients.keys());
    await Promise.all(ids.map((id) => this.disconnect(id)));
  }
}
