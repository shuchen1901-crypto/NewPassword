const test = require('node:test');
const assert = require('node:assert/strict');
const { createCoreContext } = require('../test-support/context');

test('manager-created courses remain hidden from students until published', async (t) => {
  const context = await createCoreContext(t);
  const draft = await context.courses.create(context.manager, {
    title: '陶藝入門',
    description: '週末陶藝課',
  });
  assert.equal(draft.status, 'draft');
  assert.equal((await context.courses.search(context.student)).length, 0);
  assert.equal((await context.courses.search(context.manager)).length, 0);
  assert.equal((await context.courses.search(context.manager, { includeDrafts: true })).length, 1);

  const published = await context.courses.update(context.manager, draft.id, { status: 'published' });
  assert.equal(published.status, 'published');
  assert.equal((await context.courses.search(context.student, { q: '陶藝' })).length, 1);
  assert.equal((await context.courses.getById(context.student, draft.id)).title, '陶藝入門');
});

test('students cannot create or update courses', async (t) => {
  const context = await createCoreContext(t);
  await assert.rejects(
    () => context.courses.create(context.student, { title: '偽造課程', description: '不能建立' }),
    (error) => error.code === 'FORBIDDEN',
  );
  const draft = await context.courses.create(context.manager, { title: '書法', description: '書法入門' });
  await assert.rejects(
    () => context.courses.update(context.student, draft.id, { title: '被改寫' }),
    (error) => error.code === 'FORBIDDEN',
  );
});

test('enrollment records remain pending and duplicate submissions create one record', async (t) => {
  const context = await createCoreContext(t);
  const draft = await context.courses.create(context.manager, { title: '插花', description: '花藝基礎' });
  await context.courses.update(context.manager, draft.id, { status: 'published' });
  const first = await context.enrollments.submit(context.student, draft.id, 'request-key-0001');
  assert.equal(first.enrollment.status, 'submitted');
  assert.equal(first.enrollment.courseId, draft.id);
  const retry = await context.enrollments.submit(context.student, draft.id, 'request-key-0001');
  assert.equal(retry.duplicate, true);
  assert.equal(retry.enrollment.id, first.enrollment.id);
  await assert.rejects(
    () => context.enrollments.submit(context.student, draft.id, 'request-key-0002'),
    (error) => error.code === 'CONFLICT',
  );
  assert.equal((await context.store.read()).enrollments.length, 1);
});

test('concurrent enrollment submissions cannot create duplicate records', async (t) => {
  const context = await createCoreContext(t);
  const draft = await context.courses.create(context.manager, { title: '攝影', description: '街拍入門' });
  await context.courses.update(context.manager, draft.id, { status: 'published' });
  const results = await Promise.allSettled([
    context.enrollments.submit(context.student, draft.id, 'parallel-key-001'),
    context.enrollments.submit(context.student, draft.id, 'parallel-key-002'),
  ]);
  assert.equal(results.filter((result) => result.status === 'fulfilled').length, 1);
  assert.equal(results.filter((result) => result.status === 'rejected' && result.reason.code === 'CONFLICT').length, 1);
  assert.equal((await context.store.read()).enrollments.length, 1);
});

test('course with existing enrollment cannot be unpublished or removed', async (t) => {
  const context = await createCoreContext(t);
  const draft = await context.courses.create(context.manager, { title: '瑜伽', description: '伸展練習' });
  await context.courses.update(context.manager, draft.id, { status: 'published' });
  await context.enrollments.submit(context.student, draft.id, 'course-retain-0001');
  await assert.rejects(
    () => context.courses.update(context.manager, draft.id, { status: 'draft' }),
    (error) => error.code === 'CONFLICT',
  );
  await assert.rejects(
    () => context.courses.remove(context.manager, draft.id),
    (error) => error.code === 'FORBIDDEN' || error.code === 'CONFLICT',
  );
  assert.equal((await context.courses.getById(context.manager, draft.id)).status, 'published');
});

test('course input and search query enforce bounded text', async (t) => {
  const context = await createCoreContext(t);
  await assert.rejects(
    () => context.courses.create(context.manager, { title: ' ', description: '說明' }),
    (error) => error.code === 'VALIDATION_ERROR',
  );
  await assert.rejects(
    () => context.courses.search(context.student, { q: 'x'.repeat(300) }),
    (error) => error.code === 'VALIDATION_ERROR',
  );
});
