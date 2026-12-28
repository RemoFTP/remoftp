import assert from 'node:assert/strict';
import path from 'node:path';
import { test } from 'node:test';
import {
  joinRemotePath,
  redactSensitiveText,
  resolveSafeLocalPath,
  sanitizeRemotePath,
  validateChmod,
  validateSiteInput,
} from '../electron/security/validator';

test('sanitizeRemotePath normalizes slashes and prevents escape above root', () => {
  assert.equal(sanitizeRemotePath('/../../etc/passwd'), '/etc/passwd');
  assert.equal(sanitizeRemotePath('public_html\\assets/../css/style.css'), '/public_html/css/style.css');
  assert.equal(sanitizeRemotePath(''), '/');
  assert.throws(() => sanitizeRemotePath('/bad\0path'));
  assert.throws(() => sanitizeRemotePath('/bad\npath'));
});

test('joinRemotePath safely combines segments', () => {
  assert.equal(joinRemotePath('/public_html', 'assets', 'app.js'), '/public_html/assets/app.js');
  assert.equal(joinRemotePath('/', 'index.php'), '/index.php');
});

test('resolveSafeLocalPath blocks traversal and absolute escape', () => {
  const root = path.resolve('/tmp/remoftp-project');
  const ok = resolveSafeLocalPath(root, 'src/index.ts');
  assert.equal(ok, path.join(root, 'src', 'index.ts'));
  assert.throws(() => resolveSafeLocalPath(root, '../../etc/passwd'));
  assert.throws(() => resolveSafeLocalPath(root, path.resolve('/etc/passwd')));
  assert.throws(() => resolveSafeLocalPath(root, 'C:\\Windows\\System32\\cmd.exe'));
});

test('validateSiteInput validates protocol, host, port, and defaults', () => {
  const valid = validateSiteInput({
    name: 'Prod Web',
    protocol: 'sftp',
    host: 'example.com',
    port: 22,
    username: 'deploy',
    localRoot: 'C:\\code\\site',
    remoteRoot: '/var/www',
    environment: 'prod',
  });
  assert.equal(valid.port, 22);
  assert.equal(valid.environment, 'prod');
  assert.equal(valid.protectSensitive, true);

  assert.throws(() => validateSiteInput({ name: 'Bad', protocol: 'sftp', host: 'bad host/name', port: 22 }));
  assert.throws(() => validateSiteInput({ name: 'BadPort', protocol: 'ftp', host: 'example.com', port: 99999 }));
  assert.throws(() => validateSiteInput({ name: 'BadProto', protocol: 'telnet', host: 'example.com', port: 23 }));
});

test('redactSensitiveText scrubs credentials and private keys', () => {
  assert.equal(redactSensitiveText('PASS superSecret123'), 'PASS [REDACTED]');
  assert.equal(redactSensitiveText('password=myPass123'), 'password=[REDACTED]');
  assert.equal(redactSensitiveText('ftp://admin:hunter2@host.com/a'), 'ftp://admin:[REDACTED]@host.com/a');
  const key = '-----BEGIN OPENSSH PRIVATE KEY-----\nAAAA\n-----END OPENSSH PRIVATE KEY-----';
  assert.equal(redactSensitiveText(key), '[PRIVATE KEY REDACTED]');
});

test('validateChmod accepts valid octal strings only', () => {
  assert.equal(validateChmod('755'), '0755');
  assert.equal(validateChmod('0644'), '0644');
  assert.throws(() => validateChmod('999'));
  assert.throws(() => validateChmod('755; rm -rf /'));
});
