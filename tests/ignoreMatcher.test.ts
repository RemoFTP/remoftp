import assert from 'node:assert/strict';
import { test } from 'node:test';
import { IgnoreMatcher, isSensitivePath } from '../electron/services/ignoreMatcher';

test('IgnoreMatcher handles globs, directories, and negation', () => {
  const matcher = new IgnoreMatcher(['*.log', 'dist/', 'temp/**', '!important.log']);
  assert.equal(matcher.isIgnored('debug.log'), true);
  assert.equal(matcher.isIgnored('nested/error.log'), true);
  assert.equal(matcher.isIgnored('important.log'), false);
  assert.equal(matcher.isIgnored('dist/bundle.js'), true);
  assert.equal(matcher.isIgnored('temp/a/b/c.txt'), true);
  assert.equal(matcher.isIgnored('src/app.ts'), false);
});

test('isSensitivePath shields secrets while allowing .env.example', () => {
  assert.equal(isSensitivePath('.env'), true);
  assert.equal(isSensitivePath('api/.env.production'), true);
  assert.equal(isSensitivePath('certs/server.key'), true);
  assert.equal(isSensitivePath('ssl/cert.pem'), true);
  assert.equal(isSensitivePath('.ssh/id_ed25519'), true);
  assert.equal(isSensitivePath('.env.example'), false);
  assert.equal(isSensitivePath('.env.sample'), false);
  assert.equal(isSensitivePath('src/index.ts'), false);
});
