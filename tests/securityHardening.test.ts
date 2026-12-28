import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { LockManager } from '../electron/security/lockManager';
import { TrustStore, formatHexFingerprint } from '../electron/security/trustStore';
import {
  isDangerousExecutable,
  redactSensitiveText,
  resolveContainedRealPath,
  resolveSafeLocalPath,
  validateQueueItem,
  validateSafeKey,
  validateSiteInput,
} from '../electron/security/validator';
import { SecretVault, createAesTestBackend } from '../electron/security/vault';
import { parseFileZillaXml } from '../electron/services/filezillaImport';
import { isSensitivePath } from '../electron/services/ignoreMatcher';
import { SnapshotService } from '../electron/services/snapshotService';

function makeTmpDir(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'remoftp-sec-'));
}

test('validator blocks prototype pollution keys, ADS, reserved names, and FTP CR/LF passwords', () => {
  assert.throws(() => validateSafeKey('__proto__'));
  assert.throws(() => validateSafeKey('constructor'));
  assert.throws(() => validateSafeKey('prototype'));
  assert.equal(validateSafeKey('site:abc:password'), 'site:abc:password');

  const root = makeTmpDir();
  assert.throws(() => resolveSafeLocalPath(root, 'notes.txt:hidden'));
  if (process.platform === 'win32') {
    assert.throws(() => resolveSafeLocalPath(root, 'CON'));
    assert.throws(() => resolveSafeLocalPath(root, 'sub/NUL.txt'));
  }

  assert.throws(() =>
    validateSiteInput({
      name: 'Evil',
      protocol: 'ftp',
      host: 'example.com',
      port: 21,
      username: 'user',
      password: 'abc\r\nSYST',
    }),
  );

  // maxConnections NaN fallback
  const site = validateSiteInput({
    name: 'Valid',
    protocol: 'sftp',
    host: 'example.com',
    port: 22,
    username: 'deploy',
    maxConnections: 'not-a-number',
  });
  assert.equal(site.maxConnections, 3);

  fs.rmSync(root, { recursive: true, force: true });
});

test('validateQueueItem strictly allows upload/download only and rejects traversal', () => {
  assert.throws(() =>
    validateQueueItem({ siteId: 's1', direction: 'delete-remote', relativePath: 'index.php' }),
  );
  assert.throws(() =>
    validateQueueItem({ siteId: 's1', direction: 'upload', relativePath: '../../etc/passwd' }),
  );
  const ok = validateQueueItem({ siteId: 's1', direction: 'upload', relativePath: 'src/app.ts' });
  assert.equal(ok.direction, 'upload');
  assert.equal(ok.relativePath, 'src/app.ts');
});

test('isDangerousExecutable blocks auto-open of risky Windows extensions', () => {
  assert.equal(isDangerousExecutable('payload.exe'), true);
  assert.equal(isDangerousExecutable('run.ps1'), true);
  assert.equal(isDangerousExecutable('script.bat'), true);
  assert.equal(isDangerousExecutable('index.php'), false);
  assert.equal(isDangerousExecutable('style.css'), false);
});

test('resolveContainedRealPath resolves safely within root and allows non-existent children', () => {
  const root = makeTmpDir();
  const safe = resolveContainedRealPath(root, 'nested/new-file.txt');
  assert.ok(safe.endsWith(path.join('nested', 'new-file.txt')));
  assert.throws(() => resolveContainedRealPath(root, '../escape.txt'));
  fs.rmSync(root, { recursive: true, force: true });
});

test('LockManager uses hardened scrypt and triggers brute-force lockout', () => {
  const dir = makeTmpDir();
  const lock = new LockManager(dir);
  lock.setPassphrase('Str0ng!Passphrase');
  lock.lock();
  assert.equal(lock.isLocked(), true);
  assert.equal(lock.unlock('wrong-1'), false);
  assert.equal(lock.unlock('wrong-2'), false);
  assert.equal(lock.unlock('wrong-3'), false);
  assert.throws(() => lock.unlock('Str0ng!Passphrase'), /Too many failed attempts/);
  assert.ok(lock.getLockoutRemainingSeconds() > 0);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('SecretVault backs up corrupt file instead of wiping and blocks prototype pollution', () => {
  const dir = makeTmpDir();
  const vaultPath = path.join(dir, 'vault.enc.json');
  fs.writeFileSync(vaultPath, '{invalid-json', 'utf8');
  const vault = new SecretVault(dir, createAesTestBackend('test-secret'));
  const files = fs.readdirSync(dir);
  assert.ok(files.some((f) => f.startsWith('vault.enc.json.corrupt-')));
  assert.throws(() => vault.setSecret('__proto__', 'boom'));
  fs.rmSync(dir, { recursive: true, force: true });
});

test('TrustStore formats hex fingerprints cleanly and resists prototype keys', async () => {
  const dir = makeTmpDir();
  assert.equal(formatHexFingerprint('ab12cd34'), 'AB:12:CD:34');
  const store = new TrustStore(dir);
  assert.equal(store.revoke('__proto__'), false);
  let prompts = 0;
  store.setPromptHandler(async () => {
    prompts++;
    return true;
  });
  // Concurrent identical verification requests coalesce into 1 prompt
  const [a, b] = await Promise.all([
    store.verifyOrPrompt({ protocol: 'sftp', host: 'example.com', port: 22, fingerprint: 'AA:BB:CC' }),
    store.verifyOrPrompt({ protocol: 'sftp', host: 'example.com', port: 22, fingerprint: 'AA:BB:CC' }),
  ]);
  assert.equal(a, true);
  assert.equal(b, true);
  assert.equal(prompts, 1);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('SnapshotService persists folder pair remotePath and blocks path traversal', () => {
  const dir = makeTmpDir();
  const svc = new SnapshotService(dir);
  const rec = svc.saveBackup('site_1', 'index.php', 'overwrite', Buffer.from('<?php echo 1;'), {
    pairId: 'pair_api',
    remotePath: '/public_html/api/index.php',
  });
  assert.equal(rec.pairId, 'pair_api');
  assert.equal(rec.remotePath, '/public_html/api/index.php');
  assert.equal(svc.readBackup(rec.id)?.toString('utf8'), '<?php echo 1;');
  assert.throws(() => svc.saveBackup('../escape', 'a.txt', 'overwrite', Buffer.from('x')));
  svc.deleteSiteSnapshots('site_1');
  assert.equal(svc.list('site_1').length, 0);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('redactSensitiveText scrubs Authorization, Cookie, Bearer, and expanded secret paths', () => {
  const out = redactSensitiveText('Authorization: Bearer superSecretToken123\nCookie: sid=xyz\nPASS hunter2');
  assert.ok(!out.includes('superSecretToken123'));
  assert.ok(!out.includes('sid=xyz'));
  assert.ok(!out.includes('hunter2'));
  assert.equal(isSensitivePath('.npmrc'), true);
  assert.equal(isSensitivePath('terraform.tfstate'), true);
  assert.equal(isSensitivePath('service-account-prod.json'), true);
  assert.equal(isSensitivePath('.env.example'), false);
});

test('parseFileZillaXml strips DTD internal subsets and preserves folder groups', () => {
  const xml = `<?xml version="1.0"?>
  <!DOCTYPE FileZilla3 [ <!ENTITY xxe SYSTEM "file:///etc/passwd"> ]>
  <FileZilla3><Servers><Folder>Clients<Server>
    <Host>sftp.example.com</Host><Port>22</Port><Protocol>1</Protocol><User>deploy</User><Name>Prod</Name>
  </Server></Folder></Servers></FileZilla3>`;
  const sites = parseFileZillaXml(xml);
  assert.equal(sites.length, 1);
  assert.equal(sites[0].group, 'Clients');
  assert.equal(sites[0].protocol, 'sftp');
});
