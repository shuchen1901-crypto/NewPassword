const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { createSystem } = require('../src/app');
const { loadConfig } = require('../src/config');
const { encryptTenantBackup } = require('../src/services/platform');
const { createInitialState } = require('../src/store/initial-state');

async function createHarness(t) {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'nanhu-platform-'));
  t.after(() => fs.rm(directory, { recursive: true, force: true }));
  const config = loadConfig({
    HOST: '127.0.0.1',
    PORT: '3000',
    APP_ORIGIN: 'http://127.0.0.1',
    DATA_FILE: path.join(directory, 'state.enc'),
    DATA_ENCRYPTION_KEY: Buffer.alloc(32, 10).toString('base64'),
    INITIAL_SETUP_SECRET: 'platform-initial-setup-secret-that-is-long-enough',
    COOKIE_SECURE: 'false',
  });
  const system = await createSystem({ config });
  await new Promise((resolve) => system.server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise((resolve, reject) => system.server.close((error) => error ? reject(error) : resolve())));
  const baseUrl = `http://127.0.0.1:${system.server.address().port}`;
  return { config, system, baseUrl };
}

function sessionFrom(response) {
  const cookies = response.headers.getSetCookie();
  const session = cookies.find((cookie) => cookie.startsWith('nanhu_session='));
  const csrf = cookies.find((cookie) => cookie.startsWith('nanhu_csrf='));
  const value = (cookie) => cookie.split(';')[0].split('=').slice(1).join('=');
  return { cookie: `nanhu_session=${value(session)}; nanhu_csrf=${value(csrf)}`, csrf: value(csrf) };
}

async function postJson(baseUrl, config, pathName, body, headers = {}) {
  return fetch(`${baseUrl}${pathName}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: config.appOrigin, ...headers },
    body: JSON.stringify(body),
  });
}

async function managerSession(harness) {
  const { config, baseUrl } = harness;
  const setup = await postJson(baseUrl, config, '/api/setup', {
    setupSecret: config.setupSecret,
    name: '業管',
    email: 'manager@example.org',
    password: 'manager-password-with-enough-length-2026',
  });
  assert.equal(setup.status, 201);
  const login = await postJson(baseUrl, config, '/api/login', {
    email: 'manager@example.org',
    password: 'manager-password-with-enough-length-2026',
  });
  assert.equal(login.status, 200);
  return sessionFrom(login);
}

async function studentSession(harness, email = 'student@example.org') {
  const { config, baseUrl } = harness;
  const registration = await postJson(baseUrl, config, '/api/register', {
    name: '學員',
    email,
    password: 'student-password-with-enough-length-2026',
  });
  assert.equal(registration.status, 201);
  const login = await postJson(baseUrl, config, '/api/login', {
    email,
    password: 'student-password-with-enough-length-2026',
  });
  assert.equal(login.status, 200);
  return sessionFrom(login);
}

test('tenant backup is encrypted, authenticated, and excludes other tenants', () => {
  const key = Buffer.alloc(32, 19);
  const state = createInitialState();
  state.accounts.push(
    { id: 'account-in-scope', tenantId: 'nanhu' },
    { id: 'account-out-of-scope', tenantId: 'other-tenant' },
  );
  const backup = encryptTenantBackup(state, 'nanhu', key);
  assert.equal(backup.subarray(0, 4).toString('ascii'), 'NHCB');
  assert.equal(backup.includes(Buffer.from('account-in-scope')), false);
  assert.equal(backup.includes(Buffer.from('account-out-of-scope')), false);
  const iv = backup.subarray(5, 17);
  const tag = backup.subarray(17, 33);
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAAD(backup.subarray(0, 5));
  decipher.setAuthTag(tag);
  const snapshot = JSON.parse(Buffer.concat([decipher.update(backup.subarray(33)), decipher.final()]).toString('utf8'));
  assert.deepEqual(snapshot.accounts.map((item) => item.id), ['account-in-scope']);
  assert.deepEqual(snapshot.tenants.map((item) => item.id), ['nanhu']);
});

test('notifications are scoped to their account and support read/delete status', async (t) => {
  const harness = await createHarness(t);
  const manager = await managerSession(harness);
  const student = await studentSession(harness);
  const managerHeaders = { cookie: manager.cookie, 'x-csrf-token': manager.csrf };
  const courseResponse = await postJson(harness.baseUrl, harness.config, '/api/courses', {
    title: '書法', description: '書法入門', status: 'published',
  }, managerHeaders);
  assert.equal(courseResponse.status, 201);
  const course = (await courseResponse.json()).course;
  const enrollment = await postJson(harness.baseUrl, harness.config, '/api/enrollments', { courseId: course.id }, {
    cookie: student.cookie,
    'x-csrf-token': student.csrf,
    'idempotency-key': 'notification-enrollment-01',
  });
  assert.equal(enrollment.status, 201);

  const notificationsResponse = await fetch(`${harness.baseUrl}/api/notifications`, { headers: { cookie: student.cookie } });
  assert.equal(notificationsResponse.status, 200);
  const notifications = (await notificationsResponse.json()).notifications;
  assert.equal(notifications.length, 1);
  assert.equal(notifications[0].isRead, false);

  const otherStudent = await studentSession(harness, 'other@example.org');
  const otherNotifications = await fetch(`${harness.baseUrl}/api/notifications`, { headers: { cookie: otherStudent.cookie } });
  assert.deepEqual((await otherNotifications.json()).notifications, []);
  const crossAccount = await fetch(`${harness.baseUrl}/api/notifications/${notifications[0].id}`, {
    method: 'PATCH',
    headers: {
      'content-type': 'application/json',
      origin: harness.config.appOrigin,
      cookie: otherStudent.cookie,
      'x-csrf-token': otherStudent.csrf,
    },
    body: JSON.stringify({ isRead: true }),
  });
  assert.equal(crossAccount.status, 404);

  const marked = await fetch(`${harness.baseUrl}/api/notifications/${notifications[0].id}`, {
    method: 'PATCH',
    headers: {
      'content-type': 'application/json',
      origin: harness.config.appOrigin,
      cookie: student.cookie,
      'x-csrf-token': student.csrf,
    },
    body: JSON.stringify({ isRead: true }),
  });
  assert.equal(marked.status, 200);
  assert.equal((await marked.json()).notification.isRead, true);
  const deleted = await fetch(`${harness.baseUrl}/api/notifications/${notifications[0].id}`, {
    method: 'DELETE',
    headers: { origin: harness.config.appOrigin, cookie: student.cookie, 'x-csrf-token': student.csrf },
  });
  assert.equal(deleted.status, 200);
  assert.equal((await (await fetch(`${harness.baseUrl}/api/notifications`, { headers: { cookie: student.cookie } })).json()).notifications.length, 0);
});

test('tenant status and audit expose operational fields without credentials', async (t) => {
  const harness = await createHarness(t);
  const manager = await managerSession(harness);
  const student = await studentSession(harness);
  const status = await fetch(`${harness.baseUrl}/api/admin/status`, { headers: { cookie: manager.cookie } });
  assert.equal(status.status, 200);
  const payload = await status.json();
  assert.equal(payload.version, '0.1.0');
  assert.equal(typeof payload.memory.heapUsedBytes, 'number');
  assert.equal(JSON.stringify(payload).includes('DATA_ENCRYPTION_KEY'), false);
  assert.equal((await fetch(`${harness.baseUrl}/api/admin/status`, { headers: { cookie: student.cookie } })).status, 403);
  await harness.system.store.update((state) => {
    state.auditLogs.push({ id: 'foreign-audit', tenantId: 'other-tenant', actorId: 'foreign-actor',
      action: 'foreign.tenant.secret', targetId: 'foreign-target', createdAt: new Date().toISOString() });
  });
  const audit = await fetch(`${harness.baseUrl}/api/admin/audit`, { headers: { cookie: manager.cookie } });
  const auditText = await audit.text();
  assert.match(auditText, /manager\.bootstrap/);
  assert.doesNotMatch(auditText, /foreign\.tenant\.secret/);
});

test('backup download setting is audited and restricts downloads to authorized managers', async (t) => {
  const harness = await createHarness(t);
  const manager = await managerSession(harness);
  const student = await studentSession(harness);
  const headers = { cookie: manager.cookie, 'x-csrf-token': manager.csrf };
  assert.equal((await fetch(`${harness.baseUrl}/api/admin/backup`, { headers: { cookie: student.cookie } })).status, 403);
  const disabled = await fetch(`${harness.baseUrl}/api/admin/settings/backup`, {
    method: 'PUT', headers: { 'content-type': 'application/json', origin: harness.config.appOrigin, ...headers },
    body: JSON.stringify({ enabled: false }),
  });
  assert.equal(disabled.status, 200);
  assert.equal((await fetch(`${harness.baseUrl}/api/admin/backup`, { headers: { cookie: manager.cookie } })).status, 403);
  await fetch(`${harness.baseUrl}/api/admin/settings/backup`, {
    method: 'PUT', headers: { 'content-type': 'application/json', origin: harness.config.appOrigin, ...headers },
    body: JSON.stringify({ enabled: true }),
  });
  const backup = await fetch(`${harness.baseUrl}/api/admin/backup`, { headers: { cookie: manager.cookie } });
  assert.equal(backup.status, 200);
  assert.equal(backup.headers.get('content-type'), 'application/octet-stream');
  assert.equal((await backup.arrayBuffer()).byteLength > 33, true);
});

test('CORS management applies an audited allowlist and restores the previous value', async (t) => {
  const harness = await createHarness(t);
  const manager = await managerSession(harness);
  const headers = { 'content-type': 'application/json', origin: harness.config.appOrigin,
    cookie: manager.cookie, 'x-csrf-token': manager.csrf };
  const updated = await fetch(`${harness.baseUrl}/api/admin/settings/cors`, {
    method: 'PUT', headers, body: JSON.stringify({ origins: ['https://portal.example.org'] }),
  });
  assert.equal(updated.status, 200);
  const preflight = await fetch(`${harness.baseUrl}/api/session`, {
    method: 'OPTIONS', headers: { origin: 'https://portal.example.org', 'access-control-request-method': 'GET' },
  });
  assert.equal(preflight.headers.get('access-control-allow-origin'), 'https://portal.example.org');
  const restored = await postJson(harness.baseUrl, harness.config, '/api/admin/settings/cors/rollback', {}, {
    cookie: manager.cookie, 'x-csrf-token': manager.csrf,
  });
  assert.equal(restored.status, 200);
  assert.equal((await restored.json()).origins.includes('https://portal.example.org'), false);
});

test('schedule adapter allows safe tasks and tenant manager cancellation only', async (t) => {
  const harness = await createHarness(t);
  const manager = await managerSession(harness);
  const headers = { cookie: manager.cookie, 'x-csrf-token': manager.csrf };
  const created = await postJson(harness.baseUrl, harness.config, '/api/admin/schedules', {
    task: 'cleanup_expired_sessions', runAt: new Date(Date.now() + 5 * 60_000).toISOString(),
  }, headers);
  assert.equal(created.status, 201);
  const id = (await created.json()).schedule.id;
  await harness.system.store.update((state) => {
    state.schedules.push({ id: '00000000-0000-4000-8000-000000000099', tenantId: 'other-tenant',
      task: 'health_snapshot', runAt: new Date(Date.now() + 5 * 60_000).toISOString(), status: 'scheduled' });
  });
  const foreignCancel = await fetch(`${harness.baseUrl}/api/admin/schedules/00000000-0000-4000-8000-000000000099`, {
    method: 'DELETE', headers: { origin: harness.config.appOrigin, ...headers },
  });
  assert.equal(foreignCancel.status, 404);
  const cancelled = await fetch(`${harness.baseUrl}/api/admin/schedules/${id}`, {
    method: 'DELETE', headers: { origin: harness.config.appOrigin, ...headers },
  });
  assert.equal(cancelled.status, 200);
  const unsafe = await postJson(harness.baseUrl, harness.config, '/api/admin/schedules', {
    task: 'shell.execute', runAt: new Date(Date.now() + 5 * 60_000).toISOString(),
  }, headers);
  assert.equal(unsafe.status, 400);

  await harness.system.store.update((state) => {
    state.sessions.push(
      { id: 'expired-in-scope', tenantId: 'nanhu', expiresAt: '2000-01-01T00:00:00.000Z' },
      { id: 'expired-out-of-scope', tenantId: 'other-tenant', expiresAt: '2000-01-01T00:00:00.000Z' },
    );
  });
  const due = await postJson(harness.baseUrl, harness.config, '/api/admin/schedules', {
    task: 'cleanup_expired_sessions', runAt: new Date(Date.now() + 100).toISOString(),
  }, headers);
  assert.equal(due.status, 201);
  const dueId = (await due.json()).schedule.id;
  await new Promise((resolve) => setTimeout(resolve, 250));
  const state = await harness.system.store.read();
  assert.equal(state.schedules.find((item) => item.id === dueId).status, 'finished');
  assert.equal(state.sessions.some((item) => item.id === 'expired-in-scope'), false);
  assert.equal(state.sessions.some((item) => item.id === 'expired-out-of-scope'), true);
});

test('manager operations remain permission controlled and integrated', async (t) => {
  const harness = await createHarness(t);
  const manager = await managerSession(harness);
  const student = await studentSession(harness);
  const managerHeaders = { cookie: manager.cookie, 'x-csrf-token': manager.csrf };

  const status = await fetch(`${harness.baseUrl}/api/admin/status`, { headers: { cookie: manager.cookie } });
  assert.equal(status.status, 200);
  const statusBody = await status.json();
  assert.equal(statusBody.version, '0.1.0');
  assert.equal(typeof statusBody.memory.heapUsedBytes, 'number');
  assert.equal(JSON.stringify(statusBody).includes('DATA_ENCRYPTION_KEY'), false);

  const deniedStatus = await fetch(`${harness.baseUrl}/api/admin/status`, { headers: { cookie: student.cookie } });
  assert.equal(deniedStatus.status, 403);
  const deniedBackup = await fetch(`${harness.baseUrl}/api/admin/backup`, { headers: { cookie: student.cookie } });
  assert.equal(deniedBackup.status, 403);

  const audit = await fetch(`${harness.baseUrl}/api/admin/audit`, { headers: { cookie: manager.cookie } });
  assert.equal(audit.status, 200);
  const auditText = await audit.text();
  assert.match(auditText, /manager\.bootstrap/);
  assert.doesNotMatch(auditText, /manager@example\.org|manager-password/);

  const backupSetting = await fetch(`${harness.baseUrl}/api/admin/settings/backup`, { headers: { cookie: manager.cookie } });
  assert.deepEqual(await backupSetting.json(), { enabled: true });
  const disabledBackup = await fetch(`${harness.baseUrl}/api/admin/settings/backup`, {
    method: 'PUT',
    headers: { 'content-type': 'application/json', origin: harness.config.appOrigin, ...managerHeaders },
    body: JSON.stringify({ enabled: false }),
  });
  assert.equal(disabledBackup.status, 200);
  assert.equal((await fetch(`${harness.baseUrl}/api/admin/backup`, { headers: { cookie: manager.cookie } })).status, 403);
  const enabledBackup = await fetch(`${harness.baseUrl}/api/admin/settings/backup`, {
    method: 'PUT',
    headers: { 'content-type': 'application/json', origin: harness.config.appOrigin, ...managerHeaders },
    body: JSON.stringify({ enabled: true }),
  });
  assert.equal(enabledBackup.status, 200);

  const backup = await fetch(`${harness.baseUrl}/api/admin/backup`, { headers: { cookie: manager.cookie } });
  assert.equal(backup.status, 200);
  assert.equal(backup.headers.get('content-type'), 'application/octet-stream');
  assert.equal((await backup.arrayBuffer()).byteLength > 33, true);

  const cors = await fetch(`${harness.baseUrl}/api/admin/settings/cors`, { headers: { cookie: manager.cookie } });
  assert.equal(cors.status, 200);
  const updatedCors = await fetch(`${harness.baseUrl}/api/admin/settings/cors`, {
    method: 'PUT',
    headers: { 'content-type': 'application/json', origin: harness.config.appOrigin, ...managerHeaders },
    body: JSON.stringify({ origins: ['https://portal.example.org'] }),
  });
  assert.equal(updatedCors.status, 200);
  const preflight = await fetch(`${harness.baseUrl}/api/session`, {
    method: 'OPTIONS',
    headers: { origin: 'https://portal.example.org', 'access-control-request-method': 'GET' },
  });
  assert.equal(preflight.status, 204);
  assert.equal(preflight.headers.get('access-control-allow-origin'), 'https://portal.example.org');

  const replaceCors = await fetch(`${harness.baseUrl}/api/admin/settings/cors`, {
    method: 'PUT',
    headers: { 'content-type': 'application/json', origin: harness.config.appOrigin, ...managerHeaders },
    body: JSON.stringify({ origins: ['https://other.example.org'] }),
  });
  assert.equal(replaceCors.status, 200);
  const restoreCors = await postJson(harness.baseUrl, harness.config, '/api/admin/settings/cors/rollback', {}, managerHeaders);
  assert.equal(restoreCors.status, 200);
  assert.deepEqual((await restoreCors.json()).origins.includes('https://portal.example.org'), true);

  const schedule = await postJson(harness.baseUrl, harness.config, '/api/admin/schedules', {
    task: 'health_snapshot',
    runAt: new Date(Date.now() + 5 * 60_000).toISOString(),
  }, managerHeaders);
  assert.equal(schedule.status, 201);
  const job = (await schedule.json()).schedule;
  assert.equal(job.status, 'scheduled');
  const schedules = await fetch(`${harness.baseUrl}/api/admin/schedules`, { headers: { cookie: manager.cookie } });
  assert.equal((await schedules.json()).schedules.length, 1);
  const cancelled = await fetch(`${harness.baseUrl}/api/admin/schedules/${job.id}`, {
    method: 'DELETE', headers: { origin: harness.config.appOrigin, ...managerHeaders },
  });
  assert.equal(cancelled.status, 200);
  const unsafeSchedule = await postJson(harness.baseUrl, harness.config, '/api/admin/schedules', {
    task: 'shell.execute',
    runAt: new Date(Date.now() + 5 * 60_000).toISOString(),
  }, managerHeaders);
  assert.equal(unsafeSchedule.status, 400);
});

test('event stream is tenant scoped and emits operation status without credentials', async (t) => {
  const harness = await createHarness(t);
  const manager = await managerSession(harness);
  assert.equal((await fetch(`${harness.baseUrl}/api/events`)).status, 401);
  const student = await studentSession(harness);
  assert.equal((await fetch(`${harness.baseUrl}/api/events`, { headers: { cookie: student.cookie } })).status, 403);
  const controller = new AbortController();
  const response = await fetch(`${harness.baseUrl}/api/events`, {
    headers: { cookie: manager.cookie },
    signal: controller.signal,
  });
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('content-type')?.startsWith('text/event-stream'), true);
  const reader = response.body.getReader();
  let operationText = '';
  let noForeignEvent = false;
  let logoutStatus = 0;
  let revokedStream = null;
  try {
    const first = await reader.read();
    assert.match(new TextDecoder().decode(first.value), /event: ready/);
    const state = await harness.system.store.read();
    const managerAccount = state.accounts.find((item) => item.role === 'course_manager');
    await harness.system.eventBus.publish({
      type: 'test.operation', version: 1, tenantId: managerAccount.tenantId,
      correlationId: managerAccount.id, idempotencyKey: 'sse-test-event-01', state: 'finished',
      payload: { status: 'finished', operation: 'health_snapshot' },
    });
    const operation = await reader.read();
    operationText = new TextDecoder().decode(operation.value);
    await harness.system.eventBus.publish({
      type: 'test.operation', version: 1, tenantId: 'other-tenant',
      correlationId: 'foreign-correlation', idempotencyKey: 'sse-foreign-event-01', state: 'finished',
      payload: { status: 'finished', operation: 'foreign' },
    });
    const nextFrame = reader.read();
    noForeignEvent = await Promise.race([
      nextFrame.then(() => false),
      new Promise((resolve) => setTimeout(() => resolve(true), 50)),
    ]);

    const logout = await postJson(harness.baseUrl, harness.config, '/api/logout', {}, {
      cookie: manager.cookie,
      'x-csrf-token': manager.csrf,
    });
    logoutStatus = logout.status;
    await harness.system.eventBus.publish({
      type: 'test.operation', version: 1, tenantId: managerAccount.tenantId,
      correlationId: managerAccount.id, idempotencyKey: 'sse-revoked-event-01', state: 'finished',
      payload: { status: 'finished', operation: 'revoked_session_delivery' },
    });
    revokedStream = await Promise.race([
      nextFrame,
      new Promise((resolve) => setTimeout(() => resolve(null), 500)),
    ]);
  } finally {
    controller.abort();
    await reader.cancel().catch(() => undefined);
  }
  assert.match(operationText, /event: operation/);
  assert.match(operationText, /health_snapshot/);
  assert.doesNotMatch(operationText, /manager@example\.org|token|secret/i);
  assert.equal(noForeignEvent, true);
  assert.equal(logoutStatus, 200);
  assert.equal(revokedStream?.done, true, 'revoked manager stream should close without delivering another event');
});
