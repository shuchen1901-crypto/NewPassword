'use strict';

const { DEFAULT_TENANT_ID } = require('../security/tenant');

function createInitialState(now = new Date().toISOString()) {
  return {
    schemaVersion: 1,
    tenants: [{ id: DEFAULT_TENANT_ID, name: '南湖社大', createdAt: now, enabled: true }],
    accounts: [],
    sessions: [],
    courses: [],
    enrollments: [],
    notifications: [],
    auditLogs: [],
    systemLogs: [],
    events: [],
    schedules: [],
    settings: {
      multiTenantEnabled: true,
      forceTwoFactorForManagers: false,
      backupDownloadEnabled: true,
      corsAllowedOrigins: [],
      showBackToTop: true,
      locale: 'zh-Hant',
      theme: 'light',
    },
  };
}

module.exports = { createInitialState };
