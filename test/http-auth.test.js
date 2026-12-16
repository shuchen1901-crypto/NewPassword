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
