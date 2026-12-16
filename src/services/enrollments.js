'use strict';

const crypto = require('node:crypto');
const { AppError } = require('../core/errors');
const { assertTenantScope } = require('../security/tenant');

function requirePermission(permissionCatalog, principal, permissionId) {
  if (!principal || !permissionCatalog.has(principal.role, permissionId)) {
    throw new AppError(principal ? 'FORBIDDEN' : 'AUTH_REQUIRED', 'Enrollment permission denied.');
  }
}

function publicEnrollment(enrollment) {
  return {
    id: enrollment.id,
    courseId: enrollment.courseId,
    status: enrollment.status,
    submittedAt: enrollment.submittedAt,
  };
}

class EnrollmentsService {
  constructor({ store, eventBus, permissionCatalog, now = () => new Date() }) {
    this.store = store;
    this.eventBus = eventBus;
    this.permissionCatalog = permissionCatalog;
    this.now = now;
  }

  async submit(principal, courseId, idempotencyKey) {
    requirePermission(this.permissionCatalog, principal, 'enrollments:create:self');
    if (typeof courseId !== 'string' || !/^[0-9a-f-]{36}$/i.test(courseId)) {
      throw new AppError('VALIDATION_ERROR', 'Course ID is invalid.');
    }
    if (typeof idempotencyKey !== 'string' || !/^[A-Za-z0-9_-]{8,128}$/.test(idempotencyKey)) {
      throw new AppError('VALIDATION_ERROR', 'An idempotency key is required.');
    }
    const timestamp = this.now().toISOString();
    let result;
    await this.store.update((state) => {
      const course = state.courses.find((item) => item.id === courseId && item.tenantId === principal.tenantId);
      if (!course || course.status !== 'published') throw new AppError('NOT_FOUND', 'Course is not available for enrollment.');
      assertTenantScope(principal, course);
      const previousRequest = state.enrollments.find((item) => item.tenantId === principal.tenantId
        && item.studentId === principal.id && item.idempotencyKey === idempotencyKey);
      if (previousRequest) {
        if (previousRequest.courseId !== courseId) throw new AppError('CONFLICT', 'Idempotency key was used for another course.');
        result = { duplicate: true, enrollment: publicEnrollment(previousRequest) };
        return;
      }
      const existing = state.enrollments.find((item) => item.tenantId === principal.tenantId
        && item.studentId === principal.id && item.courseId === courseId);
      if (existing) throw new AppError('CONFLICT', 'A student can only submit one enrollment for a course.');
      const enrollment = {
        id: crypto.randomUUID(),
        tenantId: principal.tenantId,
        studentId: principal.id,
        courseId,
        status: 'submitted',
        idempotencyKey,
        submittedAt: timestamp,
      };
      state.enrollments.push(enrollment);
      state.notifications.push({
        id: crypto.randomUUID(),
        tenantId: principal.tenantId,
        accountId: principal.id,
        type: 'enrollment.submitted',
        message: '報名已送出，待後續處理。',
        isRead: false,
        createdAt: timestamp,
      });
      state.auditLogs.push({
        id: crypto.randomUUID(),
        tenantId: principal.tenantId,
        actorId: principal.id,
        action: 'enrollment.submitted',
        targetId: enrollment.id,
        createdAt: timestamp,
      });
      result = { duplicate: false, enrollment: publicEnrollment(enrollment) };
    });
    if (!result.duplicate && this.eventBus) {
      await this.eventBus.publish({
        type: 'enrollment.submitted',
        version: 1,
        tenantId: principal.tenantId,
        correlationId: principal.id,
        idempotencyKey,
        state: 'finished',
        payload: { enrollmentId: result.enrollment.id, courseId, status: result.enrollment.status },
      });
    }
    return result;
  }
}

module.exports = { EnrollmentsService, publicEnrollment };
