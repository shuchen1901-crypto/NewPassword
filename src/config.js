'use strict';

const fs = require('node:fs');
const { isIP } = require('node:net');
const path = require('node:path');

function parseBoolean(value, fallback, label) {
  if (value === undefined || value === '') return fallback;
  if (value === 'true') return true;
  if (value === 'false') return false;
  throw new TypeError(`${label} must be true or false.`);
}

function parseOrigin(value, label) {
  let url;
  try {
    url = new URL(value);
  } catch {
    throw new TypeError(`${label} must be a valid http or https origin.`);
  }
  if (!['http:', 'https:'].includes(url.protocol) || url.origin !== value.replace(/\/$/, '')
    || url.username || url.password || url.pathname !== '/' || url.search || url.hash) {
    throw new TypeError(`${label} must be an origin without a path or credentials.`);
  }
  if (url.protocol === 'http:' && !['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)) {
    throw new TypeError(`${label} must use https outside localhost.`);
  }
  return url.origin;
}

function normalizeIpAddress(value) {
  if (typeof value !== 'string') return null;
  let address = value.trim().toLowerCase();
  if (address.startsWith('::ffff:') && isIP(address.slice(7)) === 4) address = address.slice(7);
  return isIP(address) ? address : null;
}

function parseTrustedProxyAddresses(value = '') {
  const addresses = value.split(',').map((item) => item.trim()).filter(Boolean);
  const normalized = addresses.map(normalizeIpAddress);
  if (normalized.some((address) => !address)) {
    throw new TypeError('TRUSTED_PROXY_ADDRESSES must contain only valid IP addresses.');
  }
  return [...new Set(normalized)];
}

function loadConfig(env = process.env, options = {}) {
  const rootDir = path.resolve(options.rootDir || path.join(__dirname, '..'));
  const host = env.HOST || '127.0.0.1';
  if (!/^(localhost|127\.0\.0\.1|\[::1\])$/.test(host)) {
    throw new TypeError('HOST must bind to a local interface; configure a trusted reverse proxy for external access.');
  }
  const port = Number(env.PORT || 3000);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new TypeError('PORT must be between 1 and 65535.');
  const appOrigin = parseOrigin(env.APP_ORIGIN || `http://localhost:${port}`, 'APP_ORIGIN');
  const rawKey = env.DATA_ENCRYPTION_KEY || '';
  const encryptionKey = Buffer.from(rawKey, 'base64');
  if (encryptionKey.length !== 32 || encryptionKey.toString('base64').replace(/=+$/, '') !== rawKey.trim().replace(/=+$/, '')) {
    throw new TypeError('DATA_ENCRYPTION_KEY must be a base64-encoded 32-byte encryption key.');
  }
  const setupSecret = env.INITIAL_SETUP_SECRET || '';
  if (setupSecret.length < 32) throw new TypeError('INITIAL_SETUP_SECRET must contain at least 32 characters.');
  const secureCookies = parseBoolean(env.COOKIE_SECURE, env.NODE_ENV === 'production', 'COOKIE_SECURE');
  if (env.NODE_ENV === 'production' && !secureCookies) throw new TypeError('COOKIE_SECURE must be true in production.');

  const extraOrigins = (env.CORS_ALLOWED_ORIGINS || '')
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean)
    .map((item) => parseOrigin(item, 'CORS_ALLOWED_ORIGINS'));
  const allowedOrigins = [...new Set([appOrigin, ...extraOrigins])];
  const trustedProxyAddresses = parseTrustedProxyAddresses(env.TRUSTED_PROXY_ADDRESSES || '');
  const maxBodyBytes = Number(env.MAX_BODY_BYTES || 65_536);
  if (!Number.isInteger(maxBodyBytes) || maxBodyBytes < 1_024 || maxBodyBytes > 1_048_576) {
    throw new TypeError('MAX_BODY_BYTES must be between 1024 and 1048576.');
  }
  const maxStoreBytes = Number(env.MAX_STORE_BYTES || 10 * 1024 * 1024);
  if (!Number.isInteger(maxStoreBytes) || maxStoreBytes < 1_024 || maxStoreBytes > 100 * 1024 * 1024) {
    throw new TypeError('MAX_STORE_BYTES must be between 1024 and 104857600.');
  }
  let version = '0.1.0';
  try {
    version = fs.readFileSync(path.join(rootDir, 'VERSION'), 'utf8').trim() || version;
  } catch {
    // A packaged application may supply APP_VERSION instead of a repository VERSION file.
  }

  return Object.freeze({
    rootDir,
    host,
    port,
    appOrigin,
    allowedOrigins,
    trustedProxyAddresses,
    encryptionKey,
    setupSecret,
    secureCookies,
    dataFile: path.resolve(rootDir, env.DATA_FILE || './data/nanhu-state.enc'),
    maxBodyBytes,
    maxStoreBytes,
    sessionTtlMs: 4 * 60 * 60 * 1000,
    version: env.APP_VERSION || version,
    nodeEnv: env.NODE_ENV || 'development',
  });
}

module.exports = { loadConfig, parseOrigin };
