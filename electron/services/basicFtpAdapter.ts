import fs from 'node:fs';
import path from 'node:path';
import { Writable, Readable } from 'node:stream';
import tls from 'node:tls';
import * as ftp from 'basic-ftp';
import { TrustStore, computeSha256Fingerprint } from '../security/trustStore';
import { joinRemotePath, redactSensitiveText, sanitizeRemotePath } from '../security/validator';
import type { Protocol, RemoteEntry, SiteConfig } from '../types';
import type { IRemoteClient, RemoteConnectResult, RemoteCredentials, RemoteLogFn, TransferProgressFn } from './ftpClient';

function cnToString(cn: string | string[] | undefined): string | undefined {
  if (Array.isArray(cn)) return cn[0];
  return cn;
}

export class BasicFtpAdapter implements IRemoteClient {
  readonly protocol: Protocol;
  private client: ftp.Client | null = null;
  private connected = false;
  private readonly trustStore: TrustStore;
  private readonly log?: RemoteLogFn;
  private site?: SiteConfig;

  constructor(protocol: Protocol, trustStore: TrustStore, log?: RemoteLogFn) {
    this.protocol = protocol;
    this.trustStore = trustStore;
    this.log = log;
  }

  private emit(direction: 'cmd' | 'res' | 'info' | 'err', text: string): void {
    this.log?.(direction, redactSensitiveText(text));
  }

  async connect(site: SiteConfig, creds: RemoteCredentials): Promise<RemoteConnectResult> {
    this.site = site;
    const client = new ftp.Client(20000);
    client.ftp.verbose = false;
    client.ftp.encoding = site.encoding === 'latin1' ? 'latin1' : 'utf8';
    client.ftp.log = (msg) => {
      const cleaned = redactSensitiveText(msg);
      const dir = cleaned.startsWith('>') ? 'cmd' : cleaned.startsWith('<') ? 'res' : 'info';
      this.emit(dir, cleaned);
    };

    const isSecure = site.protocol === 'ftps-explicit' || site.protocol === 'ftps-implicit';
    if (/[\r\n\0]/.test(site.username || '') || /[\r\n\0]/.test(creds.password ?? '')) {
      throw new Error('FTP/FTPS credentials cannot contain control characters (CR/LF/NUL).');
    }
    const secureMode: boolean | 'implicit' =
      site.protocol === 'ftps-implicit' ? 'implicit' : site.protocol === 'ftps-explicit' ? true : false;

    let pinnedVerified = false;
    let tlsProtocol: string | undefined;

    const tlsOptions: tls.ConnectionOptions = {
      servername: site.host,
      minVersion: 'TLSv1.2',
      rejectUnauthorized: true,
    };

    try {
      const res = await client.access({
        host: site.host,
        port: site.port,
        user: site.username || 'anonymous',
        password: creds.password ?? '',
        secure: secureMode,
        secureOptions: isSecure ? tlsOptions : undefined,
      });
      this.client = client;
      this.connected = true;

      // Capture TLS session info if available
      const sock = client.ftp.socket as tls.TLSSocket | undefined;
      if (isSecure && sock && typeof sock.getProtocol === 'function') {
        tlsProtocol = sock.getProtocol() ?? undefined;
        const cert = sock.getPeerCertificate();
        if (cert && cert.raw) {
          const fp = computeSha256Fingerprint(cert.raw);
          pinnedVerified = true;
          const accepted = await this.trustStore.verifyOrPrompt({
            protocol: 'ftps',
            host: site.host,
            port: site.port,
            fingerprint: fp,
            subject: cnToString(cert.subject?.CN),
            issuer: cnToString(cert.issuer?.CN),
            validTo: cert.valid_to,
          });
          if (!accepted) {
            client.close();
            this.client = null;
            this.connected = false;
            throw new Error('TLS certificate rejected by user (fingerprint mismatch or untrusted).');
          }
        }
      }

      let clockOffsetSeconds = site.clockOffsetSeconds ?? 0;
      if (site.autoDetectClockOffset) {
        clockOffsetSeconds = await this.detectClockOffset(site.remoteRoot).catch(() => clockOffsetSeconds);
      }
      return { banner: res.message, tlsProtocol, clockOffsetSeconds };
    } catch (err) {
      client.close();
      const message = err instanceof Error ? err.message : String(err);

      // Handle self-signed / untrusted cert via interactive TOFU pinning prompt when allowed
      const isCertErr =
        isSecure &&
        !pinnedVerified &&
        /(self[- ]signed|unable to verify|cert|UNABLE_TO_GET_ISSUER|DEPTH_ZERO_SELF_SIGNED|ERR_TLS)/i.test(message);

      if (isCertErr) {
        const probeResult = await this.probeAndVerifyCert(site, secureMode);
        if (probeResult.accepted) {
          const retryClient = new ftp.Client(20000);
          retryClient.ftp.encoding = site.encoding === 'latin1' ? 'latin1' : 'utf8';
          retryClient.ftp.log = (msg) => {
            const cleaned = redactSensitiveText(msg);
            const dir = cleaned.startsWith('>') ? 'cmd' : cleaned.startsWith('<') ? 'res' : 'info';
            this.emit(dir, cleaned);
          };
          const res2 = await retryClient.access({
            host: site.host,
            port: site.port,
            user: site.username || 'anonymous',
            password: creds.password ?? '',
            secure: secureMode,
            secureOptions: {
              servername: site.host,
              minVersion: 'TLSv1.2',
              rejectUnauthorized: false,
              checkServerIdentity: () => undefined,
            },
          });
          // Re-verify fingerprint on actual connected socket (prevents TOCTOU MITM!)
          const actualSock = retryClient.ftp.socket as tls.TLSSocket | undefined;
          const actualCert = actualSock?.getPeerCertificate?.();
          if (!actualCert?.raw || computeSha256Fingerprint(actualCert.raw) !== probeResult.fingerprint) {
            retryClient.close();
            throw new Error('TLS certificate fingerprint changed during connection — aborted for security.');
          }
          this.client = retryClient;
          this.connected = true;
          let clockOffsetSeconds = site.clockOffsetSeconds ?? 0;
          if (site.autoDetectClockOffset) {
            clockOffsetSeconds = await this.detectClockOffset(site.remoteRoot).catch(() => clockOffsetSeconds);
          }
          return {
            banner: res2.message,
            tlsProtocol: actualSock?.getProtocol?.() ?? undefined,
            clockOffsetSeconds,
          };
        }
        throw new Error('TLS certificate was rejected by user.');
      }

      throw new Error(redactSensitiveText(message));
    }
  }

  private async probeAndVerifyCert(
    site: SiteConfig,
    secureMode: boolean | 'implicit',
  ): Promise<{ accepted: boolean; fingerprint: string }> {
    const probe = new ftp.Client(12000);
    let fingerprint = '';
    let subject: string | undefined;
    let issuer: string | undefined;
    let validTo: string | undefined;
    try {
      await probe.access({
        host: site.host,
        port: site.port,
        user: '__remoftp_probe__',
        password: '',
        secure: secureMode,
        secureOptions: {
          servername: site.host,
          minVersion: 'TLSv1.2',
          rejectUnauthorized: false,
          checkServerIdentity: () => undefined,
        },
      });
    } catch {
      // Expected auth failure — we only need peer cert after TLS handshake
    } finally {
      const sock = probe.ftp.socket as tls.TLSSocket | undefined;
      const cert = sock?.getPeerCertificate?.();
      if (cert && cert.raw) {
        fingerprint = computeSha256Fingerprint(cert.raw);
        subject = cnToString(cert.subject?.CN);
        issuer = cnToString(cert.issuer?.CN);
        validTo = cert.valid_to;
      }
      probe.close();
    }
    if (!fingerprint) {
      return { accepted: false, fingerprint: '' };
    }
    const accepted = await this.trustStore.verifyOrPrompt({
      protocol: 'ftps',
      host: site.host,
      port: site.port,
      fingerprint,
      subject,
      issuer,
      validTo,
    });
    return { accepted, fingerprint };
  }

  private requireClient(): ftp.Client {
    if (!this.client || !this.connected) {
      throw new Error('Not connected to FTP server');
    }
    return this.client;
  }

  async disconnect(): Promise<void> {
    this.connected = false;
    if (this.client) {
      try {
        this.client.close();
      } catch {
        // ignore
      }
      this.client = null;
    }
  }

  isConnected(): boolean {
    return this.connected && this.client !== null && !this.client.closed;
  }

  private mapEntry(dir: string, item: ftp.FileInfo): RemoteEntry {
    const type: RemoteEntry['type'] = item.isDirectory
      ? 'dir'
      : item.isSymbolicLink
        ? 'symlink'
        : 'file';
    const modifiedAt = item.modifiedAt ? item.modifiedAt.getTime() : 0;
    let permOctal: string | undefined;
    if (item.permissions) {
      const p = item.permissions;
      permOctal = `0${p.user}${p.group}${p.world}`;
    }
    return {
      name: item.name,
      path: joinRemotePath(dir, item.name),
      type,
      size: item.size,
      modifiedAt,
      permissions: permOctal,
      rawPermissions: item.rawModifiedAt,
    };
  }

  async list(remotePath: string): Promise<RemoteEntry[]> {
    const client = this.requireClient();
    const safe = sanitizeRemotePath(remotePath);
    const items = await client.list(safe);
    return items
      .filter((i) => i.name !== '.' && i.name !== '..')
      .map((i) => this.mapEntry(safe, i))
      .sort((a, b) => {
        if (a.type === 'dir' && b.type !== 'dir') return -1;
        if (a.type !== 'dir' && b.type === 'dir') return 1;
        return a.name.localeCompare(b.name);
      });
  }

  async listRecursive(remoteRoot: string, maxDepth = 8, maxEntries = 25000): Promise<RemoteEntry[]> {
    const results: RemoteEntry[] = [];
    const safeRoot = sanitizeRemotePath(remoteRoot);
    const walk = async (dir: string, depth: number) => {
      if (depth > maxDepth || results.length >= maxEntries) return;
      const entries = await this.list(dir);
      for (const entry of entries) {
        if (results.length >= maxEntries) return;
        results.push(entry);
        if (entry.type === 'dir') {
          if (entry.name === '.git' || entry.name === 'node_modules') continue;
          await walk(entry.path, depth + 1);
        }
      }
    };
    await walk(safeRoot, 0);
    return results;
  }

  async stat(remotePath: string): Promise<RemoteEntry | null> {
    const safe = sanitizeRemotePath(remotePath);
    if (safe === '/') {
      return { name: '/', path: '/', type: 'dir', size: 0, modifiedAt: 0 };
    }
    const parent = path.posix.dirname(safe);
    const base = path.posix.basename(safe);
    const entries = await this.list(parent);
    return entries.find((e) => e.name === base) ?? null;
  }

  async ensureDir(remoteDir: string): Promise<void> {
    const client = this.requireClient();
    const safe = sanitizeRemotePath(remoteDir);
    await client.ensureDir(safe);
  }

  async uploadFile(localPath: string, remotePath: string, onProgress?: TransferProgressFn): Promise<void> {
    const client = this.requireClient();
    const safe = sanitizeRemotePath(remotePath);
    await client.ensureDir(path.posix.dirname(safe));
    client.trackProgress((info) => onProgress?.(info.bytes));
    try {
      await client.uploadFrom(localPath, safe);
    } finally {
      client.trackProgress();
    }
  }

  async downloadFile(remotePath: string, localPath: string, onProgress?: TransferProgressFn): Promise<void> {
    const client = this.requireClient();
    const safe = sanitizeRemotePath(remotePath);
    fs.mkdirSync(path.dirname(localPath), { recursive: true });
    client.trackProgress((info) => onProgress?.(info.bytes));
    try {
      await client.downloadTo(localPath, safe);
    } finally {
      client.trackProgress();
    }
  }

  async readBuffer(remotePath: string, maxBytes = 2 * 1024 * 1024): Promise<Buffer> {
    const client = this.requireClient();
    const safe = sanitizeRemotePath(remotePath);
    const chunks: Buffer[] = [];
    let total = 0;
    const writable = new Writable({
      write(chunk, _enc, cb) {
        const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
        total += buf.length;
        if (total > maxBytes) {
          cb(new Error('File exceeds preview size limit'));
          return;
        }
        chunks.push(buf);
        cb();
      },
    });
    await client.downloadTo(writable, safe);
    return Buffer.concat(chunks);
  }

  async writeBuffer(remotePath: string, data: Buffer): Promise<void> {
    const client = this.requireClient();
    const safe = sanitizeRemotePath(remotePath);
    await client.ensureDir(path.posix.dirname(safe));
    const readable = Readable.from(data);
    await client.uploadFrom(readable, safe);
  }

  async deleteFile(remotePath: string): Promise<void> {
    const client = this.requireClient();
    await client.remove(sanitizeRemotePath(remotePath));
  }

  async deleteDir(remotePath: string): Promise<void> {
    const client = this.requireClient();
    await client.removeDir(sanitizeRemotePath(remotePath));
  }

  async rename(fromPath: string, toPath: string): Promise<void> {
    const client = this.requireClient();
    await client.rename(sanitizeRemotePath(fromPath), sanitizeRemotePath(toPath));
  }

  async chmod(remotePath: string, octal: string): Promise<void> {
    const client = this.requireClient();
    const safe = sanitizeRemotePath(remotePath);
    const mode = octal.replace(/^0+/, '').padStart(3, '0');
    await client.send(`SITE CHMOD ${mode} ${safe}`);
  }

  async detectClockOffset(remoteRoot: string): Promise<number> {
    // Non-destructive read via MDTM if server lists files; avoids writing temp probes unnecessarily
    if (!this.isConnected() || !this.site) return 0;
    try {
      const client = this.requireClient();
      const now = Date.now();
      const res = await client.send('FEAT');
      if (!/MDTM/i.test(res.message)) return this.site.clockOffsetSeconds ?? 0;
      const entries = await this.list(remoteRoot);
      const latestFile = entries.find((e) => e.type === 'file' && e.modifiedAt > now + 10 * 60 * 1000);
      if (latestFile) {
        const diffHours = Math.round((latestFile.modifiedAt - now) / 3600000);
        if (Math.abs(diffHours) <= 24) return diffHours * 3600;
      }
      return this.site.clockOffsetSeconds ?? 0;
    } catch {
      return this.site.clockOffsetSeconds ?? 0;
    }
  }
}
