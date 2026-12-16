const test = require('node:test');
const assert = require('node:assert/strict');
const { createEnrollmentKeyManager } = require('../public/enrollment-retry');

test('enrollment retry keys persist per course until success and can be cleared on account change', () => {
  const attempts = createEnrollmentKeyManager();
  const firstCourseKey = attempts.keyFor('course-1');
  assert.match(firstCourseKey, /^[0-9a-f-]{36}$/i);
  assert.equal(attempts.keyFor('course-1'), firstCourseKey);

  const secondCourseKey = attempts.keyFor('course-2');
  assert.notEqual(secondCourseKey, firstCourseKey);

  attempts.complete('course-1');
  assert.notEqual(attempts.keyFor('course-1'), firstCourseKey);
  assert.equal(attempts.keyFor('course-2'), secondCourseKey);

  attempts.clear();
  assert.notEqual(attempts.keyFor('course-2'), secondCourseKey);
});
