'use strict';

const crypto = require('node:crypto');
const { AppError } = require('../core/errors');
const { assertTenantScope } = require('../security/tenant');

function requirePermission(permissionCatalog, principal, permissionId) {
  if (!principal || !permissionCatalog.has(principal.role, permissionId)) {
    throw new AppError(principal ? 'FORBIDDEN' : 'AUTH_REQUIRED', 'Course permission denied.');
  }
}

function normalizeTitle(value) {
  if (typeof value !== 'string') throw new AppError('VALIDATION_ERROR', 'Course title must be text.');
  const title = value.trim().normalize('NFC');
  if ([...title].length < 1 || [...title].length > 120 || /[\u0000-\u001f\u007f]/.test(title)) {
    throw new AppError('VALIDATION_ERROR', 'Course title is invalid.');
  }
  return title;
}

function normalizeDescription(value) {
  if (typeof value !== 'string') throw new AppError('VALIDATION_ERROR', 'Course description must be text.');
  const description = value.trim().normalize('NFC');
  if ([...description].length > 2_000 || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(description)) {
    throw new AppError('VALIDATION_ERROR', 'Course description is invalid.');
  }
  return description;
}

function publicCourse(course) {
  return {
    id: course.id,
    title: course.title,
    description: course.description,
    status: course.status,
    createdAt: course.createdAt,
    updatedAt: course.updatedAt,
    publishedAt: course.publishedAt,
  };
}

class CoursesService {
  constructor({ store, eventBus, permissionCatalog, now = () => new Date() }) {
    this.store = store;
    this.eventBus = eventBus;
    this.permissionCatalog = permissionCatalog;
    this.now = now;
  }

  async create(principal, input) {
    requirePermission(this.permissionCatalog, principal, 'courses:manage');
    if (!input || typeof input !== 'object' || Array.isArray(input)) throw new AppError('VALIDATION_ERROR', 'Course input must be an object.');
    const title = normalizeTitle(input.title);
    const description = normalizeDescription(input.description === undefined ? '' : input.description);
    const status = input.status === undefined ? 'draft' : input.status;
    if (!['draft', 'published'].includes(status)) throw new AppError('VALIDATION_ERROR', 'Course status is invalid.');
    const timestamp = this.now().toISOString();
    const course = {
      id: crypto.randomUUID(),
      tenantId: principal.tenantId,
      title,
      description,
      status,
      createdBy: principal.id,
      updatedBy: principal.id,
      createdAt: timestamp,
      updatedAt: timestamp,
      publishedAt: status === 'published' ? timestamp : null,
    };
    await this.store.update((state) => {
      state.courses.push(course);
      state.auditLogs.push({
        id: crypto.randomUUID(),
        tenantId: principal.tenantId,
        actorId: principal.id,
        action: 'course.created',
        targetId: course.id,
        createdAt: timestamp,
      });
    });
    await this.#publishEvent('course.created', course, principal.id);
    return publicCourse(course);
  }

  async update(principal, courseId, patch) {
    requirePermission(this.permissionCatalog, principal, 'courses:manage');
    if (!patch || typeof patch !== 'object' || Array.isArray(patch)) throw new AppError('VALIDATION_ERROR', 'Course update must be an object.');
    const allowedKeys = new Set(['title', 'description', 'status']);
    if (Object.keys(patch).some((key) => !allowedKeys.has(key)) || Object.keys(patch).length === 0) {
      throw new AppError('VALIDATION_ERROR', 'Course update contains unsupported or empty fields.');
    }
    let updated;
    const timestamp = this.now().toISOString();
    await this.store.update((state) => {
      const course = state.courses.find((item) => item.id === courseId && item.tenantId === principal.tenantId);
      if (!course) throw new AppError('NOT_FOUND', 'Course was not found.');
      assertTenantScope(principal, course);
      if (Object.hasOwn(patch, 'title')) course.title = normalizeTitle(patch.title);
      if (Object.hasOwn(patch, 'description')) course.description = normalizeDescription(patch.description);
      if (Object.hasOwn(patch, 'status')) {
        if (!['draft', 'published'].includes(patch.status)) throw new AppError('VALIDATION_ERROR', 'Course status is invalid.');
        const hasEnrollment = state.enrollments.some((item) => item.tenantId === course.tenantId && item.courseId === course.id);
        if (patch.status === 'draft' && course.status === 'published' && hasEnrollment) {
          throw new AppError('CONFLICT', 'A course with enrollments cannot be unpublished in the initial version.');
        }
        if (patch.status === 'published' && course.status !== 'published') course.publishedAt = timestamp;
        if (patch.status === 'draft') course.publishedAt = null;
        course.status = patch.status;
      }
      course.updatedBy = principal.id;
      course.updatedAt = timestamp;
      state.auditLogs.push({
        id: crypto.randomUUID(),
        tenantId: principal.tenantId,
        actorId: principal.id,
        action: 'course.updated',
        targetId: course.id,
        createdAt: timestamp,
      });
      updated = structuredClone(course);
    });
    await this.#publishEvent('course.updated', updated, principal.id);
    return publicCourse(updated);
  }

  async search(principal, query = {}) {
    requirePermission(this.permissionCatalog, principal, 'courses:read');
    const q = typeof query.q === 'string' ? query.q.trim().normalize('NFC') : '';
    if (q.length > 100) throw new AppError('VALIDATION_ERROR', 'Course search query is too long.');
    const limit = query.limit === undefined ? 20 : Number(query.limit);
    if (!Number.isInteger(limit) || limit < 1 || limit > 50) throw new AppError('VALIDATION_ERROR', 'Course page size must be between 1 and 50.');
    const managerView = this.permissionCatalog.has(principal.role, 'courses:manage');
    const includeDrafts = managerView && (query.includeDrafts === true || query.includeDrafts === 'true');
    const needle = q.toLocaleLowerCase();
    const state = await this.store.read();
    return state.courses
      .filter((course) => course.tenantId === principal.tenantId)
      .filter((course) => includeDrafts || course.status === 'published')
      .filter((course) => !needle || `${course.title}\n${course.description}`.toLocaleLowerCase().includes(needle))
      .sort((left, right) => right.createdAt.localeCompare(left.createdAt))
      .slice(0, limit)
      .map(publicCourse);
  }

  async getById(principal, courseId) {
    requirePermission(this.permissionCatalog, principal, 'courses:read');
    const state = await this.store.read();
    const course = state.courses.find((item) => item.id === courseId && item.tenantId === principal.tenantId);
    if (!course) throw new AppError('NOT_FOUND', 'Course was not found.');
    assertTenantScope(principal, course);
    if (!this.permissionCatalog.has(principal.role, 'courses:manage') && course.status !== 'published') {
      throw new AppError('NOT_FOUND', 'Course was not found.');
    }
    return publicCourse(course);
  }

  async remove(principal, courseId) {
    requirePermission(this.permissionCatalog, principal, 'courses:manage');
    const state = await this.store.read();
    const course = state.courses.find((item) => item.id === courseId && item.tenantId === principal.tenantId);
    if (!course) throw new AppError('NOT_FOUND', 'Course was not found.');
    throw new AppError('CONFLICT', 'Course deletion is disabled to preserve course and enrollment history.');
  }

  async #publishEvent(type, course, actorId) {
    if (!this.eventBus) return;
    await this.eventBus.publish({
      type,
      version: 1,
      tenantId: course.tenantId,
      correlationId: actorId,
      idempotencyKey: `${course.id}:${course.updatedAt}`,
      state: 'finished',
      payload: { courseId: course.id, status: course.status },
    });
  }
}

module.exports = { CoursesService, normalizeDescription, normalizeTitle, publicCourse };
