(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  } else {
    root.NanhuEnrollmentRetry = api;
  }
}(typeof globalThis === 'object' ? globalThis : this, function () {
  'use strict';

  function createEnrollmentKeyManager() {
    const keys = new Map();

    return {
      keyFor(courseId) {
        if (typeof courseId !== 'string' || !courseId) {
          throw new TypeError('courseId must be a non-empty string');
        }
        if (!keys.has(courseId)) keys.set(courseId, crypto.randomUUID());
        return keys.get(courseId);
      },
      complete(courseId) {
        keys.delete(courseId);
      },
      clear() {
        keys.clear();
      },
    };
  }

  return { createEnrollmentKeyManager };
}));
