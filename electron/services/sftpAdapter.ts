import fs from 'node:fs';
import path from 'node:path';
import { Client as SshClient, type SFTPWrapper, type FileEntry } from 'ssh2';
import { TrustStore, computeSha256Fingerprint, formatHexFingerprint } from '../security/trustStore';
import { joinRemotePath, redactSensitiveText, sanitizeRemotePath } from '../security/validator';
import type { Protocol, RemoteEntry, SiteConfig } from '../types';
import type { IRemoteClient, RemoteConnectResult, RemoteCredentials, RemoteLogFn, TransferProgressFn } from './ftpClient';

export class SftpAdapter implements IRemoteClient {
  readonly protocol: Protocol = 'sftp';
  private ssh: SshClient | null = null;
  private sftp: SFTPWrapper | null = null;
  private connected = false;
  private readonly trustStore: TrustStore;
  private readonly log?: RemoteLogFn;

  constructor(trustStore: TrustStore, log?: RemoteLogFn) {
    this.trustStore = trustStore;
    this.log = log;
  }

  private emit(direction: 'cmd' | 'res' | 'info' | 'err', text: string): void {
    this.log?.(direction, redactSensitiveText(text));
  }

  async connect(site: SiteConfig, creds: RemoteCredentials): Promise<RemoteConnectResult> {
    const ssh = new SshClient();
    let hostKeyVerified = false;

    const connectConfig: Record<string, unknown> = {
      host: site.host,
      port: site.port,
      username: site.username,
      readyTimeout: 20000,
      keepaliveInterval: 15000,
      hostHash: 'sha256',
      // Async 2-arg hostVerifier pauses SSH handshake BEFORE any credentials are sent!
      // ssh2 with hostHash='sha256' passes a lowercase 64-char SHA-256 hex digest string.
      hostVerifier: (keyHash: Buffer | string, verify: (valid: boolean) => void) => {
        const fp =
          Buffer.isBuffer(keyHash)
            ? computeSha256Fingerprint(keyHash)
            : keyHash.includes(':')
              ? keyHash.toUpperCase()
              : formatHexFingerprint(keyHash);

        this.trustStore
          .verifyOrPrompt({
            protocol: 'sftp',
            host: site.host,
            port: site.port,
            fingerprint: fp,
          })
          .then((ok) => {
            hostKeyVerified = ok;
            if (!ok) {
              this.emit('err', `SSH host key rejected for ${site.host}:${site.port}`);
            }
            verify(ok);
          })
          .catch(() => {
            hostKeyVerified = false;
            verify(false);
          });
      },
    };

    if (site.authMethod === 'ssh-agent') {
      connectConfig.agent =
        process.platform === 'win32'
          ? process.env.SSH_AUTH_SOCK || '\\\\.\\pipe\\openssh-ssh-agent'
          : process.env.SSH_AUTH_SOCK;
    } else if (site.authMethod === 'ssh-key') {
      if (!site.privateKeyPath || !fs.existsSync(site.privateKeyPath)) {
        throw new Error('SSH private key file not found');
      }
      const keyStat = fs.statSync(site.privateKeyPath);
      if (!keyStat.isFile() || keyStat.size > 256 * 1024) {
        throw new Error('SSH private key must be a regular file under 256 KB');
      }
      connectConfig.privateKey = fs.readFileSync(site.privateKeyPath);
      if (creds.passphrase) connectConfig.passphrase = creds.passphrase;
    } else {
      connectConfig.password = creds.password ?? '';
    }

    this.emit('info', `Connecting SFTP → ${site.username}@${site.host}:${site.port}`);

    await new Promise<void>((resolve, reject) => {
      let settled = false;
      const done = (err?: Error) => {
        if (settled) return;
        settled = true;
        if (err) reject(err);
        else resolve();
      };

      ssh.once('ready', () => {
        if (!hostKeyVerified) {
          ssh.end();
          done(new Error('SSH host key verification rejected'));
          return;
        }
        ssh.sftp((err, sftp) => {
          if (err) {
            ssh.end();
            done(new Error(redactSensitiveText(err.message)));
            return;
          }
          this.ssh = ssh;
          this.sftp = sftp;
          this.connected = true;
          this.emit('res', `SFTP session established with ${site.host}`);
          done();
        });
      });

      ssh.once('error', (err) => {
        this.emit('err', err.message);
        done(new Error(redactSensitiveText(err.message)));
      });

      ssh.once('close', () => {
        this.connected = false;
      });

      ssh.connect(connectConfig as Parameters<SshClient['connect']>[0]);
    });

    return { banner: 'SSH-2.0 SFTP Ready', clockOffsetSeconds: site.clockOffsetSeconds ?? 0 };
  }

  private requireSftp(): SFTPWrapper {
    if (!this.sftp || !this.connected) throw new Error('SFTP not connected');
    return this.sftp;
  }

  async disconnect(): Promise<void> {
    this.connected = false;
    try {
      this.sftp?.end();
    } catch {
      // ignore
    }
    try {
      this.ssh?.end();
    } catch {
      // ignore
    }
    this.sftp = null;
    this.ssh = null;
  }

  isConnected(): boolean {
    return this.connected && this.sftp !== null;
  }

  private mapEntry(dir: string, item: FileEntry): RemoteEntry {
    const mode = item.attrs.mode ?? 0;
    const isDir = (mode & 0o170000) === 0o040000;
    const isLink = (mode & 0o170000) === 0o120000;
    const perm = (mode & 0o7777).toString(8).padStart(4, '0');
    return {
      name: item.filename,
      path: joinRemotePath(dir, item.filename),
      type: isDir ? 'dir' : isLink ? 'symlink' : 'file',
      size: item.attrs.size ?? 0,
      modifiedAt: (item.attrs.mtime ?? 0) * 1000,
      permissions: perm,
      rawPermissions: item.longname,
    };
  }

  async list(remotePath: string): Promise<RemoteEntry[]> {
    const sftp = this.requireSftp();
    const safe = sanitizeRemotePath(remotePath);
    return new Promise((resolve, reject) => {
      sftp.readdir(safe, (err, list) => {
        if (err) {
          reject(new Error(err.message));
          return;
        }
        const entries = list
          .filter((i) => i.filename !== '.' && i.filename !== '..')
          .map((i) => this.mapEntry(safe, i))
          .sort((a, b) => {
            if (a.type === 'dir' && b.type !== 'dir') return -1;
            if (a.type !== 'dir' && b.type === 'dir') return 1;
            return a.name.localeCompare(b.name);
          });
        resolve(entries);
      });
    });
  }

  async listRecursive(remoteRoot: string, maxDepth = 8, maxEntries = 25000): Promise<RemoteEntry[]> {
    const results: RemoteEntry[] = [];
    const safeRoot = sanitizeRemotePath(remoteRoot);
    const walk = async (dir: string, depth: number) => {
      if (depth > maxDepth) throw new Error('Remote depth limit reached. Choose a smaller folder.');
      const entries = await this.list(dir);
      for (const entry of entries) {
        if (results.length >= maxEntries) throw new Error('Remote scan limit reached. Choose a smaller folder.');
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
    const sftp = this.requireSftp();
    const safe = sanitizeRemotePath(remotePath);
    return new Promise((resolve) => {
      sftp.stat(safe, (err, attrs) => {
        if (err || !attrs) {
          resolve(null);
          return;
        }
        const mode = attrs.mode ?? 0;
        const isDir = (mode & 0o170000) === 0o040000;
        resolve({
          name: path.posix.basename(safe) || '/',
          path: safe,
          type: isDir ? 'dir' : 'file',
          size: attrs.size ?? 0,
          modifiedAt: (attrs.mtime ?? 0) * 1000,
          permissions: (mode & 0o7777).toString(8).padStart(4, '0'),
        });
      });
    });
  }

  async ensureDir(remoteDir: string): Promise<void> {
    const sftp = this.requireSftp();
    const safe = sanitizeRemotePath(remoteDir);
    if (safe === '/') return;
    const parts = safe.split('/').filter(Boolean);
    let current = '';
    for (const part of parts) {
      current += '/' + part;
      const existing = await this.stat(current);
      if (existing?.type === 'dir') continue;
      await new Promise<void>((resolve, reject) => {
        sftp.mkdir(current, (err) => {
          if (err && !/exist/i.test(err.message)) reject(new Error(err.message));
          else resolve();
        });
      });
    }
  }

  async uploadFile(localPath: string, remotePath: string, onProgress?: TransferProgressFn): Promise<void> {
    const sftp = this.requireSftp();
    const safe = sanitizeRemotePath(remotePath);
    await this.ensureDir(path.posix.dirname(safe));
    await new Promise<void>((resolve, reject) => {
      sftp.fastPut(
        localPath,
        safe,
        { step: (transferred) => onProgress?.(transferred) },
        (err) => {
          if (err) reject(new Error(err.message));
          else resolve();
        },
      );
    });
  }

  async downloadFile(remotePath: string, localPath: string, onProgress?: TransferProgressFn): Promise<void> {
    const sftp = this.requireSftp();
    const safe = sanitizeRemotePath(remotePath);
    fs.mkdirSync(path.dirname(localPath), { recursive: true });
    await new Promise<void>((resolve, reject) => {
      sftp.fastGet(
        safe,
        localPath,
        { step: (transferred) => onProgress?.(transferred) },
        (err) => {
          if (err) reject(new Error(err.message));
          else resolve();
        },
      );
    });
  }

  async readBuffer(remotePath: string, maxBytes = 2 * 1024 * 1024): Promise<Buffer> {
    const sftp = this.requireSftp();
    const safe = sanitizeRemotePath(remotePath);
    const info = await this.stat(safe);
    if (info && info.size > maxBytes) {
      throw new Error('File exceeds preview size limit');
    }
    return new Promise((resolve, reject) => {
      const stream = sftp.createReadStream(safe);
      const chunks: Buffer[] = [];
      let total = 0;
      let done = false;
      const fail = (err: Error) => {
        if (done) return;
        done = true;
        stream.destroy();
        reject(err);
      };
      stream.on('data', (chunk: Buffer | string) => {
        const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
        total += buf.length;
        if (total > maxBytes) {
          fail(new Error('File exceeds preview size limit'));
          return;
        }
        chunks.push(buf);
      });
      stream.once('error', (err: Error) => fail(new Error(err.message)));
      stream.once('end', () => {
        if (!done) {
          done = true;
          resolve(Buffer.concat(chunks));
        }
      });
    });
  }

  async writeBuffer(remotePath: string, data: Buffer): Promise<void> {
    const sftp = this.requireSftp();
    const safe = sanitizeRemotePath(remotePath);
    await this.ensureDir(path.posix.dirname(safe));
    return new Promise((resolve, reject) => {
      sftp.writeFile(safe, data, (err) => {
        if (err) reject(new Error(err.message));
        else resolve();
      });
    });
  }

  async deleteFile(remotePath: string): Promise<void> {
    const sftp = this.requireSftp();
    const safe = sanitizeRemotePath(remotePath);
    return new Promise((resolve, reject) => {
      sftp.unlink(safe, (err) => {
        if (err) reject(new Error(err.message));
        else resolve();
      });
    });
  }

  async deleteDir(remotePath: string): Promise<void> {
    const sftp = this.requireSftp();
    const safe = sanitizeRemotePath(remotePath);
    const children = await this.list(safe);
    for (const child of children) {
      if (child.type === 'dir') await this.deleteDir(child.path);
      else await this.deleteFile(child.path);
    }
    return new Promise((resolve, reject) => {
      sftp.rmdir(safe, (err) => {
        if (err) reject(new Error(err.message));
        else resolve();
      });
    });
  }

  async rename(fromPath: string, toPath: string): Promise<void> {
    const sftp = this.requireSftp();
    return new Promise((resolve, reject) => {
      sftp.rename(sanitizeRemotePath(fromPath), sanitizeRemotePath(toPath), (err) => {
        if (err) reject(new Error(err.message));
        else resolve();
      });
    });
  }

  async chmod(remotePath: string, octal: string): Promise<void> {
    const sftp = this.requireSftp();
    const mode = Number.parseInt(octal, 8);
    return new Promise((resolve, reject) => {
      sftp.chmod(sanitizeRemotePath(remotePath), mode, (err) => {
        if (err) reject(new Error(err.message));
        else resolve();
      });
    });
  }

  async detectClockOffset(): Promise<number> {
    return 0; // SFTP reports UTC epoch seconds natively
  }
}
