import assert from 'node:assert/strict';
import { test } from 'node:test';
import { IgnoreMatcher } from '../electron/services/ignoreMatcher';
import {
  buildSyncPlan,
  computeSyncComparison,
  resolveDuplicateAction,
} from '../electron/services/syncEngine';
import type { SiteConfig } from '../electron/types';

const site: SiteConfig = {
  id: 'site_1',
  name: 'Test',
  group: 'G',
  protocol: 'sftp',
  host: 'example.com',
  port: 22,
  username: 'u',
  authMethod: 'password',
  localRoot: '/proj',
  remoteRoot: '/public_html',
  environment: 'dev',
  defaultConflictPolicy: 'newer',
  autoWatch: false,
  respectGitignore: true,
  customIgnores: [],
  protectSensitive: true,
  passiveMode: true,
  strictTls: true,
  clockOffsetSeconds: 3600, // host clock 1h ahead
  autoDetectClockOffset: true,
  maxConnections: 3,
  encoding: 'utf8',
  backupBeforeOverwrite: true,
  createdAt: '',
  updatedAt: '',
};

test('resolveDuplicateAction handles all conflict policies accurately', () => {
  const oldT = 1_700_000_000_000;
  const newT = oldT + 60_000;

  assert.equal(resolveDuplicateAction('upload', 'newer', 10, newT, 10, oldT).action, 'upload');
  assert.equal(resolveDuplicateAction('upload', 'newer', 10, oldT, 10, newT).action, 'skip');
  assert.equal(resolveDuplicateAction('upload', 'older', 10, oldT, 10, newT).action, 'upload');
  assert.equal(resolveDuplicateAction('upload', 'size-diff', 12, oldT, 10, newT).action, 'upload');
  assert.equal(resolveDuplicateAction('upload', 'size-diff', 10, newT, 10, oldT).action, 'skip');
  assert.equal(resolveDuplicateAction('upload', 'overwrite', 10, oldT, 10, newT).action, 'upload');
  assert.equal(resolveDuplicateAction('upload', 'skip', 10, newT, 10, oldT).action, 'skip');
  assert.equal(resolveDuplicateAction('upload', 'rename', 10, newT, 10, oldT).action, 'rename-upload');
  assert.equal(resolveDuplicateAction('upload', 'ask', 10, newT, 10, oldT).action, 'ask');
});

test('computeSyncComparison adjusts server clock offset and blocks sensitive files', () => {
  const baseTime = 1_700_000_000_000;
  const scan = computeSyncComparison({
    site,
    localFiles: [
      { relativePath: 'src/app.ts', size: 100, mtime: baseTime + 30_000, sensitive: false },
      { relativePath: '.env', size: 50, mtime: baseTime + 30_000, sensitive: true },
      { relativePath: 'src/committed.ts', size: 80, mtime: baseTime, sensitive: false },
    ],
    remoteEntries: [
      // Host clock is +3600s ahead, so baseTime + 3600_000 equals baseTime!
      { name: 'app.ts', path: '/public_html/src/app.ts', type: 'file', size: 100, modifiedAt: baseTime + 3_600_000 },
      { name: 'extra.txt', path: '/public_html/extra.txt', type: 'file', size: 20, modifiedAt: baseTime + 3_600_000 },
    ],
    remoteConnected: true,
    git: {
      isRepo: true,
      commitsBehindDeploy: 1,
      committedUnsynced: ['src/committed.ts'],
      modified: [],
      staged: [],
      untracked: [],
      deleted: [],
      fileStates: { 'src/committed.ts': 'committed-unsynced' },
    },
    baseline: {},
    matcher: new IgnoreMatcher([], true),
  });

  const appItem = scan.items.find((i) => i.relativePath === 'src/app.ts');
  assert.equal(appItem?.status, 'local-modified');
  assert.equal(scan.counts.committedUnsynced, 1);
  assert.equal(scan.counts.sensitiveBlocked, 1);

  // Push plan shields .env by default
  const pushPlan = buildSyncPlan(scan, 'push', 'newer');
  assert.equal(pushPlan.items.find((i) => i.relativePath === '.env')?.action, 'skip');
  assert.equal(pushPlan.items.find((i) => i.relativePath === 'src/app.ts')?.action, 'upload');

  // Committed-only plan uploads strictly src/committed.ts
  const gitPlan = buildSyncPlan(scan, 'committed', 'newer');
  assert.deepEqual(gitPlan.items.map((i) => i.relativePath), ['src/committed.ts']);

  // Mirror plan deletes extra remote file
  const mirrorPlan = buildSyncPlan(scan, 'mirror', 'overwrite');
  assert.equal(mirrorPlan.items.find((i) => i.relativePath === 'extra.txt')?.action, 'delete-remote');
});
