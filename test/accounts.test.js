const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { EncryptedStore } = require('../src/store/encrypted-store');
const { createInitialState } = require('../src/store/initial-state');
const { EventBus } = require('../src/core/event-bus');
const { PermissionCatalog } = require('../src/security/permissions');
const { SessionService } = require('../src/security/sessions');
const { AccountsService } = require('../src/services/accounts');

async function context(t) {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'nanhu-accounts-'));
  t.after(() => fs.rm(directory, { recursive: true, force: true }));
  const rootKey = Buffer.alloc(32, 3);
  const store = new EncryptedStore({
    filePath: path.join(directory, 'state.enc'),
    key: rootKey,
    defaultState: createInitialState(),
  });
  await store.load();
  const permissionCatalog = new PermissionCatalog();
  const sessionService = new SessionService({ store, rootKey, permissionCatalog, ttlMs: 60_000 });
  const accounts = new AccountsService({
    store,
    rootKey,
    sessionService,
    eventBus: new EventBus(),
    permissionCatalog,
    setupSecret: 'nanhu-initial-setup-secret-that-is-long-enough',
  });
  return { accounts, store, sessionService };
}

test('student registration stores only encrypted profile data and returns a one-time data key', async (t) => {
  const { accounts, store } = await context(t);
  const result = await accounts.registerStudent({
    name: '林怡君',
    email: 'YiJun@example.org',
    password: 'correct-horse-battery-staple-2026',
  });
  assert.equal(result.account.role, 'student');
  assert.equal(result.account.email, 'yijun@example.org');
  assert.match(result.dataKey, /^[A-Za-z0-9_-]{40,}$/);
  assert.equal(result.recoveryKey, undefined);
  const state = await store.read();
  assert.equal(state.accounts.length, 1);
  assert.equal(JSON.stringify(state).includes('yijun@example.org'), false);
  assert.equal(JSON.stringify(state).includes('林怡君'), false);
  assert.equal(JSON.stringify(state).includes(result.dataKey), false);
  assert.equal(state.accounts[0].role, 'student');
});

test('registration rejects a duplicate normalized email without creating another account', async (t) => {
  const { accounts, store } = await context(t);
  const input = { name: 'Student', email: 'Student@example.org', password: 'correct-horse-battery-staple-2026' };
  await accounts.registerStudent(input);
  await assert.rejects(
    () => accounts.registerStudent({ ...input, email: ' student@EXAMPLE.org ' }),
    (error) => error.code === 'CONFLICT',
  );
  assert.equal((await store.read()).accounts.length, 1);
});

test('manager bootstrap closes after one manager and cannot be used by a wrong secret', async (t) => {
  const { accounts, store } = await context(t);
  await assert.rejects(
    () => accounts.bootstrapManager({ setupSecret: 'wrong-secret', name: 'Manager', email: 'manager@example.org', password: 'correct-horse-battery-staple-2026' }),
    (error) => error.code === 'FORBIDDEN',
  );
  const first = await accounts.bootstrapManager({
    setupSecret: 'nanhu-initial-setup-secret-that-is-long-enough',
    name: '業管人員',
    email: 'manager@example.org',
    password: 'manager-password-with-enough-length-2026',
  });
  assert.equal(first.account.role, 'course_manager');
  await assert.rejects(
    () => accounts.bootstrapManager({ setupSecret: 'nanhu-initial-setup-secret-that-is-long-enough', name: 'Another', email: 'another@example.org', password: 'manager-password-with-enough-length-2026' }),
    (error) => error.code === 'SETUP_CLOSED',
  );
  assert.equal((await store.read()).accounts.filter((account) => account.role === 'course_manager').length, 1);
});

test('login issues a short-lived session token and logout invalidates it', async (t) => {
  const { accounts, sessionService } = await context(t);
  await accounts.registerStudent({ name: 'Student', email: 'student@example.org', password: 'correct-horse-battery-staple-2026' });
  await assert.rejects(
    () => accounts.login({ email: 'student@example.org', password: 'incorrect-password-2026' }),
    (error) => error.code === 'AUTH_REQUIRED',
  );
  const login = await accounts.login({ email: 'STUDENT@example.org', password: 'correct-horse-battery-staple-2026' });
  const principal = await sessionService.authenticate(login.token);
  assert.equal(principal.role, 'student');
  assert.equal(principal.email, 'student@example.org');
  assert.equal(sessionService.verifyCsrf(principal, login.csrfToken), true);
  assert.equal(sessionService.verifyCsrf(principal, 'wrong-csrf'), false);
  await sessionService.revoke(login.token);
  await assert.rejects(() => sessionService.authenticate(login.token), (error) => error.code === 'AUTH_REQUIRED');
});
