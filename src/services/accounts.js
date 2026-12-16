'use strict';

const crypto = require('node:crypto');
const { AppError } = require('../core/errors');
const { DEFAULT_TENANT_ID } = require('../security/tenant');
const { hashPassword, validateAccountInput, verifyPassword } = require('../security/passwords');
const { lookupDigest, seal, secureEqual } = require('../security/crypto');
const { getPublicAccount, getTenantKey } = require('../security/sessions');

const DUMMY_SALT = Buffer.alloc(16, 23);

function safeSetupMatch(supplied, expected) {
  return typeof supplied === 'string' && secureEqual(supplied, expected);
}

class AccountsService {
  constructor({ store, rootKey, sessionService, eventBus, permissionCatalog, setupSecret, tenantId = DEFAULT_TENANT_ID, now = () => new Date() }) {
    this.store = store;
    this.rootKey = rootKey;
    this.sessionService = sessionService;
    this.eventBus = eventBus;
    this.permissionCatalog = permissionCatalog;
    this.setupSecret = setupSecret;
    this.tenantId = tenantId;
    this.now = now;
  }

  async registerStudent(input) {
    return this.#createAccount(input, 'student');
  }

  async bootstrapManager(input) {
    if (!safeSetupMatch(input && input.setupSecret, this.setupSecret)) {
      throw new AppError('FORBIDDEN', 'Initial manager setup secret did not match.');
    }
    return this.#createAccount(input, 'course_manager', { bootstrap: true });
  }

  async #ensureTenantKey() {
    const candidate = crypto.randomBytes(32);
    await this.store.update((state) => {
      const tenant = state.tenants.find((item) => item.id === this.tenantId);
      if (!tenant) throw new AppError('PERSISTENCE_ERROR', 'Default tenant is missing.');
      if (!tenant.dataKeyEnvelope) {
        tenant.dataKeyEnvelope = seal(this.rootKey, candidate, `tenant:${this.tenantId}`);
      }
    });
    const state = await this.store.read();
    return getTenantKey(state, this.tenantId, this.rootKey);
  }

  async #createAccount(input, role, { bootstrap = false } = {}) {
    const normalized = validateAccountInput(input);
    const tenantKey = await this.#ensureTenantKey();
    const userKey = crypto.randomBytes(32);
    const accountId = crypto.randomUUID();
    const passwordRecord = await hashPassword(normalized.password);
    const lookup = lookupDigest(this.rootKey, normalized.email);
    const createdAt = this.now().toISOString();
    const account = {
      id: accountId,
      tenantId: this.tenantId,
      role,
      status: 'active',
      emailLookup: lookup,
      password: passwordRecord,
      dataKeyEnvelope: seal(tenantKey, userKey, `account:${accountId}`),
      nameCipher: seal(userKey, normalized.name, `profile-name:${accountId}`),
      emailCipher: seal(userKey, normalized.email, `profile-email:${accountId}`),
      createdAt,
    };
    await this.store.update((state) => {
      const emailExists = state.accounts.some((item) => item.tenantId === this.tenantId && item.emailLookup === lookup);
      if (emailExists) throw new AppError('CONFLICT', 'An account already uses this email.');
      if (bootstrap && state.accounts.some((item) => item.role === 'course_manager')) {
        throw new AppError('SETUP_CLOSED', 'An initial manager has already been configured.');
      }
      state.accounts.push(account);
      state.auditLogs.push({
        id: crypto.randomUUID(),
        tenantId: this.tenantId,
        actorId: accountId,
        action: bootstrap ? 'manager.bootstrap' : 'account.register',
        targetId: accountId,
        createdAt,
      });
      return { accountId };
    });
    if (this.eventBus) {
      await this.eventBus.publish({
        type: bootstrap ? 'account.manager.bootstrap' : 'account.student.registered',
        version: 1,
        tenantId: this.tenantId,
        correlationId: accountId,
        idempotencyKey: accountId,
        state: 'finished',
        payload: { accountId, role },
      });
    }
    const state = await this.store.read();
    const created = state.accounts.find((item) => item.id === accountId);
    const result = {
      account: getPublicAccount(created, state, this.rootKey),
      dataKey: userKey.toString('base64url'),
      dataKeyShownOnce: true,
    };
    userKey.fill(0);
    tenantKey.fill(0);
    return result;
  }

  async login({ email, password }) {
    let normalizedEmail;
    try {
      normalizedEmail = validateAccountInput({ name: 'x', email, password: 'placeholder-password-2026' }).email;
    } catch {
      normalizedEmail = typeof email === 'string' ? email.trim().toLowerCase().slice(0, 254) : '';
    }
    const lookup = lookupDigest(this.rootKey, normalizedEmail);
    const state = await this.store.read();
    const account = state.accounts.find((item) => item.tenantId === this.tenantId && item.emailLookup === lookup);
    const candidate = account ? account.password : await hashPassword('dummy-password-for-timing-2026', DUMMY_SALT);
    const validPassword = await verifyPassword(typeof password === 'string' ? password : '', candidate);
    if (!account || account.status !== 'active' || !validPassword) {
      throw new AppError('AUTH_REQUIRED', 'Credentials were not accepted.');
    }
    const session = await this.sessionService.create(account);
    const user = getPublicAccount(account, state, this.rootKey);
    await this.store.update((draft) => {
      draft.auditLogs.push({
        id: crypto.randomUUID(),
        tenantId: this.tenantId,
        actorId: account.id,
        action: 'account.login',
        targetId: account.id,
        createdAt: this.now().toISOString(),
      });
    });
    if (this.eventBus) {
      await this.eventBus.publish({
        type: 'account.session.created',
        version: 1,
        tenantId: account.tenantId,
        correlationId: session.expiresAt,
        idempotencyKey: crypto.randomUUID(),
        state: 'finished',
        payload: { accountId: account.id, role: account.role },
      });
    }
    return { ...session, user, permissions: this.permissionCatalog.listForRole(account.role) };
  }

  async isManagerConfigured() {
    const state = await this.store.read();
    return state.accounts.some((account) => account.role === 'course_manager');
  }
}

module.exports = { AccountsService };
