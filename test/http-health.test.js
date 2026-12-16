const test = require('node:test');
const assert = require('node:assert/strict');
const { createApplication } = require('../src/server');

test('health endpoint reports service status and version', async (t) => {
  const app = createApplication({
    config: {
      version: '0.1.0',
      allowedOrigins: ['http://127.0.0.1'],
      appOrigin: 'http://127.0.0.1',
    },
    services: { store: { loaded: true } },
  });
  await new Promise((resolve) => app.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise((resolve, reject) => app.close((error) => error ? reject(error) : resolve())));
  const response = await fetch(`http://127.0.0.1:${app.address().port}/health/live`);
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { status: 'ok', version: '0.1.0' });
  assert.equal(response.headers.get('content-security-policy')?.includes("default-src 'self'"), true);
  const ready = await fetch(`http://127.0.0.1:${app.address().port}/health/ready`);
  assert.equal(ready.status, 200);
  assert.deepEqual(await ready.json(), { status: 'ready', version: '0.1.0' });
});
