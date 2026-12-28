import fs from 'node:fs';
import path from 'node:path';
import type {
  AuthMethod,
  ConflictPolicy,
  EnvironmentTag,
  FolderPair,
  Protocol,
  SiteInput,
  SyncMode,
} from '../types';

const ALLOWED_PROTOCOLS = new Set<Protocol>(['ftp', 'ftps-explicit', 'ftps-implicit', 'sftp']);
const ALLOWED_AUTH = new Set<AuthMethod>(['password', 'ssh-key', 'ssh-agent']);
const ALLOWED_ENVS = new Set<EnvironmentTag>(['dev', 'staging', 'prod']);
const ALLOWED_SYNC_MODES = new Set<SyncMode>(['push', 'pull', 'committed', 'mirror', 'two-way']);
const ALLOWED_POLICIES = new Set<ConflictPolicy>([
  'newer',
  'older',
  'size-diff',
  'overwrite',
  'skip',
  'rename',
  'ask',
]);

const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const WINDOWS_RESERVED_NAME = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\..*)?$/i;
const DANGEROUS_EXECUTABLE_EXT = new Set([
  '.exe',
  '.bat',
  '.cmd',
  '.com',
  '.msi',
  '.msp',
  '.scr',
  '.pif',
  '.ps1',
  '.psm1',
  '.vbs',
  '.vbe',
  '.js',
  '.jse',
  '.wsf',
  '.wsh',
  '.hta',
  '.lnk',
  '.reg',
  '.dll',
  '.cpl',
  '.jar',
]);

export function containsControlChars(value: string): boolean {
  for (let i = 0; i < value.length; i++) {
    const code = value.charCodeAt(i);
    if (code <= 0x1f || code === 0x7f) return true;
  }
  return false;
}

export function validateSafeKey(key: string): string {
  if (typeof key !== 'string' || !key || key.length > 512 || containsControlChars(key)) {
    throw new Error('Invalid storage key');
  }
  if (FORBIDDEN_KEYS.has(key)) {
    throw new Error('Disallowed storage key');
  }
  return key;
}

export function isDangerousExecutable(filePath: string): boolean {
  const ext = path.extname(filePath).toLowerCase();
  return DANGEROUS_EXECUTABLE_EXT.has(ext);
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
    if (part.includes(':')) throw new Error('Invalid colon in relative path segment');
    if (process.platform === 'win32' && WINDOWS_RESERVED_NAME.test(part)) {
      throw new Error('Windows reserved device name is not permitted');
    }
    parts.push(part);
  }
  return parts.join('/');
}

function isWithinRoot(rootPath: string, candidatePath: string): boolean {
  const cmpRoot = process.platform === 'win32' ? rootPath.toLowerCase() : rootPath;
  const cmpCandidate = process.platform === 'win32' ? candidatePath.toLowerCase() : candidatePath;
  const sep = path.sep;
  return cmpCandidate === cmpRoot || cmpCandidate.startsWith(cmpRoot.endsWith(sep) ? cmpRoot : cmpRoot + sep);
}

/**
 * Guarantees that `relativePath` resolves strictly within `rootDir` (Windows-safe case folding,
 * reserved device name rejection, and NTFS Alternate Data Stream blocking).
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
  const segments = relativePath.replace(/\\/g, '/').split('/').filter(Boolean);
  for (const seg of segments) {
    if (seg.includes(':')) {
      throw new Error('Alternate data streams / drive colons are blocked');
    }
    if (process.platform === 'win32' && WINDOWS_RESERVED_NAME.test(seg)) {
      throw new Error('Windows reserved device name is blocked');
    }
  }
  const candidate = path.resolve(absRoot, relativePath);
  if (!isWithinRoot(absRoot, candidate)) {
    throw new Error('Local path traversal blocked');
  }
  return candidate;
}

/**
 * Same as resolveSafeLocalPath, plus canonicalizes symlinks/junctions via realpathSync
 * so links inside `rootDir` cannot escape to outside directories (e.g. %APPDATA% or System32).
 */
export function resolveContainedRealPath(rootDir: string, relativePath: string): string {
  const candidate = resolveSafeLocalPath(rootDir, relativePath);
  const absRoot = path.resolve(rootDir);
  if (!fs.existsSync(absRoot)) {
    return candidate;
  }
  const realRoot = fs.realpathSync(absRoot);

  // Walk upward to the deepest existing ancestor so non-existent leaf paths are also verified
  let probe = candidate;
  const tail: string[] = [];
  while (!fs.existsSync(probe)) {
    const parent = path.dirname(probe);
    if (parent === probe) break;
    tail.unshift(path.basename(probe));
    probe = parent;
  }

  let realProbe = probe;
  if (fs.existsSync(probe)) {
    try {
      const lstat = fs.lstatSync(probe);
      if (tail.length === 0 && lstat.isSymbolicLink()) {
        // Resolve link target to make sure it stays strictly inside realRoot
        realProbe = fs.realpathSync(probe);
      } else {
        realProbe = fs.realpathSync(probe);
      }
    } catch {
      throw new Error('Refusing to follow broken or unreadable symbolic link');
    }
  }

  const finalPath = tail.length > 0 ? path.join(realProbe, ...tail) : realProbe;
  if (!isWithinRoot(realRoot, finalPath)) {
    throw new Error('Symbolic link escape outside root directory blocked');
  }
  return candidate;
}

export function validateHost(host: string): string {
  const trimmed = (host ?? '').trim();
  if (!trimmed || trimmed.length > 255) throw new Error('Host must be between 1 and 255 characters');
  if (containsControlChars(trimmed) || /[\s/\\@?#]/.test(trimmed)) {
    throw new Error('Host contains invalid characters');
  }
  if (trimmed.startsWith('-')) {
    throw new Error('Host cannot start with a hyphen');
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

export function validateSyncMode(mode: unknown): SyncMode {
  if (typeof mode !== 'string' || !ALLOWED_SYNC_MODES.has(mode as SyncMode)) {
    throw new Error('Invalid sync mode');
  }
  return mode as SyncMode;
}

export function validateConflictPolicy(policy: unknown): ConflictPolicy {
  if (typeof policy !== 'string' || !ALLOWED_POLICIES.has(policy as ConflictPolicy)) {
    throw new Error('Invalid conflict policy');
  }
  return policy as ConflictPolicy;
}

export function validateCommitSha(sha: unknown): string {
  if (typeof sha !== 'string' || !/^[0-9a-f]{7,40}$/i.test(sha.trim())) {
    throw new Error('Invalid commit SHA');
  }
  return sha.trim();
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
  if (localRoot && (localRoot.length > 512 || containsControlChars(localRoot))) {
    throw new Error('Invalid local root directory');
  }
  const remoteRoot = sanitizeRemotePath(typeof s.remoteRoot === 'string' ? s.remoteRoot : '/');
  const group = typeof s.group === 'string' && !containsControlChars(s.group) ? s.group.trim().slice(0, 48) : 'General';
  const rawMaxConn = Number(s.maxConnections ?? 3);
  const maxConnections = Number.isFinite(rawMaxConn)
    ? Math.min(8, Math.max(1, Math.floor(rawMaxConn)))
    : 3;
  const rawClock = Number(s.clockOffsetSeconds);
  const clockOffsetSeconds = Number.isFinite(rawClock)
    ? Math.max(-86400 * 2, Math.min(86400 * 2, Math.round(rawClock)))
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
          if (localPath.length > 512 || containsControlChars(localPath)) {
            throw new Error('Invalid local path in folder pair');
          }
          const remotePath = sanitizeRemotePath(typeof p.remotePath === 'string' ? p.remotePath : '/');
          const labelRaw = typeof p.label === 'string' && !containsControlChars(p.label) ? p.label.trim().slice(0, 64) : '';
          const fallbackLabel = path.basename(localPath) || path.posix.basename(remotePath) || `Folder ${idx + 1}`;
          return {
            id,
            label: labelRaw || fallbackLabel,
            localPath,
            remotePath,
            enabled: p.enabled !== false,
            lastSyncedAt:
              typeof p.lastSyncedAt === 'string' && p.lastSyncedAt.length <= 40 ? p.lastSyncedAt : undefined,
          };
        })
        .filter((p) => p.localPath.length > 0)
    : [];

  const password = typeof s.password === 'string' ? s.password : undefined;
  if (password && password.length > 4096) throw new Error('Password exceeds maximum length');
  if (password && protocol !== 'sftp' && /[\r\n\0]/.test(password)) {
    throw new Error('FTP/FTPS passwords cannot contain control characters (CR/LF/NUL)');
  }
  const passphrase = typeof s.passphrase === 'string' ? s.passphrase : undefined;
  if (passphrase && (passphrase.length > 4096 || passphrase.includes('\0'))) {
    throw new Error('Invalid SSH key passphrase');
  }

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
      typeof s.privateKeyPath === 'string' &&
      s.privateKeyPath.trim() &&
      s.privateKeyPath.trim().length <= 512 &&
      !containsControlChars(s.privateKeyPath)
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
    lastSyncedAt:
      typeof s.lastSyncedAt === 'string' && s.lastSyncedAt.length <= 40 ? s.lastSyncedAt : undefined,
    maxConnections,
    encoding: s.encoding === 'latin1' ? 'latin1' : 'utf8',
    backupBeforeOverwrite: s.backupBeforeOverwrite !== false,
    notes: typeof s.notes === 'string' ? s.notes.slice(0, 500) : undefined,
    password,
    clearPassword: Boolean(s.clearPassword),
    passphrase,
    clearPassphrase: Boolean(s.clearPassphrase),
  };
}

/**
 * Scrubs passwords, tokens, passphrases, cookies, auth headers, and private keys
 * before displaying or persisting logs.
 */
export function redactSensitiveText(input: string): string {
  if (!input) return '';
  return input
    .replace(/(\bPASS\s+).+/gi, '$1[REDACTED]')
    .replace(/(\bACCT\s+).+/gi, '$1[REDACTED]')
    .replace(/(\bAuthorization:\s*)\S+(?:\s+\S+)?/gi, '$1[REDACTED]')
    .replace(/(\b(?:Set-)?Cookie:\s*)[^\r\n]+/gi, '$1[REDACTED]')
    .replace(/(\bX-API-Key:\s*)\S+/gi, '$1[REDACTED]')
    .replace(/(\bAUTH\s+bearer\s+)\S+/gi, '$1[REDACTED]')
    .replace(/(\bBearer\s+)[A-Za-z0-9._~+/=-]{8,}/gi, '$1[REDACTED]')
    .replace(/(password|passphrase|secret|token|apikey|api_key)\s*([:=])\s*([^\s"',;]+)/gi, '$1$2[REDACTED]')
    .replace(
      /-----BEGIN [A-Z0-9 ]*(?:PRIVATE KEY|PGP PRIVATE KEY BLOCK)-----[\s\S]*?-----END [A-Z0-9 ]*(?:PRIVATE KEY|PGP PRIVATE KEY BLOCK)-----/g,
      '[PRIVATE KEY REDACTED]',
    )
    .replace(/([a-z][a-z0-9+.-]*:\/\/[^:\s/]+:)[^@\s/]+(@)/gi, '$1[REDACTED]$2');
}

export function validateId(id: unknown): string {
  if (typeof id !== 'string' || !/^[a-zA-Z0-9_-]{1,80}$/.test(id) || FORBIDDEN_KEYS.has(id)) {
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

export function validateQueueItem(raw: unknown): {
  siteId: string;
  pairId?: string;
  pairLabel?: string;
  direction: 'upload' | 'download';
  relativePath: string;
  targetRelativePath?: string;
} {
  if (!raw || typeof raw !== 'object') throw new Error('Invalid queue item');
  const item = raw as Record<string, unknown>;
  const siteId = validateId(item.siteId);
  const pairId = item.pairId !== undefined && item.pairId !== '' ? validateId(item.pairId) : undefined;
  const pairLabel =
    typeof item.pairLabel === 'string' && !containsControlChars(item.pairLabel)
      ? item.pairLabel.trim().slice(0, 64)
      : undefined;
  if (item.direction !== 'upload' && item.direction !== 'download') {
    throw new Error('Only upload and download directions may be enqueued directly');
  }
  const relativePath = toRelativePosix(String(item.relativePath ?? ''));
  if (!relativePath) throw new Error('Relative path is required');
  const targetRelativePath =
    item.targetRelativePath !== undefined && item.targetRelativePath !== ''
      ? toRelativePosix(String(item.targetRelativePath))
      : undefined;
  return { siteId, pairId, pairLabel, direction: item.direction, relativePath, targetRelativePath };
}
