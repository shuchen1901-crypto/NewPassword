const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { createSystem } = require('../src/app');
const { loadConfig } = require('../src/config');

function envFor(directory) {
  return {
    HOST: '127.0.0.1',
    PORT: '3000',
    APP_ORIGIN: 'http://127.0.0.1',
    DATA_FILE: path.join(directory, 'state.enc'),
    DATA_ENCRYPTION_KEY: Buffer.alloc(32, 4).toString('base64'),
    INITIAL_SETUP_SECRET: 'http-initial-setup-secret-that-is-long-enough',
    COOKIE_SECURE: 'false',
  };
}

async function sendMalformedLogin(baseUrl, config, forwardedFor) {
  return fetch(`${baseUrl}/api/login`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin: config.appOrigin,
      'x-forwarded-for': forwardedFor,
    },
    body: '{invalid-json',
  });
}

test('HTTP registration, login, and manager authorization use secure session cookies', async (t) => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'nanhu-http-auth-'));
  t.after(() => fs.rm(directory, { recursive: true, force: true }));
  const config = loadConfig(envFor(directory));
  const system = await createSystem({ config });
  await new Promise((resolve) => system.server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise((resolve, reject) => system.server.close((error) => error ? reject(error) : resolve())));
  const baseUrl = `http://127.0.0.1:${system.server.address().port}`;

  const registration = await fetch(`${baseUrl}/api/register`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: config.appOrigin },
    body: JSON.stringify({ name: 'Student', email: 'student@example.org', password: 'correct-horse-battery-staple-2026' }),
  });
  assert.equal(registration.status, 201);
  const registered = await registration.json();
  assert.equal(typeof registered.dataKey, 'string');

  const login = await fetch(`${baseUrl}/api/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: config.appOrigin },
    body: JSON.stringify({ email: 'student@example.org', password: 'correct-horse-battery-staple-2026' }),
  });
  assert.equal(login.status, 200);
  assert.equal(login.headers.get('set-cookie')?.includes('HttpOnly'), true);
  const cookies = login.headers.getSetCookie();
  const sessionCookie = cookies.find((cookie) => cookie.startsWith('nanhu_session='));
  const csrfCookie = cookies.find((cookie) => cookie.startsWith('nanhu_csrf='));
  assert.ok(sessionCookie);
  assert.ok(csrfCookie);
  const sessionToken = sessionCookie.split(';')[0].split('=').slice(1).join('=');
  const csrfToken = csrfCookie.split(';')[0].split('=').slice(1).join('=');

  const managerRequest = await fetch(`${baseUrl}/api/courses`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin: config.appOrigin,
      cookie: `nanhu_session=${sessionToken}; nanhu_csrf=${csrfToken}`,
      'x-csrf-token': csrfToken,
    },
    body: JSON.stringify({ title: '陶藝入門', description: '週末陶藝課' }),
  });
  assert.equal(managerRequest.status, 403);
  assert.equal((await managerRequest.json()).error.code, 'FORBIDDEN');
});

test('trusted proxy client addresses have independent login rate-limit buckets', async (t) => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'nanhu-http-proxy-limit-'));
  t.after(() => fs.rm(directory, { recursive: true, force: true }));
  const config = loadConfig({ ...envFor(directory), TRUSTED_PROXY_ADDRESSES: '127.0.0.1' });
  const system = await createSystem({ config });
  await new Promise((resolve) => system.server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise((resolve, reject) => system.server.close((error) => error ? reject(error) : resolve())));
  const baseUrl = `http://127.0.0.1:${system.server.address().port}`;

  for (let attempt = 0; attempt < 10; attempt += 1) {
    const response = await sendMalformedLogin(baseUrl, config, '198.51.100.10');
    assert.equal(response.status, 400);
  }
  assert.equal((await sendMalformedLogin(baseUrl, config, '198.51.100.10')).status, 429);
  assert.equal((await sendMalformedLogin(baseUrl, config, '198.51.100.11')).status, 400);
});

test('untrusted forwarded addresses cannot bypass the login rate limit', async (t) => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'nanhu-http-untrusted-proxy-'));
  t.after(() => fs.rm(directory, { recursive: true, force: true }));
  const config = loadConfig(envFor(directory));
  const system = await createSystem({ config });
  await new Promise((resolve) => system.server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise((resolve, reject) => system.server.close((error) => error ? reject(error) : resolve())));
  const baseUrl = `http://127.0.0.1:${system.server.address().port}`;

  for (let attempt = 0; attempt < 10; attempt += 1) {
    const response = await sendMalformedLogin(baseUrl, config, '198.51.100.20');
    assert.equal(response.status, 400);
  }
  assert.equal((await sendMalformedLogin(baseUrl, config, '198.51.100.21')).status, 429);
});
