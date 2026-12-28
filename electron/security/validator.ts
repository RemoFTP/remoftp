import path from 'node:path';
import type { AuthMethod, ConflictPolicy, EnvironmentTag, FolderPair, Protocol, SiteInput } from '../types';

const ALLOWED_PROTOCOLS = new Set<Protocol>(['ftp', 'ftps-explicit', 'ftps-implicit', 'sftp']);
const ALLOWED_AUTH = new Set<AuthMethod>(['password', 'ssh-key', 'ssh-agent']);
const ALLOWED_ENVS = new Set<EnvironmentTag>(['dev', 'staging', 'prod']);
const ALLOWED_POLICIES = new Set<ConflictPolicy>([
  'newer',
  'older',
  'size-diff',
  'overwrite',
  'skip',
  'rename',
  'ask',
]);

export function containsControlChars(value: string): boolean {
  for (let i = 0; i < value.length; i++) {
    const code = value.charCodeAt(i);
    if (code <= 0x1f || code === 0x7f) return true;
  }
  return false;
}

/**
 * Normalizes a remote POSIX path, stripping traversal attempts and rejecting control characters.
 */
export function sanitizeRemotePath(input: string): string {
  if (typeof input !== 'string') throw new Error('Invalid remote path');
  if (containsControlChars(input)) throw new Error('Remote path contains disallowed control characters');
  const slashNorm = input.replace(/\\/g, '/').trim();
  if (!slashNorm || slashNorm === '/') return '/';
  const segments = slashNorm.split('/');
  const resolved: string[] = [];
  for (const seg of segments) {
    if (!seg || seg === '.') continue;
    if (seg === '..') {
      if (resolved.length > 0) resolved.pop();
      continue;
    }
    resolved.push(seg);
  }
  return '/' + resolved.join('/');
}

export function joinRemotePath(base: string, ...parts: string[]): string {
  const cleanBase = sanitizeRemotePath(base);
  const cleanedParts = parts.map((p) => {
    if (typeof p !== 'string' || containsControlChars(p)) {
      throw new Error('Invalid remote path segment');
    }
    return p.replace(/\\/g, '/');
  });
  return sanitizeRemotePath([cleanBase, ...cleanedParts].join('/'));
}

export function toRelativePosix(input: string): string {
  if (typeof input !== 'string' || containsControlChars(input)) {
    throw new Error('Invalid relative path');
  }
  const normalized = input.replace(/\\/g, '/').replace(/^\/+/, '');
  const parts: string[] = [];
  for (const part of normalized.split('/')) {
    if (!part || part === '.') continue;
    if (part === '..') throw new Error('Path traversal is not permitted');
    parts.push(part);
  }
  return parts.join('/');
}

/**
 * Guarantees that `relativePath` resolves strictly within `rootDir` (Windows-safe case folding).
 */
export function resolveSafeLocalPath(rootDir: string, relativePath: string): string {
  if (!rootDir || typeof rootDir !== 'string' || containsControlChars(rootDir)) {
    throw new Error('Invalid local root path');
  }
  if (typeof relativePath !== 'string' || containsControlChars(relativePath)) {
    throw new Error('Invalid relative path');
  }
  const absRoot = path.resolve(rootDir);
  if (path.isAbsolute(relativePath) || /^[a-zA-Z]:/.test(relativePath)) {
    throw new Error('Absolute path is not allowed where relative path is expected');
  }
  const candidate = path.resolve(absRoot, relativePath);
  const cmpRoot = process.platform === 'win32' ? absRoot.toLowerCase() : absRoot;
  const cmpCandidate = process.platform === 'win32' ? candidate.toLowerCase() : candidate;
  const sep = path.sep;
  if (cmpCandidate !== cmpRoot && !cmpCandidate.startsWith(cmpRoot.endsWith(sep) ? cmpRoot : cmpRoot + sep)) {
    throw new Error('Local path traversal blocked');
  }
  return candidate;
}

export function validateHost(host: string): string {
  const trimmed = (host ?? '').trim();
  if (!trimmed || trimmed.length > 255) throw new Error('Host must be between 1 and 255 characters');
  if (containsControlChars(trimmed) || /[\s/\\@?#]/.test(trimmed)) {
    throw new Error('Host contains invalid characters');
  }
  return trimmed;
}

export function validatePort(port: number): number {
  const n = Number(port);
  if (!Number.isInteger(n) || n < 1 || n > 65535) {
    throw new Error('Port must be an integer between 1 and 65535');
  }
  return n;
}

export function validateSiteInput(raw: unknown): SiteInput {
  if (!raw || typeof raw !== 'object') throw new Error('Invalid site payload');
  const s = raw as Record<string, unknown>;
  const name = typeof s.name === 'string' ? s.name.trim() : '';
  if (!name || name.length > 80 || containsControlChars(name)) {
    throw new Error('Site name must be 1–80 valid characters');
  }
  const protocol = s.protocol as Protocol;
  if (!ALLOWED_PROTOCOLS.has(protocol)) throw new Error('Unsupported protocol');
  const authMethod = (s.authMethod ?? 'password') as AuthMethod;
  if (!ALLOWED_AUTH.has(authMethod)) throw new Error('Unsupported authentication method');
  const environment = (s.environment ?? 'dev') as EnvironmentTag;
  if (!ALLOWED_ENVS.has(environment)) throw new Error('Invalid environment tag');
  const defaultConflictPolicy = (s.defaultConflictPolicy ?? 'newer') as ConflictPolicy;
  if (!ALLOWED_POLICIES.has(defaultConflictPolicy)) throw new Error('Invalid conflict policy');

  const host = validateHost(String(s.host ?? ''));
  const port = validatePort(Number(s.port ?? (protocol === 'sftp' ? 22 : protocol === 'ftps-implicit' ? 990 : 21)));
  const username = typeof s.username === 'string' ? s.username.trim() : '';
  if (containsControlChars(username) || username.length > 128) throw new Error('Invalid username');
  const localRoot = typeof s.localRoot === 'string' ? s.localRoot.trim() : '';
  if (localRoot && containsControlChars(localRoot)) throw new Error('Invalid local root directory');
  const remoteRoot = sanitizeRemotePath(typeof s.remoteRoot === 'string' ? s.remoteRoot : '/');
  const group = typeof s.group === 'string' && !containsControlChars(s.group) ? s.group.trim().slice(0, 48) : 'General';
  const maxConnections = Math.min(8, Math.max(1, Math.floor(Number(s.maxConnections ?? 3))));
  const clockOffsetSeconds = Number.isFinite(Number(s.clockOffsetSeconds))
    ? Math.max(-86400 * 2, Math.min(86400 * 2, Math.round(Number(s.clockOffsetSeconds))))
    : 0;
  const customIgnores = Array.isArray(s.customIgnores)
    ? s.customIgnores
        .filter((x): x is string => typeof x === 'string' && x.trim().length > 0 && !containsControlChars(x))
        .map((x) => x.trim().slice(0, 120))
        .slice(0, 100)
    : [];

  const folderPairs: FolderPair[] = Array.isArray(s.folderPairs)
    ? s.folderPairs
        .slice(0, 50)
        .filter((p): p is Record<string, unknown> => Boolean(p && typeof p === 'object'))
        .map((p, idx) => {
          const id =
            typeof p.id === 'string' && /^[a-zA-Z0-9_-]{1,64}$/.test(p.id)
              ? p.id
              : `pair_${idx + 1}`;
          const localPath = typeof p.localPath === 'string' ? p.localPath.trim() : '';
          if (containsControlChars(localPath)) throw new Error('Invalid local path in folder pair');
          const remotePath = sanitizeRemotePath(typeof p.remotePath === 'string' ? p.remotePath : '/');
          const labelRaw = typeof p.label === 'string' && !containsControlChars(p.label) ? p.label.trim().slice(0, 64) : '';
          const fallbackLabel = path.basename(localPath) || path.posix.basename(remotePath) || `Folder ${idx + 1}`;
          return {
            id,
            label: labelRaw || fallbackLabel,
            localPath,
            remotePath,
            enabled: p.enabled !== false,
            lastSyncedAt: typeof p.lastSyncedAt === 'string' ? p.lastSyncedAt : undefined,
          };
        })
        .filter((p) => p.localPath.length > 0)
    : [];

  return {
    id: typeof s.id === 'string' && /^[a-zA-Z0-9_-]{1,64}$/.test(s.id) ? s.id : undefined,
    name,
    group: group || 'General',
    protocol,
    host,
    port,
    username,
    authMethod,
    privateKeyPath:
      typeof s.privateKeyPath === 'string' && s.privateKeyPath.trim() && !containsControlChars(s.privateKeyPath)
        ? s.privateKeyPath.trim()
        : undefined,
    localRoot,
    remoteRoot,
    folderPairs,
    environment,
    defaultConflictPolicy,
    autoWatch: Boolean(s.autoWatch),
    respectGitignore: s.respectGitignore !== false,
    customIgnores,
    protectSensitive: s.protectSensitive !== false,
    passiveMode: s.passiveMode !== false,
    strictTls: s.strictTls !== false,
    clockOffsetSeconds,
    autoDetectClockOffset: s.autoDetectClockOffset !== false,
    lastDeployedCommit:
      typeof s.lastDeployedCommit === 'string' && /^[0-9a-f]{7,40}$/i.test(s.lastDeployedCommit)
        ? s.lastDeployedCommit
        : undefined,
    lastSyncedAt: typeof s.lastSyncedAt === 'string' ? s.lastSyncedAt : undefined,
    maxConnections,
    encoding: s.encoding === 'latin1' ? 'latin1' : 'utf8',
    backupBeforeOverwrite: s.backupBeforeOverwrite !== false,
    notes: typeof s.notes === 'string' ? s.notes.slice(0, 500) : undefined,
    password: typeof s.password === 'string' ? s.password : undefined,
    clearPassword: Boolean(s.clearPassword),
    passphrase: typeof s.passphrase === 'string' ? s.passphrase : undefined,
    clearPassphrase: Boolean(s.clearPassphrase),
  };
}

/**
 * Scrubs passwords, tokens, passphrases, and private keys before logging to console or audit log.
 */
export function redactSensitiveText(input: string): string {
  if (!input) return '';
  return input
    .replace(/(\bPASS\s+).+/gi, '$1[REDACTED]')
    .replace(/(\bAUTH\s+bearer\s+)\S+/gi, '$1[REDACTED]')
    .replace(/(password|passphrase|secret|token|apikey|api_key)\s*([:=])\s*([^\s"',;]+)/gi, '$1$2[REDACTED]')
    .replace(/-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z0-9 ]*PRIVATE KEY-----/g, '[PRIVATE KEY REDACTED]')
    .replace(/([a-z]+:\/\/[^:\s/]+:)[^@\s/]+(@)/gi, '$1[REDACTED]$2');
}

export function validateId(id: unknown): string {
  if (typeof id !== 'string' || !/^[a-zA-Z0-9_-]{1,80}$/.test(id)) {
    throw new Error('Invalid identifier');
  }
  return id;
}

export function validateChmod(mode: unknown): string {
  if (typeof mode !== 'string' || !/^[0-7]{3,4}$/.test(mode.trim())) {
    throw new Error('Permissions must be a 3 or 4 digit octal value (e.g. 0644 or 755)');
  }
  return mode.trim().padStart(4, '0');
}
