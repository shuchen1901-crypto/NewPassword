'use strict';

const { AppError } = require('../core/errors');

class AuditService {
  constructor({ store }) {
    this.store = store;
  }

  async listForTenant(principal, { limit = 100 } = {}) {
    if (!principal || !principal.permissions.includes('audit:read:tenant')) {
      throw new AppError(principal ? 'FORBIDDEN' : 'AUTH_REQUIRED', 'Audit access denied.');
    }
    const safeLimit = Number.isInteger(limit) ? Math.min(200, Math.max(1, limit)) : 100;
    const state = await this.store.read();
    return state.auditLogs
      .filter((item) => item.tenantId === principal.tenantId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .slice(0, safeLimit)
      .map(({ id, actorId, action, targetId, createdAt }) => ({ id, actorId, action, targetId, createdAt }));
  }
}

module.exports = { AuditService };
