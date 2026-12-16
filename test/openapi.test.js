const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { createSystem } = require('../src/app');
const { loadConfig } = require('../src/config');

test('serves an OpenAPI contract and an interactive API console asset', async (t) => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'nanhu-openapi-'));
  t.after(() => fs.rm(directory, { recursive: true, force: true }));
  const config = loadConfig({
    HOST: '127.0.0.1',
    PORT: '3000',
    APP_ORIGIN: 'http://127.0.0.1',
    DATA_FILE: path.join(directory, 'state.enc'),
    DATA_ENCRYPTION_KEY: Buffer.alloc(32, 11).toString('base64'),
    INITIAL_SETUP_SECRET: 'openapi-initial-setup-secret-that-is-long-enough',
    COOKIE_SECURE: 'false',
  });
  const system = await createSystem({ config });
  await new Promise((resolve) => system.server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise((resolve, reject) => system.server.close((error) => error ? reject(error) : resolve())));
  const baseUrl = `http://127.0.0.1:${system.server.address().port}`;
  const specResponse = await fetch(`${baseUrl}/openapi.yaml`);
  assert.equal(specResponse.status, 200);
  const spec = await specResponse.text();
  assert.match(spec, /openapi: 3\.1\.0/);
  assert.match(spec, /\/api\/register:/);
  assert.match(spec, /\/api\/enrollments:/);
  const consoleResponse = await fetch(`${baseUrl}/api-console.html`);
  assert.equal(consoleResponse.status, 200);
  assert.match(await consoleResponse.text(), /openapi\.yaml/);
  const consoleScriptResponse = await fetch(`${baseUrl}/api-console.js`);
  assert.equal(consoleScriptResponse.status, 200);
  const consoleScript = await consoleScriptResponse.text();
  assert.match(consoleScript, /same-origin/);
  assert.doesNotMatch(consoleScript, /\.innerHTML\s*=/);
});
