import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { SecretVault, createAesTestBackend } from '../electron/security/vault';

test('SecretVault encrypts secrets with zero plaintext on disk', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'remoftp-vault-'));
  try {
    const vault = new SecretVault(dir, createAesTestBackend('unit-test-key'));
    const secret = 'UltraSecret!Pass#2026';
    vault.setSecret('site:abc:password', secret);

    const diskContent = fs.readFileSync(path.join(dir, 'vault.enc.json'), 'utf8');
    assert.equal(diskContent.includes(secret), false, 'Plaintext secret must never exist on disk');

    const reloaded = new SecretVault(dir, createAesTestBackend('unit-test-key'));
    assert.equal(reloaded.getSecret('site:abc:password'), secret);

    reloaded.deleteByPrefix('site:abc:');
    assert.equal(reloaded.hasSecret('site:abc:password'), false);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('SecretVault refuses to write when backend unavailable', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'remoftp-vault-fail-'));
  try {
    const vault = new SecretVault(dir, {
      name: 'Disabled',
      isAvailable: () => false,
      encrypt: () => '',
      decrypt: () => '',
    });
    assert.throws(() => vault.setSecret('k', 'v'));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
