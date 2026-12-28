import fs from 'node:fs';
import path from 'node:path';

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
  /\.(pem|key|p12|pfx|ppk|kdbx)$/i,
  /(^|\/)id_(rsa|dsa|ecdsa|ed25519)(\.pub)?$/i,
  /(^|\/)\.ssh(\/|$)/i,
  /(^|\/)\.aws(\/|$)/i,
  /(^|\/)credentials\.json$/i,
  /(^|\/)secrets?\.(json|ya?ml|toml|env)$/i,
];

function globToRegex(rawPattern: string): RegExp | null {
  let pattern = rawPattern.trim().replace(/\\/g, '/');
  if (!pattern || pattern.startsWith('#')) return null;

  const isNegated = pattern.startsWith('!');
  if (isNegated) return null; // Negation handled separately if needed

  const dirOnly = pattern.endsWith('/');
  if (dirOnly) pattern = pattern.slice(0, -1);

  const rooted = pattern.startsWith('/');
  if (rooted) pattern = pattern.slice(1);

  let regex = '';
  for (let i = 0; i < pattern.length; i++) {
    const ch = pattern[i];
    if (ch === '*') {
      if (pattern[i + 1] === '*') {
        if (pattern[i + 2] === '/') {
          regex += '(?:.*/)?';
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
    for (const raw of patterns) {
      const trimmed = raw.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      if (trimmed.startsWith('!')) {
        const re = globToRegex(trimmed.slice(1));
        if (re) this.negated.push(re);
      } else {
        const re = globToRegex(trimmed);
        if (re) this.positive.push(re);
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
        if (fs.existsSync(p) && fs.statSync(p).isFile()) {
          const lines = fs.readFileSync(p, 'utf8').split(/\r?\n/);
          patterns.push(...lines);
        }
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
    if (!this.protectSensitive) return false;
    return isSensitivePath(relativePath);
  }
}
