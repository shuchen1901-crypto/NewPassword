'use strict';

const { EncryptedStore } = require('./store/encrypted-store');
const { createInitialState } = require('./store/initial-state');
const { EventBus } = require('./core/event-bus');
const { createLogger } = require('./core/logger');
const { PermissionCatalog } = require('./security/permissions');
const { SessionService } = require('./security/sessions');
const { AccountsService } = require('./services/accounts');
const { CoursesService } = require('./services/courses');
const { EnrollmentsService } = require('./services/enrollments');
const { NotificationsService } = require('./services/notifications');
const { AuditService } = require('./services/audit');
const { SchedulerService } = require('./services/scheduler');
const { createPlatformService } = require('./services/platform');
const { createApiHandler } = require('./http/api');
const { createOpenApiHandler, createStaticHandler } = require('./http/static');
const { createApplication } = require('./server');

async function createSystem({ config, dependencies = {} }) {
  const store = dependencies.store || new EncryptedStore({
    filePath: config.dataFile,
    key: config.encryptionKey,
    defaultState: createInitialState(),
    maxBytes: config.maxStoreBytes,
  });
  if (typeof store.load === 'function') await store.load();
  const eventBus = dependencies.eventBus || new EventBus();
  const logger = dependencies.logger || createLogger();
  const permissionCatalog = dependencies.permissionCatalog || new PermissionCatalog();
  const sessions = dependencies.sessions || new SessionService({
    store,
    rootKey: config.encryptionKey,
    permissionCatalog,
    ttlMs: config.sessionTtlMs,
  });
  const accounts = dependencies.accounts || new AccountsService({
    store,
    rootKey: config.encryptionKey,
    sessionService: sessions,
    eventBus,
    permissionCatalog,
    setupSecret: config.setupSecret,
  });
  const courses = dependencies.courses || new CoursesService({ store, eventBus, permissionCatalog });
  const enrollments = dependencies.enrollments || new EnrollmentsService({ store, eventBus, permissionCatalog });
  const notifications = dependencies.notifications || new NotificationsService({ store });
  const audit = dependencies.audit || new AuditService({ store });
  const scheduler = dependencies.scheduler || new SchedulerService({ store, eventBus });
  await scheduler.restore();
  const platform = dependencies.platform || createPlatformService({
    config, store, eventBus, permissionCatalog, auditService: audit, notifications, scheduler, sessions,
  });
  const apiHandler = createApiHandler({ config, accounts, sessions, permissionCatalog, courses, enrollments, platform, logger });
  const server = createApplication({
    config,
    services: {
      store,
      eventBus,
      logger,
      permissionCatalog,
      handleRequest: apiHandler,
      getAllowedOrigins: platform.getAllowedOrigins,
      serveOpenApi: createOpenApiHandler(require('node:path').join(config.rootDir, 'openapi.yaml')),
      serveStatic: createStaticHandler(require('node:path').join(config.rootDir, 'public')),
    },
  });
  server.once('close', () => scheduler.close());
  return { server, store, eventBus, logger, permissionCatalog, sessions, accounts, courses, enrollments, notifications, audit, scheduler, platform };
}

module.exports = { createSystem };
