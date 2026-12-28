import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { inspectGitStatus } from '../electron/services/gitService';

test('inspectGitStatus identifies committed-unsynced, modified, and untracked files', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'remoftp-git-'));
  const git = (args: string[]) =>
    execFileSync('git', args, { cwd: dir, encoding: 'utf8', windowsHide: true }).trim();

  try {
    git(['init']);
    git(['config', 'user.email', 'test@remoftp.local']);
    git(['config', 'user.name', 'RemoFTP Test']);

    fs.writeFileSync(path.join(dir, 'a.txt'), 'v1');
    git(['add', 'a.txt']);
    git(['commit', '-m', 'initial']);
    const deploySha = git(['rev-parse', 'HEAD']);

    // Commit a second file (committed but NOT deployed yet!)
    fs.writeFileSync(path.join(dir, 'b.txt'), 'committed');
    git(['add', 'b.txt']);
    git(['commit', '-m', 'add b']);

    // Modify a.txt without committing
    fs.writeFileSync(path.join(dir, 'a.txt'), 'v2');
    // Add untracked c.txt
    fs.writeFileSync(path.join(dir, 'c.txt'), 'new');

    const report = await inspectGitStatus(dir, deploySha);
    assert.equal(report.isRepo, true);
    assert.equal(report.commitsBehindDeploy, 1);
    assert.deepEqual(report.committedUnsynced, ['b.txt']);
    assert.deepEqual(report.modified, ['a.txt']);
    assert.deepEqual(report.untracked, ['c.txt']);
    git(['mv', 'b.txt', 'new name.txt']);
    const renamed = await inspectGitStatus(dir, deploySha);
    assert.deepEqual(renamed.staged, ['new name.txt']);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
