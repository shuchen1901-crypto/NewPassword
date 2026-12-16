'use strict';

const crypto = require('node:crypto');
const { AppError } = require('../core/errors');
const { DEFAULT_TENANT_ID } = require('./tenant');
const { PermissionCatalog } = require('./permissions');
const { lookupDigest, secureEqual, unseal } = require('./crypto');

function tokenDigest(token) {
  return crypto.createHash('sha256').update(token, 'utf8').digest('base64url');
}

function getTenantKey(state, tenantId, rootKey) {
  const tenant = state.tenants.find((item) => item.id === tenantId);
  if (!tenant || !tenant.dataKeyEnvelope) throw new AppError('PERSISTENCE_ERROR', 'Tenant data key is missing.');
  return unseal(rootKey, tenant.dataKeyEnvelope, `tenant:${tenantId}`);
}

function getPublicAccount(account, state, rootKey) {
  const tenantKey = getTenantKey(state, account.tenantId, rootKey);
  const userKey = unseal(tenantKey, account.dataKeyEnvelope, `account:${account.id}`);
  return {
    id: account.id,
    tenantId: account.tenantId,
    role: account.role,
    name: unseal(userKey, account.nameCipher, `profile-name:${account.id}`).toString('utf8'),
    email: unseal(userKey, account.emailCipher, `profile-email:${account.id}`).toString('utf8'),
    createdAt: account.createdAt,
  };
}

class SessionService {
  constructor({ store, rootKey, permissionCatalog = new PermissionCatalog(), ttlMs = 4 * 60 * 60 * 1000, now = () => new Date() }) {
    this.store = store;
    this.rootKey = rootKey;
    this.permissionCatalog = permissionCatalog;
    this.ttlMs = ttlMs;
    this.now = now;
  }

  async create(account) {
    const token = crypto.randomBytes(32).toString('base64url');
    const csrfToken = crypto.randomBytes(32).toString('base64url');
    const createdAt = this.now();
    const session = {
      id: crypto.randomUUID(),
      tenantId: account.tenantId || DEFAULT_TENANT_ID,
      accountId: account.id,
      tokenHash: tokenDigest(token),
      csrfHash: tokenDigest(csrfToken),
      createdAt: createdAt.toISOString(),
      expiresAt: new Date(createdAt.getTime() + this.ttlMs).toISOString(),
    };
    await this.store.update((state) => {
      state.sessions = state.sessions.filter((item) => Date.parse(item.expiresAt) > createdAt.getTime());
      state.sessions.push(session);
      return { sessionId: session.id };
    });
    return { token, csrfToken, expiresAt: session.expiresAt };
  }

  async authenticate(token) {
    if (typeof token !== 'string' || token.length < 40 || token.length > 128) {
      throw new AppError('AUTH_REQUIRED', 'Session token is missing or invalid.');
    }
    const tokenHash = tokenDigest(token);
    const state = await this.store.read();
    const session = state.sessions.find((item) => secureEqual(item.tokenHash, tokenHash));
    if (!session || Date.parse(session.expiresAt) <= this.now().getTime()) {
      throw new AppError('AUTH_REQUIRED', 'Session is not active.');
    }
    const account = state.accounts.find((item) => item.id === session.accountId && item.tenantId === session.tenantId);
    if (!account || account.status !== 'active') throw new AppError('AUTH_REQUIRED', 'Account is not active.');
    return {
      ...getPublicAccount(account, state, this.rootKey),
      sessionId: session.id,
      csrfHash: session.csrfHash,
      expiresAt: session.expiresAt,
      permissions: this.permissionCatalog.listForRole(account.role),
    };
  }

  verifyCsrf(principal, csrfToken) {
    if (!principal || typeof principal.csrfHash !== 'string' || typeof csrfToken !== 'string' || csrfToken.length < 32) return false;
    return secureEqual(principal.csrfHash, tokenDigest(csrfToken));
  }

  async revoke(token) {
    if (typeof token !== 'string' || token.length < 40 || token.length > 128) return false;
    const digest = tokenDigest(token);
    let removed = false;
    await this.store.update((state) => {
      const oldLength = state.sessions.length;
      state.sessions = state.sessions.filter((session) => !secureEqual(session.tokenHash, digest));
      removed = state.sessions.length !== oldLength;
    });
    return removed;
  }
}

module.exports = { SessionService, getPublicAccount, getTenantKey, tokenDigest };
