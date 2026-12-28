import assert from 'node:assert/strict';
import { test } from 'node:test';
import { TransferQueue } from '../electron/services/transferQueue';

const item = { siteId: 'site', relativePath: 'file.txt', direction: 'delete-remote' as const };
function fixture(fail = false) {
  const config = {
    getSite: () => ({ id: 'site', protocol: 'ftp', localRoot: process.cwd(), remoteRoot: '/', folderPairs: [] }),
    getPreferences: () => ({ maxConcurrentTransfers: 1 }),
    removeFileSignature() {}, patchSite() {},
  };
  const pool = {
    connect() { if (fail) throw new Error('offline'); },
    runWithClient: async (_id: string, run: Function) => run({ deleteFile: async () => {} }),
  };
  return new TransferQueue(config as never, pool as never, {} as never, { record() {} } as never);
}

test('paused queue keeps new work paused and retry never revives cancelled jobs', () => {
  const queue = fixture();
  queue.pauseAll();
  const [job] = queue.enqueue([item]);
  assert.equal(job.status, 'paused');
  queue.cancelJob(job.id);
  queue.retryFailed();
  assert.equal(job.status, 'cancelled');
  assert.equal(queue.getTelemetry().paused, true);
});

test('invalid folder pair rejects whole batch without falling back to site root', () => {
  const queue = fixture();
  assert.throws(() => queue.enqueue([item, { ...item, pairId: 'missing' }]), /unavailable/);
  assert.equal(queue.getSnapshot().jobs.length, 0);
});

test('batch completion only advances deployment after every job succeeds', async () => {
  for (const fail of [false, true]) {
    const queue = fixture(fail);
    let completed = 0;
    queue.pauseAll();
    queue.enqueue([item, { ...item, relativePath: 'second.txt' }], () => completed++);
    assert.equal(completed, 0);
    queue.resumeAll();
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(queue.hasPending('site'), false);
    assert.equal(completed, fail ? 0 : 1);
    assert.equal(queue.getTelemetry().failedCount, fail ? 2 : 0);
  }
});

test('a file created after preview prevents a queued remote deletion', async () => {
  const queue = fixture();
  const [job] = queue.enqueue([{ ...item, relativePath: 'package.json', expected: { remoteMtime: 0 } }]);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(job.status, 'failed');
  assert.match(job.error!, /Local file changed/);
});
