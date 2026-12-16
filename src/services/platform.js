'use strict';

const crypto = require('node:crypto');
const { AppError } = require('../core/errors');
const { parseOrigin } = require('../config');

const BACKUP_MAGIC = Buffer.from('NHCB', 'ascii');
const BACKUP_VERSION = 1;

function requirePermission(permissionCatalog, principal, permission) {
  if (!principal || !permissionCatalog.has(principal.role, permission)) {
    throw new AppError(principal ? 'FORBIDDEN' : 'AUTH_REQUIRED', 'Platform permission denied.');
  }
}

function encryptTenantBackup(state, tenantId, key) {
  const belongs = (record) => record.tenantId === tenantId;
  const snapshot = {
    schemaVersion: state.schemaVersion,
    tenants: state.tenants.filter((item) => item.id === tenantId),
    accounts: state.accounts.filter(belongs),
    sessions: state.sessions.filter(belongs),
    courses: state.courses.filter(belongs),
    enrollments: state.enrollments.filter(belongs),
    notifications: state.notifications.filter(belongs),
    auditLogs: state.auditLogs.filter(belongs),
    systemLogs: state.systemLogs.filter(belongs),
    events: state.events.filter(belongs),
    schedules: (state.schedules || []).filter(belongs),
    settings: { backupDownloadEnabled: state.settings.backupDownloadEnabled },
  };
  const iv = crypto.randomBytes(12);
  const aad = Buffer.concat([BACKUP_MAGIC, Buffer.from([BACKUP_VERSION])]);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  cipher.setAAD(aad);
  const encrypted = Buffer.concat([cipher.update(JSON.stringify(snapshot), 'utf8'), cipher.final()]);
  return Buffer.concat([aad, iv, cipher.getAuthTag(), encrypted]);
}

function createPlatformService({ config, store, eventBus, permissionCatalog, auditService, notifications, scheduler, sessions }) {
  async function getAllowedOrigins() {
    const state = await store.read();
    return [...new Set([...config.allowedOrigins, ...(state.settings.corsAllowedOrigins || [])])];
  }

  async function setCorsOrigins(input, principal) {
    if (!input || !Array.isArray(input.origins) || input.origins.length > 20) {
      throw new AppError('VALIDATION_ERROR', 'At most 20 CORS origins may be configured.');
    }
    let origins;
    try {
      origins = [...new Set(input.origins.map((origin) => parseOrigin(origin, 'CORS origin')))];
    } catch (error) {
      throw new AppError('VALIDATION_ERROR', error.message);
    }
    await store.update((state) => {
      state.settings.corsOriginHistory ||= [];
      state.settings.corsOriginHistory.push([...(state.settings.corsAllowedOrigins || [])]);
      state.settings.corsOriginHistory = state.settings.corsOriginHistory.slice(-5);
      state.settings.corsAllowedOrigins = origins.filter((origin) => !config.allowedOrigins.includes(origin));
      state.auditLogs.push({ id: crypto.randomUUID(), tenantId: principal.tenantId, actorId: principal.id,
        action: 'settings.cors.updated', targetId: 'cors-allowlist', createdAt: new Date().toISOString() });
    });
    return getAllowedOrigins();
  }

  async function rollbackCorsOrigins(principal) {
    await store.update((state) => {
      const history = state.settings.corsOriginHistory || [];
      const previous = history.pop();
      if (!previous) throw new AppError('CONFLICT', 'There is no previous CORS allowlist to restore.');
      state.settings.corsOriginHistory = history;
      state.settings.corsAllowedOrigins = previous;
      state.auditLogs.push({ id: crypto.randomUUID(), tenantId: principal.tenantId, actorId: principal.id,
        action: 'settings.cors.restored', targetId: 'cors-allowlist', createdAt: new Date().toISOString() });
    });
    return getAllowedOrigins();
  }

  async function handleApi(request, response, context) {
    const { requestUrl, principalLoader, readJson, requireCsrf, writeJson } = context;
    const pathname = requestUrl.pathname;
    const method = request.method;

    if (method === 'GET' && pathname === '/api/notifications') {
      const { principal } = await principalLoader();
      const items = await notifications.list(principal);
      writeJson(response, 200, { notifications: items, unreadCount: items.filter((item) => !item.isRead).length });
      return true;
    }
    const notificationMatch = pathname.match(/^\/api\/notifications\/([0-9a-f-]{36})$/i);
    if (notificationMatch && method === 'PATCH') {
      const credentials = await principalLoader();
      requireCsrf(request, credentials);
      const body = await readJson(request);
      const notification = await notifications.markRead(credentials.principal, notificationMatch[1], body.isRead);
      writeJson(response, 200, { notification });
      return true;
    }
    if (notificationMatch && method === 'DELETE') {
      const credentials = await principalLoader();
      requireCsrf(request, credentials);
      await notifications.remove(credentials.principal, notificationMatch[1]);
      writeJson(response, 200, { deleted: true });
      return true;
    }
    if (method === 'GET' && pathname === '/api/admin/status') {
      const { principal } = await principalLoader();
      requirePermission(permissionCatalog, principal, 'platform:read');
      const state = await store.read();
      const memory = process.memoryUsage();
      writeJson(response, 200, {
        version: config.version,
        uptimeSeconds: Math.floor(process.uptime()),
        status: store.loaded ? 'ready' : 'not_ready',
        memory: { rssBytes: memory.rss, heapUsedBytes: memory.heapUsed, heapTotalBytes: memory.heapTotal },
        tenant: {
          accountCount: state.accounts.filter((item) => item.tenantId === principal.tenantId).length,
          courseCount: state.courses.filter((item) => item.tenantId === principal.tenantId).length,
          enrollmentCount: state.enrollments.filter((item) => item.tenantId === principal.tenantId).length,
          pendingScheduleCount: (state.schedules || []).filter((item) => item.tenantId === principal.tenantId && item.status === 'scheduled').length,
        },
      });
      return true;
    }
    if (method === 'GET' && pathname === '/api/admin/audit') {
      const { principal } = await principalLoader();
      writeJson(response, 200, { entries: await auditService.listForTenant(principal) });
      return true;
    }
    if (method === 'GET' && pathname === '/api/admin/backup') {
      const { principal } = await principalLoader();
      requirePermission(permissionCatalog, principal, 'backup:download:tenant');
      await store.update((draft) => {
        if (draft.settings.backupDownloadEnabled !== true) throw new AppError('FORBIDDEN', 'Backup download is disabled.');
        draft.auditLogs.push({ id: crypto.randomUUID(), tenantId: principal.tenantId, actorId: principal.id,
          action: 'backup.downloaded', targetId: 'tenant-backup', createdAt: new Date().toISOString() });
      });
      const state = await store.read();
      const bytes = encryptTenantBackup(state, principal.tenantId, config.encryptionKey);
      response.writeHead(200, {
        'Content-Type': 'application/octet-stream',
        'Content-Length': bytes.length,
        'Content-Disposition': 'attachment; filename="nanhu-tenant-backup.nhcb"',
        'Cache-Control': 'no-store',
      });
      response.end(bytes);
      return true;
    }
    if (pathname === '/api/admin/settings/cors' && method === 'GET') {
      const { principal } = await principalLoader();
      requirePermission(permissionCatalog, principal, 'settings:manage:tenant');
      writeJson(response, 200, { origins: await getAllowedOrigins() });
      return true;
    }
    if (pathname === '/api/admin/settings/cors' && method === 'PUT') {
      const credentials = await principalLoader();
      requireCsrf(request, credentials);
      requirePermission(permissionCatalog, credentials.principal, 'settings:manage:tenant');
      const body = await readJson(request);
      writeJson(response, 200, { origins: await setCorsOrigins(body, credentials.principal) });
      return true;
    }
    if (pathname === '/api/admin/settings/cors/rollback' && method === 'POST') {
      const credentials = await principalLoader();
      requireCsrf(request, credentials);
      requirePermission(permissionCatalog, credentials.principal, 'settings:manage:tenant');
      writeJson(response, 200, { origins: await rollbackCorsOrigins(credentials.principal) });
      return true;
    }
    if (pathname === '/api/admin/settings/backup' && method === 'GET') {
      const { principal } = await principalLoader();
      requirePermission(permissionCatalog, principal, 'settings:manage:tenant');
      const state = await store.read();
      writeJson(response, 200, { enabled: state.settings.backupDownloadEnabled === true });
      return true;
    }
    if (pathname === '/api/admin/settings/backup' && method === 'PUT') {
      const credentials = await principalLoader();
      requireCsrf(request, credentials);
      requirePermission(permissionCatalog, credentials.principal, 'settings:manage:tenant');
      const body = await readJson(request);
      if (typeof body.enabled !== 'boolean') throw new AppError('VALIDATION_ERROR', 'Backup enabled must be true or false.');
      await store.update((state) => {
        state.settings.backupDownloadEnabled = body.enabled;
        state.auditLogs.push({ id: crypto.randomUUID(), tenantId: credentials.principal.tenantId,
          actorId: credentials.principal.id, action: body.enabled ? 'settings.backup.enabled' : 'settings.backup.disabled',
          targetId: 'backup-download', createdAt: new Date().toISOString() });
      });
      writeJson(response, 200, { enabled: body.enabled });
      return true;
    }
    if (pathname === '/api/admin/schedules' && method === 'GET') {
      const { principal } = await principalLoader();
      requirePermission(permissionCatalog, principal, 'settings:manage:tenant');
      writeJson(response, 200, { schedules: await scheduler.list(principal.tenantId) });
      return true;
    }
    if (pathname === '/api/admin/schedules' && method === 'POST') {
      const credentials = await principalLoader();
      requireCsrf(request, credentials);
      requirePermission(permissionCatalog, credentials.principal, 'settings:manage:tenant');
      const body = await readJson(request);
      const schedule = await scheduler.schedule(credentials.principal, body.task, body.runAt);
      writeJson(response, 201, { schedule });
      return true;
    }
    const scheduleMatch = pathname.match(/^\/api\/admin\/schedules\/([0-9a-f-]{36})$/i);
    if (scheduleMatch && method === 'DELETE') {
      const credentials = await principalLoader();
      requireCsrf(request, credentials);
      requirePermission(permissionCatalog, credentials.principal, 'settings:manage:tenant');
      await scheduler.cancel(credentials.principal, scheduleMatch[1]);
      writeJson(response, 200, { cancelled: true });
      return true;
    }
    if (method === 'GET' && pathname === '/api/events') {
      const credentials = await principalLoader();
      const { principal } = credentials;
      requirePermission(permissionCatalog, principal, 'platform:read');
      response.writeHead(200, {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-store, no-transform',
        Connection: 'keep-alive',
        'X-Accel-Buffering': 'no',
      });
      response.write(`event: ready\ndata: ${JSON.stringify({ version: config.version })}\n\n`);
      let active = true;
      let unsubscribe = () => {};
      let heartbeat;
      const cleanup = () => {
        if (!active) return;
        active = false;
        clearInterval(heartbeat);
        unsubscribe();
      };
      const closeStream = () => {
        if (!active) return;
        cleanup();
        if (!response.destroyed && !response.writableEnded) response.end();
      };
      const sessionIsActive = async () => {
        try {
          const current = await sessions.authenticate(credentials.token);
          return current.sessionId === principal.sessionId
            && current.tenantId === principal.tenantId
            && permissionCatalog.has(current.role, 'platform:read');
        } catch {
          return false;
        }
      };
      let pendingDelivery = Promise.resolve();
      unsubscribe = eventBus.subscribe(principal.tenantId, (event) => {
        pendingDelivery = pendingDelivery.then(async () => {
          if (!active || response.destroyed || response.writableEnded) return;
          if (!await sessionIsActive()) {
            closeStream();
            return;
          }
          if (!active || response.destroyed || response.writableEnded) return;
          response.write(`id: ${event.eventId}\nevent: operation\ndata: ${JSON.stringify({
            eventId: event.eventId, occurredAt: event.occurredAt, type: event.type,
            state: event.state, payload: event.payload,
          })}\n\n`);
        }).catch(closeStream);
      });
      heartbeat = setInterval(async () => {
        if (!active || response.destroyed || response.writableEnded) return;
        if (!await sessionIsActive()) {
          closeStream();
          return;
        }
        if (active && !response.destroyed && !response.writableEnded) response.write(': keep-alive\n\n');
      }, 25_000);
      heartbeat.unref?.();
      response.once('close', cleanup);
      response.once('error', cleanup);
      return true;
    }
    return false;
  }

  return { handleApi, getAllowedOrigins, setCorsOrigins, rollbackCorsOrigins };
}

module.exports = { createPlatformService, encryptTenantBackup };
