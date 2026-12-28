import fs from 'node:fs';
import path from 'node:path';

const MAX_IGNORE_BYTES = 512 * 1024;
const MAX_PATTERN_LENGTH = 200;
const MAX_PATTERNS = 500;

const DEFAULT_HARD_IGNORES = [
  '.git',
  '.git/**',
  'node_modules',
  'node_modules/**',
  '.DS_Store',
  'Thumbs.db',
  'desktop.ini',
];

const SENSITIVE_PATTERNS = [
  /^\.env(\..+)?$/i,
  /(^|\/)\.env(\..+)?$/i,
  /\.(pem|key|p12|pfx|ppk|kdbx|jks|keystore|ovpn|tfstate)$/i,
  /(^|\/)terraform\.tfstate(\..+)?$/i,
  /(^|\/)id_(rsa|dsa|ecdsa|ed25519)(\.pub)?$/i,
  /(^|\/)\.ssh(\/|$)/i,
  /(^|\/)\.aws(\/|$)/i,
  /(^|\/)\.npmrc$/i,
  /(^|\/)\.pypirc$/i,
  /(^|\/)\.netrc$/i,
  /(^|\/)\.htpasswd$/i,
  /(^|\/)credentials\.json$/i,
  /(^|\/)service[-_]account[^/]*\.json$/i,
  /(^|\/)secrets?\.(json|ya?ml|toml|env)$/i,
];

function globToRegex(rawPattern: string): RegExp | null {
  let pattern = rawPattern.trim().replace(/\\/g, '/');
  if (!pattern || pattern.startsWith('#') || pattern.length > MAX_PATTERN_LENGTH) return null;

  const isNegated = pattern.startsWith('!');
  if (isNegated) return null;

  const dirOnly = pattern.endsWith('/');
  if (dirOnly) pattern = pattern.slice(0, -1);

  const rooted = pattern.startsWith('/');
  if (rooted) pattern = pattern.slice(1);

  // Collapse repeated wildcards to prevent catastrophic ReDoS backtracking
  pattern = pattern.replace(/\*{3,}/g, '**').replace(/(\*\*\/)+/g, '**/');

  let regex = '';
  for (let i = 0; i < pattern.length; i++) {
    const ch = pattern[i];
    if (ch === '*') {
      if (pattern[i + 1] === '*') {
        if (pattern[i + 2] === '/') {
          regex += '(?:[^/]+/)*';
          i += 2;
        } else {
          regex += '.*';
          i += 1;
        }
      } else {
        regex += '[^/]*';
      }
    } else if (ch === '?') {
      regex += '[^/]';
    } else if (/[.+^${}()|[\]\\]/.test(ch)) {
      regex += '\\' + ch;
    } else {
      regex += ch;
    }
  }

  const prefix = rooted ? '^' : '(?:^|/)';
  const suffix = dirOnly ? '(?:/|$)' : '(?:/.*|$)';
  return new RegExp(`${prefix}${regex}${suffix}`, 'i');
}

export function isSensitivePath(relativePath: string): boolean {
  const norm = relativePath.replace(/\\/g, '/').replace(/^\/+/, '');
  // Allow explicit example env templates
  if (/(^|\/)\.env\.(example|sample|template|dist)$/i.test(norm)) return false;
  return SENSITIVE_PATTERNS.some((re) => re.test(norm));
}

export class IgnoreMatcher {
  private readonly positive: RegExp[] = [];
  private readonly negated: RegExp[] = [];
  private readonly protectSensitive: boolean;

  constructor(patterns: string[], protectSensitive = true) {
    this.protectSensitive = protectSensitive;
    let count = 0;
    for (const raw of patterns) {
      if (count >= MAX_PATTERNS) break;
      const trimmed = raw.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      if (trimmed.startsWith('!')) {
        const re = globToRegex(trimmed.slice(1));
        if (re) {
          this.negated.push(re);
          count++;
        }
      } else {
        const re = globToRegex(trimmed);
        if (re) {
          this.positive.push(re);
          count++;
        }
      }
    }
  }

  static fromLocalRoot(
    localRoot: string,
    opts: { respectGitignore?: boolean; customIgnores?: string[]; protectSensitive?: boolean } = {},
  ): IgnoreMatcher {
    const patterns = [...DEFAULT_HARD_IGNORES, ...(opts.customIgnores ?? [])];

    const loadFile = (filename: string) => {
      try {
        const p = path.join(localRoot, filename);
        if (!fs.existsSync(p)) return;
        const stat = fs.lstatSync(p);
        if (!stat.isFile() || stat.isSymbolicLink() || stat.size > MAX_IGNORE_BYTES) return;
        const lines = fs.readFileSync(p, 'utf8').split(/\r?\n/);
        patterns.push(...lines);
      } catch {
        // Ignore unreadable ignore file
      }
    };

    if (opts.respectGitignore !== false) {
      loadFile('.gitignore');
    }
    loadFile('.ftpignore');

    return new IgnoreMatcher(patterns, opts.protectSensitive !== false);
  }

  isIgnored(relativePath: string): boolean {
    const norm = relativePath.replace(/\\/g, '/').replace(/^\/+/, '');
    if (!norm) return false;
    let matched = this.positive.some((re) => re.test(norm));
    if (matched && this.negated.some((re) => re.test(norm))) {
      matched = false;
    }
    return matched;
  }

  isSensitive(relativePath: string): boolean {
    return this.protectSensitive && isSensitivePath(relativePath);
  }
}
