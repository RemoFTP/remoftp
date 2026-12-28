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
  private readonly clients = new Map<string, IRemoteClient>();
  private readonly statuses = new Map<string, ConnectionStatus>();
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

  private getCredentials(site: SiteConfig, override?: RemoteCredentials): RemoteCredentials {
    return {
      password: override?.password ?? this.vault.getSecret(`site:${site.id}:password`),
      passphrase: override?.passphrase ?? this.vault.getSecret(`site:${site.id}:passphrase`),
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

  async connect(siteId: string): Promise<ConnectionStatus> {
    const site = this.configStore.getSite(siteId);
    if (!site) throw new Error('Site not found');

    const existing = this.clients.get(siteId);
    if (existing && existing.isConnected()) {
      return this.statuses.get(siteId)!;
    }

    await this.disconnect(siteId);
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
      const resolvedCreds = this.getCredentials(site, creds);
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
