const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { EncryptedStore } = require('../src/store/encrypted-store');
const { createInitialState } = require('../src/store/initial-state');
const { EventBus } = require('../src/core/event-bus');
const { PermissionCatalog } = require('../src/security/permissions');
const { SessionService } = require('../src/security/sessions');
const { AccountsService } = require('../src/services/accounts');
const { CoursesService } = require('../src/services/courses');
const { EnrollmentsService } = require('../src/services/enrollments');

async function createCoreContext(t) {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'nanhu-domain-'));
  t.after(() => fs.rm(directory, { recursive: true, force: true }));
  const rootKey = Buffer.alloc(32, 8);
  const store = new EncryptedStore({
    filePath: path.join(directory, 'state.enc'),
    key: rootKey,
    defaultState: createInitialState(),
  });
  await store.load();
  const eventBus = new EventBus();
  const permissionCatalog = new PermissionCatalog();
  const sessionService = new SessionService({ store, rootKey, permissionCatalog });
  const accountsService = new AccountsService({
    store,
    rootKey,
    sessionService,
    eventBus,
    permissionCatalog,
    setupSecret: 'domain-test-initial-setup-secret-2026',
  });
  const manager = await accountsService.bootstrapManager({
    setupSecret: 'domain-test-initial-setup-secret-2026',
    name: '業管人員',
    email: 'manager@example.org',
    password: 'manager-password-with-enough-length-2026',
  });
  const student = await accountsService.registerStudent({
    name: '學員',
    email: 'student@example.org',
    password: 'student-password-with-enough-length-2026',
  });
  const courses = new CoursesService({ store, eventBus, permissionCatalog });
  const enrollments = new EnrollmentsService({ store, eventBus, permissionCatalog });
  return {
    store,
    eventBus,
    permissionCatalog,
    manager: manager.account,
    student: student.account,
    courses,
    enrollments,
  };
}

module.exports = { createCoreContext };
