const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { createLogger } = require('../src/core/logger');
const { AppError } = require('../src/core/errors');
const { createApplication } = require('../src/server');
const { createSystem } = require('../src/app');
const { loadConfig } = require('../src/config');

test('runtime logger writes leveled JSON with allow-listed non-sensitive fields', () => {
  const writes = [];
  const logger = createLogger({
    now: () => new Date('2026-12-16T12:00:00.000Z'),
    writeLine: (line, level) => writes.push({ line, level }),
  });

  logger.debug({ event: 'health.probe', traceId: 'trace-12345678' });
  logger.info({ event: 'application.started' });
  logger.warn({ event: 'http.request.failed', code: 'FORBIDDEN', method: 'POST', statusCode: 403 });
  logger.error({
    event: 'http.request.failed', traceId: 'trace-87654321', code: 'INTERNAL_ERROR',
    method: 'GET', statusCode: 500, email: 'student@example.org', password: 'do-not-log', token: 'secret-token',
    message: 'private message',
  });

  assert.deepEqual(writes.map((write) => write.level), ['debug', 'info', 'warn', 'error']);
  const records = writes.map((write) => JSON.parse(write.line));
  assert.deepEqual(records[0], {
    timestamp: '2026-12-16T12:00:00.000Z', level: 'debug', event: 'health.probe', traceId: 'trace-12345678',
  });
  assert.equal(records[2].statusCode, 403);
  assert.equal(records[3].code, 'INTERNAL_ERROR');
  assert.equal('email' in records[3], false);
  assert.equal('password' in records[3], false);
  assert.equal('token' in records[3], false);
  assert.equal('message' in records[3], false);
  assert.equal(writes.some((write) => /student@example\.org|do-not-log|secret-token|private message/.test(write.line)), false);
});

test('runtime logger rejects line-breaking event labels', () => {
  const writes = [];
  const logger = createLogger({ writeLine: (line) => writes.push(JSON.parse(line)) });
  logger.info({ event: 'http.request\nlevel=error' });
  assert.equal(Object.hasOwn(writes[0], 'event'), false);
});

test('HTTP failures use warning/error levels and log only safe request metadata', async (t) => {
  const entries = [];
  const logger = {
    warn: (fields) => entries.push({ level: 'warn', fields }),
    error: (fields) => entries.push({ level: 'error', fields }),
  };
  const server = createApplication({
    config: { allowedOrigins: [], appOrigin: 'http://127.0.0.1', version: 'test' },
    services: {
      logger,
      handleRequest: async (request) => {
        if (request.url === '/api/internal') throw new Error('private@example.org secret-token');
        throw new AppError('FORBIDDEN', 'private@example.org secret-token');
      },
    },
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve())));

  const response = await fetch(`http://127.0.0.1:${server.address().port}/api/private`);
  assert.equal(response.status, 403);
  assert.equal(entries.length, 1);
  assert.equal(entries[0].level, 'warn');
  assert.deepEqual(entries[0].fields, {
    event: 'http.request.failed',
    traceId: response.headers.get('x-trace-id'),
    code: 'FORBIDDEN',
    method: 'GET',
    statusCode: 403,
  });
  const internalFailure = await fetch(`http://127.0.0.1:${server.address().port}/api/internal`);
  assert.equal(internalFailure.status, 500);
  assert.equal(entries.length, 2);
  assert.equal(entries[1].level, 'error');
  assert.equal(entries[1].fields.code, 'INTERNAL_ERROR');
  assert.equal(entries[1].fields.statusCode, 500);
  assert.doesNotMatch(JSON.stringify(entries), /private@example\.org|secret-token/);
});

test('real API authentication failures are logged with safe request metadata', async (t) => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'nanhu-api-log-'));
  t.after(() => fs.rm(directory, { recursive: true, force: true }));
  const entries = [];
  const logger = {
    warn: (fields) => entries.push({ level: 'warn', ...fields }),
    error: (fields) => entries.push({ level: 'error', ...fields }),
  };
  const config = loadConfig({
    HOST: '127.0.0.1',
    PORT: '3000',
    APP_ORIGIN: 'http://127.0.0.1',
    DATA_FILE: path.join(directory, 'state.enc'),
    DATA_ENCRYPTION_KEY: Buffer.alloc(32, 9).toString('base64'),
    INITIAL_SETUP_SECRET: 'api-logging-initial-setup-secret-2026',
    COOKIE_SECURE: 'false',
  });
  const system = await createSystem({ config, dependencies: { logger } });
  await new Promise((resolve) => system.server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise((resolve, reject) => system.server.close((error) => error ? reject(error) : resolve())));

  const response = await fetch(`http://127.0.0.1:${system.server.address().port}/api/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: config.appOrigin },
    body: JSON.stringify({ email: 'private@example.org', password: 'private-password-2026' }),
  });

  assert.equal(response.status, 401);
  assert.equal(entries.length, 1);
  assert.equal(entries[0].level, 'warn');
  assert.equal(entries[0].event, 'http.request.failed');
  assert.equal(entries[0].code, 'AUTH_REQUIRED');
  assert.equal(entries[0].method, 'POST');
  assert.equal(entries[0].statusCode, 401);
  assert.match(entries[0].traceId, /^[0-9a-f-]{36}$/i);
  assert.equal('email' in entries[0], false);
  assert.equal('password' in entries[0], false);
});
