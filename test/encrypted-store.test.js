const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { EncryptedStore } = require('../src/store/encrypted-store');

test('encrypted store persists state without writing plaintext and serializes updates', async (t) => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'nanhu-store-'));
  t.after(() => fs.rm(directory, { recursive: true, force: true }));
  const filePath = path.join(directory, 'state.enc');
  const key = Buffer.alloc(32, 7);
  const store = new EncryptedStore({
    filePath,
    key,
    defaultState: { schemaVersion: 1, marker: 'private-marker', count: 0 },
  });
  await store.load();
  await Promise.all(Array.from({ length: 12 }, () => store.update((state) => {
    state.count += 1;
  })));
  assert.equal((await store.read()).count, 12);
  const encryptedBytes = await fs.readFile(filePath);
  assert.equal(encryptedBytes.includes(Buffer.from('private-marker')), false);

  const reloaded = new EncryptedStore({ filePath, key, defaultState: {} });
  assert.equal((await reloaded.load()).count, 12);
});

test('encrypted store rejects tampered ciphertext', async (t) => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'nanhu-store-tamper-'));
  t.after(() => fs.rm(directory, { recursive: true, force: true }));
  const filePath = path.join(directory, 'state.enc');
  const key = Buffer.alloc(32, 9);
  const store = new EncryptedStore({ filePath, key, defaultState: { schemaVersion: 1 } });
  await store.load();
  await fs.appendFile(filePath, Buffer.from('tamper'));
  const reloaded = new EncryptedStore({ filePath, key, defaultState: { schemaVersion: 1 } });
  await assert.rejects(() => reloaded.load(), /integrity|decrypt|tamper|invalid/i);
});
