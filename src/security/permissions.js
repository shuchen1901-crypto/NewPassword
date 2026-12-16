'use strict';

const ROLE_PERMISSIONS = Object.freeze({
  student: Object.freeze([
    'profile:read:self',
    'profile:update:self',
    'courses:read',
    'enrollments:create:self',
    'notifications:read:self',
    'notifications:update:self',
  ]),
  course_manager: Object.freeze([
    'profile:read:self',
    'profile:update:self',
    'courses:read',
    'courses:manage',
    'enrollments:create:self',
    'enrollments:read:tenant',
    'notifications:read:self',
    'notifications:update:self',
    'audit:read:tenant',
    'settings:manage:tenant',
    'backup:download:tenant',
    'platform:read',
  ]),
});

class PermissionCatalog {
  constructor(rolePermissions = ROLE_PERMISSIONS) {
    this.rolePermissions = rolePermissions;
  }

  has(role, permissionId) {
    return Array.isArray(this.rolePermissions[role]) && this.rolePermissions[role].includes(permissionId);
  }

  listForRole(role) {
    return [...(this.rolePermissions[role] || [])];
  }
}

module.exports = { PermissionCatalog, ROLE_PERMISSIONS };
