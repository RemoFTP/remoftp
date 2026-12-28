import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { IgnoreMatcher } from '../electron/services/ignoreMatcher';
import {
  buildSyncPlan,
  computeSyncComparison,
  resolveDuplicateAction,
  runPairsScan,
  walkLocalProject,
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
  folderPairs: [],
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

test('runPairsScan refuses to scan whole host when no folderPairs exist and scopes scans strictly to pairs', async () => {
  let remoteCalls = 0;
  const emptyRes = await runPairsScan({
    site,
    remoteConnected: true,
    baseline: {},
    listRemoteRecursive: async () => {
      remoteCalls++;
      return [];
    },
  });
  assert.equal(emptyRes.needsPairSelection, true);
  assert.equal(remoteCalls, 0, 'Must NEVER scan entire remote host when no folder pairs are defined');

  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'remoftp-pairs-'));
  try {
    const p1 = path.join(tmp, 'theme');
    const p2 = path.join(tmp, 'api');
    fs.mkdirSync(p1, { recursive: true });
    fs.mkdirSync(p2, { recursive: true });
    fs.writeFileSync(path.join(p1, 'style.css'), 'body{}');
    fs.writeFileSync(path.join(p2, 'index.php'), '<?php');

    const requestedDirs: string[] = [];
    const pairedSite: SiteConfig = {
      ...site,
      clockOffsetSeconds: 0,
      folderPairs: [
        { id: 'pair_theme', label: 'Theme', localPath: p1, remotePath: '/public_html/theme', enabled: true },
        { id: 'pair_api', label: 'API', localPath: p2, remotePath: '/public_html/api', enabled: false },
      ],
    };

    const res = await runPairsScan({
      site: pairedSite,
      remoteConnected: true,
      baseline: {},
      listRemoteRecursive: async (dir) => {
        requestedDirs.push(dir);
        return [];
      },
    });
    assert.deepEqual(requestedDirs, ['/public_html/theme'], 'Only enabled pairs should be scanned');
    assert.equal(res.pairSummaries.length, 2);
    assert.equal(res.pairSummaries[0].totalChanged, 1);
    assert.equal(res.pairSummaries[1].scanned, false);

    // Pair-scoped sync plan isolates strictly to requested pairId
    const plan = buildSyncPlan(res, 'push', 'newer', { pairIds: ['pair_theme'] });
    assert.equal(plan.items.length, 1);
    assert.equal(plan.items[0].pairId, 'pair_theme');
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('missing local folders cannot generate mirror deletes', async () => {
  const scan = await runPairsScan({
    site: { ...site, folderPairs: [{ id: 'pair_x', label: 'X', localPath: '', remotePath: '/www', enabled: true }] },
    baseline: {}, remoteConnected: true,
    listRemoteRecursive: async () => { throw new Error('unexpected remote request'); },
  });
  assert.equal(scan.pairSummaries[0].error, 'Local folder not found');
  assert.equal(buildSyncPlan(scan, 'mirror', 'overwrite').items.length, 0);
});

test('partial local and remote scans never become actionable plans', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'remo-incomplete-'));
  try {
    fs.writeFileSync(path.join(dir, 'file'), 'sample');
    assert.throws(() => walkLocalProject(dir, new IgnoreMatcher([], true), 0), /limit/);
    const scan = await runPairsScan({
      site: { ...site, folderPairs: [{ id: 'pair_x', label: 'X', localPath: dir, remotePath: '/www', enabled: true }] },
      baseline: {}, remoteConnected: true,
      listRemoteRecursive: async () => { throw new Error('550 Access denied'); },
    });
    assert.match(scan.pairSummaries[0].error!, /550/);
    assert.equal(buildSyncPlan(scan, 'push', 'overwrite').items.length, 0);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('clock-adjusted baseline suppresses repeat transfers and detects same-size edits on both sides', () => {
  const compare = (delta: number) => computeSyncComparison({
    site, remoteConnected: true, matcher: new IgnoreMatcher([], true),
    localFiles: [{ relativePath: 'a', size: 8, mtime: 10000 + delta, sensitive: false }],
    remoteEntries: [{ name: 'a', path: '/public_html/a', type: 'file', size: 8, modifiedAt: 3680000 + delta }],
    git: { isRepo: false, commitsBehindDeploy: 0, committedUnsynced: [], modified: [], staged: [], untracked: [], deleted: [], fileStates: {} },
    baseline: { a: { size: 8, localMtime: 10000, remoteMtime: 3680000, syncedAt: 90000 } },
  });
  assert.equal(compare(0).items.length, 0);
  assert.equal(compare(5000).items[0].status, 'conflict');
  assert.equal(buildSyncPlan(compare(5000), 'mirror', 'overwrite', { selectedPaths: [] }).items.length, 0);
});
