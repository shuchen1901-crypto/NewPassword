'use strict';

const { AppError } = require('../core/errors');

const DEFAULT_TENANT_ID = 'nanhu';

function validateTenantId(value) {
  return typeof value === 'string' && /^[a-z0-9][a-z0-9-]{1,62}$/.test(value);
}

function assertTenantScope(principal, resource) {
  if (!principal || !resource || principal.tenantId !== resource.tenantId) {
    throw new AppError('FORBIDDEN', 'Tenant scope denied.');
  }
  return true;
}

function findTenant(state, tenantId) {
  if (!validateTenantId(tenantId)) return null;
  return state.tenants.find((tenant) => tenant.id === tenantId) || null;
}

module.exports = { DEFAULT_TENANT_ID, assertTenantScope, findTenant, validateTenantId };
