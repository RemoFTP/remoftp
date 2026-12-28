import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import type { GitFileState, GitStatusReport } from '../types';

function runGit(cwd: string, args: string[], timeoutMs = 10000): Promise<string> {
  // Disable fsmonitor, hooks, and ext protocols so untrusted repo configs cannot execute commands
  const hardenedArgs = [
    '-c', 'core.fsmonitor=false',
    '-c', 'core.hooksPath=',
    '-c', 'protocol.ext.allow=never',
    ...args,
  ];
  return new Promise((resolve, reject) => {
    execFile(
      'git',
      hardenedArgs,
      {
        cwd,
        timeout: timeoutMs,
        maxBuffer: 8 * 1024 * 1024,
        windowsHide: true,
        env: {
          ...process.env,
          GIT_OPTIONAL_LOCKS: '0',
          GIT_TERMINAL_PROMPT: '0',
          LC_ALL: 'C',
        },
      },
      (err, stdout, stderr) => {
        if (err) {
          reject(new Error(stderr?.trim() || err.message));
        } else {
          resolve(stdout);
        }
      },
    );
  });
}

function canonicalPath(p: string): string {
  const resolved = path.resolve(p);
  try {
    // realpathSync.native expands Windows 8.3 short paths (e.g. RUNNER~1 -> runneradmin)
    return fs.realpathSync.native(resolved);
  } catch {
    return resolved;
  }
}

function normalizeToLocalRoot(repoRoot: string, localRoot: string, repoRelPath: string): string | null {
  const absRepo = canonicalPath(repoRoot);
  const absLocal = canonicalPath(localRoot);
  const absFile = path.resolve(absRepo, repoRelPath);
  const cmpFile = process.platform === 'win32' ? absFile.toLowerCase() : absFile;
  const cmpLocal = process.platform === 'win32' ? absLocal.toLowerCase() : absLocal;
  const sep = path.sep;
  const prefix = cmpLocal.endsWith(sep) ? cmpLocal : cmpLocal + sep;
  if (!cmpFile.startsWith(prefix)) return null;
  return path.relative(absLocal, absFile).replace(/\\/g, '/');
}

export async function inspectGitStatus(localRoot: string, lastDeployedCommit?: string): Promise<GitStatusReport> {
  const empty: GitStatusReport = {
    isRepo: false,
    commitsBehindDeploy: 0,
    committedUnsynced: [],
    modified: [],
    staged: [],
    untracked: [],
    deleted: [],
    fileStates: {},
  };

  if (!localRoot || !fs.existsSync(localRoot)) {
    return empty;
  }

  let repoRoot: string;
  try {
    repoRoot = (await runGit(localRoot, ['rev-parse', '--show-toplevel'])).trim();
  } catch {
    return empty;
  }

  const report: GitStatusReport = {
    ...empty,
    isRepo: true,
    repoRoot,
    lastDeployedCommit,
  };

  try {
    report.branch = (await runGit(repoRoot, ['rev-parse', '--abbrev-ref', 'HEAD'])).trim();
  } catch {
    report.branch = 'HEAD';
  }

  try {
    const logOut = (await runGit(repoRoot, ['log', '-1', '--format=%H%n%h%n%s'])).trim().split('\n');
    if (logOut[0]) {
      report.headCommit = logOut[0].trim();
      report.headShort = (logOut[1] ?? logOut[0].slice(0, 7)).trim();
      report.headMessage = (logOut[2] ?? '').trim();
    }
  } catch {
    // Repo might have zero commits yet
  }

  // Compute committed-but-not-yet-deployed files since lastDeployedCommit
  if (lastDeployedCommit && report.headCommit && /^[0-9a-f]{7,40}$/i.test(lastDeployedCommit)) {
    try {
      const countOut = await runGit(repoRoot, ['rev-list', '--count', `${lastDeployedCommit}..HEAD`]);
      report.commitsBehindDeploy = Number.parseInt(countOut.trim(), 10) || 0;

      if (report.commitsBehindDeploy > 0) {
        const diffOut = await runGit(repoRoot, ['diff', '--name-status', '-z', `${lastDeployedCommit}..HEAD`]);
        const tokens = diffOut.split('\0').filter(Boolean);
        let i = 0;
        while (i < tokens.length) {
          const status = tokens[i++];
          const file1 = tokens[i++];
          if (!file1) break;
          if (status.startsWith('R') || status.startsWith('C')) {
            const file2 = tokens[i++];
            if (file2) {
              const rel2 = normalizeToLocalRoot(repoRoot, localRoot, file2);
              if (rel2) {
                report.committedUnsynced.push(rel2);
                report.fileStates[rel2] = 'committed-unsynced';
              }
            }
            continue;
          }
          const rel = normalizeToLocalRoot(repoRoot, localRoot, file1);
          if (rel) {
            if (status === 'D') {
              report.deleted.push(rel);
              report.fileStates[rel] = 'deleted';
            } else {
              report.committedUnsynced.push(rel);
              report.fileStates[rel] = 'committed-unsynced';
            }
          }
        }
      }
    } catch {
      // Base commit might not exist (force-push/rebase)
      report.commitsBehindDeploy = 0;
    }
  }

  // Inspect working tree & index status safely with -z porcelain v1
  try {
    const statusOut = await runGit(repoRoot, ['status', '--porcelain=v1', '-uall', '-z']);
    const parts = statusOut.split('\0');
    let i = 0;
    while (i < parts.length) {
      const entry = parts[i++];
      if (!entry || entry.length < 4) continue;
      const x = entry[0];
      const y = entry[1];
      let relRepo = entry.slice(3);
      if (x === 'R' || x === 'C') {
        const renamedTarget = parts[i++];
        if (renamedTarget) relRepo = renamedTarget;
      }
      const rel = normalizeToLocalRoot(repoRoot, localRoot, relRepo);
      if (!rel) continue;

      let state: GitFileState = 'modified';
      if (x === '?' && y === '?') {
        state = 'untracked';
        report.untracked.push(rel);
      } else if (x === 'D' || y === 'D') {
        state = 'deleted';
        if (!report.deleted.includes(rel)) report.deleted.push(rel);
      } else if (y !== ' ') {
        state = 'modified';
        report.modified.push(rel);
      } else if (x !== ' ') {
        state = 'staged';
        report.staged.push(rel);
      }
      // Working tree / staged status takes precedence for UI labeling
      report.fileStates[rel] = state;
    }
  } catch {
    // Non-fatal
  }

  report.committedUnsynced = Array.from(new Set(report.committedUnsynced)).sort();
  report.modified = Array.from(new Set(report.modified)).sort();
  report.staged = Array.from(new Set(report.staged)).sort();
  report.untracked = Array.from(new Set(report.untracked)).sort();
  report.deleted = Array.from(new Set(report.deleted)).sort();

  return report;
}

export async function getGitHeadFileContent(localRoot: string, relativePath: string): Promise<string | null> {
  try {
    const repoRoot = canonicalPath((await runGit(localRoot, ['rev-parse', '--show-toplevel'])).trim());
    const abs = path.resolve(canonicalPath(localRoot), relativePath);
    const repoRel = path.relative(repoRoot, abs).replace(/\\/g, '/');
    if (!repoRel || repoRel.startsWith('..') || repoRel.startsWith('-')) return null;
    return await runGit(repoRoot, ['show', `HEAD:${repoRel}`]);
  } catch {
    return null;
  }
}
