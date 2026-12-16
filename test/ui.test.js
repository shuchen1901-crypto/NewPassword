const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { createSystem } = require('../src/app');
const { loadConfig } = require('../src/config');

test('serves the accessible app shell, static assets, and replaceable locale files', async (t) => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'nanhu-ui-'));
  t.after(() => fs.rm(directory, { recursive: true, force: true }));
  const config = loadConfig({
    HOST: '127.0.0.1',
    PORT: '3000',
    APP_ORIGIN: 'http://127.0.0.1',
    DATA_FILE: path.join(directory, 'state.enc'),
    DATA_ENCRYPTION_KEY: Buffer.alloc(32, 6).toString('base64'),
    INITIAL_SETUP_SECRET: 'ui-initial-setup-secret-that-is-long-enough',
    COOKIE_SECURE: 'false',
  });
  const system = await createSystem({ config });
  await new Promise((resolve) => system.server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise((resolve, reject) => system.server.close((error) => error ? reject(error) : resolve())));
  const baseUrl = `http://127.0.0.1:${system.server.address().port}`;

  const page = await fetch(baseUrl);
  assert.equal(page.status, 200);
  const html = await page.text();
  assert.match(html, /<html lang="zh-Hant">/);
  assert.match(html, /<meta name="viewport"/);
  assert.match(html, /id="login-panel"/);
  assert.match(html, /aria-live="polite"/);
  assert.match(html, /id="backup-enabled"/);
  assert.match(html, /id="cors-origins"/);
  assert.match(html, /id="schedule-form"/);

  const script = await fetch(`${baseUrl}/app.js`);
  assert.equal(script.status, 200);
  const scriptText = await script.text();
  assert.doesNotMatch(scriptText, /DATA_ENCRYPTION_KEY|INITIAL_SETUP_SECRET\s*=/);
  assert.doesNotMatch(scriptText, /\.innerHTML\s*=/);
  assert.match(scriptText, /function setAccount\(user, permissions\) \{\s*disconnectPlatformEvents\(\);/);
  assert.match(scriptText, /function disconnectPlatformEvents\(\) \{\s*if \(!platformEvents\) return;\s*platformEvents\.close\(\);\s*platformEvents = null;/);
  const operationHandler = scriptText.match(/platformEvents\.addEventListener\('operation', \(event\) => \{([\s\S]*?)\n  \}\);/);
  assert.ok(operationHandler, 'platform operation event handler should exist');
  assert.match(operationHandler[1], /if \(\['finished', 'error', 'aborted'\]\.includes\(operation\.state\)\) \{\s*void refreshPlatformMetrics\(\)/);

  const locale = await fetch(`${baseUrl}/locales/zh-Hant.json`);
  assert.equal(locale.status, 200);
  assert.equal(locale.headers.get('content-type')?.includes('application/json'), true);
  const traditionalChinese = await locale.json();
  assert.equal(typeof traditionalChinese.appName, 'string');
  const englishResponse = await fetch(`${baseUrl}/locales/en.json`);
  const english = await englishResponse.json();
  assert.deepEqual(Object.keys(english).sort(), Object.keys(traditionalChinese).sort());

  const styles = await fetch(`${baseUrl}/styles.css`);
  assert.equal(styles.status, 200);
  const css = await styles.text();
  assert.match(css, /@media \(max-width: 760px\)/);
  assert.match(css, /prefers-reduced-motion/);

  const traversal = await fetch(`${baseUrl}/%2e%2e/README.md`);
  assert.equal(traversal.status, 404);
});
