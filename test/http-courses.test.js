const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { createSystem } = require('../src/app');
const { loadConfig } = require('../src/config');

function cookiePair(response) {
  const cookies = response.headers.getSetCookie();
  const session = cookies.find((cookie) => cookie.startsWith('nanhu_session='));
  const csrf = cookies.find((cookie) => cookie.startsWith('nanhu_csrf='));
  const readValue = (cookie) => cookie.split(';')[0].split('=').slice(1).join('=');
  return { cookie: `nanhu_session=${readValue(session)}; nanhu_csrf=${readValue(csrf)}`, csrfToken: readValue(csrf) };
}

async function postJson(baseUrl, config, pathname, body, headers = {}) {
  return fetch(`${baseUrl}${pathname}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: config.appOrigin, ...headers },
    body: JSON.stringify(body),
  });
}

test('manager publishes a course and a student can view and submit a pending enrollment', async (t) => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'nanhu-http-courses-'));
  t.after(() => fs.rm(directory, { recursive: true, force: true }));
  const config = loadConfig({
    HOST: '127.0.0.1',
    PORT: '3000',
    APP_ORIGIN: 'http://127.0.0.1',
    DATA_FILE: path.join(directory, 'state.enc'),
    DATA_ENCRYPTION_KEY: Buffer.alloc(32, 5).toString('base64'),
    INITIAL_SETUP_SECRET: 'http-course-initial-setup-secret-2026',
    COOKIE_SECURE: 'false',
  });
  const system = await createSystem({ config });
  await new Promise((resolve) => system.server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise((resolve, reject) => system.server.close((error) => error ? reject(error) : resolve())));
  const baseUrl = `http://127.0.0.1:${system.server.address().port}`;

  const setup = await postJson(baseUrl, config, '/api/setup', {
    setupSecret: config.setupSecret,
    name: '業管人員',
    email: 'manager@example.org',
    password: 'manager-password-with-enough-length-2026',
  });
  assert.equal(setup.status, 201);

  const studentRegistration = await postJson(baseUrl, config, '/api/register', {
    name: '學生',
    email: 'student@example.org',
    password: 'student-password-with-enough-length-2026',
  });
  assert.equal(studentRegistration.status, 201);

  const managerLogin = await postJson(baseUrl, config, '/api/login', {
    email: 'manager@example.org',
    password: 'manager-password-with-enough-length-2026',
  });
  const managerSession = cookiePair(managerLogin);
  const managerHeaders = {
    cookie: managerSession.cookie,
    'x-csrf-token': managerSession.csrfToken,
  };
  const created = await postJson(baseUrl, config, '/api/courses', {
    title: '陶藝入門',
    description: '週末陶藝課',
  }, managerHeaders);
  assert.equal(created.status, 201);
  const course = (await created.json()).course;
  assert.equal(course.status, 'draft');

  const studentLogin = await postJson(baseUrl, config, '/api/login', {
    email: 'student@example.org',
    password: 'student-password-with-enough-length-2026',
  });
  const studentSession = cookiePair(studentLogin);
  const studentHeaders = {
    cookie: studentSession.cookie,
    'x-csrf-token': studentSession.csrfToken,
  };
  const beforePublish = await fetch(`${baseUrl}/api/courses`, { headers: { cookie: studentSession.cookie } });
  assert.deepEqual((await beforePublish.json()).courses, []);

  const publish = await fetch(`${baseUrl}/api/courses/${course.id}`, {
    method: 'PATCH',
    headers: {
      'content-type': 'application/json',
      origin: config.appOrigin,
      ...managerHeaders,
    },
    body: JSON.stringify({ status: 'published' }),
  });
  assert.equal(publish.status, 200);

  const visible = await fetch(`${baseUrl}/api/courses/${course.id}`, { headers: { cookie: studentSession.cookie } });
  assert.equal(visible.status, 200);
  assert.equal((await visible.json()).course.title, '陶藝入門');
  const enrollment = await postJson(baseUrl, config, '/api/enrollments', { courseId: course.id }, {
    ...studentHeaders,
    'idempotency-key': 'student-course-request-01',
  });
  assert.equal(enrollment.status, 201);
  assert.equal((await enrollment.json()).enrollment.status, 'submitted');

  const studentEdit = await fetch(`${baseUrl}/api/courses/${course.id}`, {
    method: 'PATCH',
    headers: {
      'content-type': 'application/json',
      origin: config.appOrigin,
      ...studentHeaders,
    },
    body: JSON.stringify({ title: '未授權修改' }),
  });
  assert.equal(studentEdit.status, 403);
});
