const test = require('node:test');
const assert = require('node:assert/strict');
const { AppError, toPublicError } = require('../src/core/errors');
const { EventBus } = require('../src/core/event-bus');
const { PermissionCatalog } = require('../src/security/permissions');

test('permission catalog gives managers course maintenance but not students', () => {
  const catalog = new PermissionCatalog();
  assert.equal(catalog.has('course_manager', 'courses:manage'), true);
  assert.equal(catalog.has('student', 'courses:manage'), false);
  assert.equal(catalog.has('student', 'courses:read'), true);
});

test('public errors hide internal causes and details', () => {
  const error = new AppError('INTERNAL_ERROR', 'db path C:\\secret\data.sqlite failed', {
    cause: new Error('password=do-not-leak'),
  });
  const result = toPublicError(error);
  assert.equal(result.code, 'INTERNAL_ERROR');
  assert.doesNotMatch(result.message, /secret|password|sqlite/i);
});

test('event bus validates a versioned tenant envelope and publishes to subscribers', async () => {
  const bus = new EventBus({ maxListenersPerTenant: 2 });
  const events = [];
  const unsubscribe = bus.subscribe('nanhu', (event) => events.push(event));
  await bus.publish({
    type: 'course.created',
    version: 1,
    tenantId: 'nanhu',
    correlationId: 'correlation-1',
    idempotencyKey: 'course-1',
    state: 'finished',
    payload: { courseId: 'course-1' },
  });
  assert.equal(events.length, 1);
  assert.equal(events[0].tenantId, 'nanhu');
  assert.equal(events[0].state, 'finished');
  await assert.rejects(() => bus.publish({ type: 'course.created' }), /tenant|version|envelope/i);
  unsubscribe();
});
