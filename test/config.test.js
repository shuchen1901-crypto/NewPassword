const test = require('node:test');
const assert = require('node:assert/strict');
const { loadConfig } = require('../src/config');

const validEnvironment = () => ({
  HOST: '127.0.0.1',
  PORT: '3000',
  APP_ORIGIN: 'http://localhost:3000',
  DATA_ENCRYPTION_KEY: Buffer.alloc(32, 1).toString('base64'),
  INITIAL_SETUP_SECRET: 'setup-secret-that-is-at-least-thirty-two-characters',
  COOKIE_SECURE: 'false',
});

test('configuration rejects a missing or malformed encryption key', () => {
  assert.throws(() => loadConfig({ ...validEnvironment(), DATA_ENCRYPTION_KEY: '' }), /encryption key/i);
  assert.throws(() => loadConfig({ ...validEnvironment(), DATA_ENCRYPTION_KEY: Buffer.alloc(16).toString('base64') }), /encryption key/i);
});

test('configuration validates bind address, origin, and setup secret', () => {
  assert.throws(() => loadConfig({ ...validEnvironment(), HOST: '0.0.0.0' }), /bind|host/i);
  assert.throws(() => loadConfig({ ...validEnvironment(), APP_ORIGIN: 'https://example.com/path' }), /origin/i);
  assert.throws(() => loadConfig({ ...validEnvironment(), INITIAL_SETUP_SECRET: 'short' }), /INITIAL_SETUP_SECRET/i);
});

test('configuration parses an explicit trusted CORS allowlist', () => {
  const config = loadConfig({
    ...validEnvironment(),
    CORS_ALLOWED_ORIGINS: 'https://portal.example.org,https://admin.example.org',
  });
  assert.deepEqual(config.allowedOrigins, [
    'http://localhost:3000',
    'https://portal.example.org',
    'https://admin.example.org',
  ]);
});

test('configuration normalizes and validates explicitly trusted proxy IP addresses', () => {
  const config = loadConfig({
    ...validEnvironment(),
    TRUSTED_PROXY_ADDRESSES: '127.0.0.1, ::1',
  });
  assert.deepEqual(config.trustedProxyAddresses, ['127.0.0.1', '::1']);
  assert.throws(() => loadConfig({
    ...validEnvironment(),
    TRUSTED_PROXY_ADDRESSES: '127.0.0.1, proxy.example.org',
  }), /TRUSTED_PROXY_ADDRESSES/i);
});
