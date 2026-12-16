'use strict';

const { isIP } = require('node:net');
const { AppError } = require('../core/errors');
const { secureEqual } = require('../security/crypto');
const { writeJson } = require('../server');

const SESSION_COOKIE = 'nanhu_session';
const CSRF_COOKIE = 'nanhu_csrf';

function parseCookies(header = '') {
  const cookies = new Map();
  for (const part of header.split(';')) {
    const separator = part.indexOf('=');
    if (separator <= 0) continue;
    const name = part.slice(0, separator).trim();
    const value = part.slice(separator + 1).trim();
    if (name && !cookies.has(name)) cookies.set(name, value);
  }
  return cookies;
}

async function readJson(request, maxBytes) {
  const contentType = (request.headers['content-type'] || '').split(';', 1)[0].trim().toLowerCase();
  if (contentType !== 'application/json') throw new AppError('VALIDATION_ERROR', 'Content-Type must be application/json.');
  const chunks = [];
  let size = 0;
  for await (const chunk of request) {
    size += chunk.length;
    if (size > maxBytes) {
      request.resume();
      throw new AppError('VALIDATION_ERROR', 'Request body is too large.', { status: 413 });
    }
    chunks.push(chunk);
  }
  if (size === 0) return {};
  try {
    const parsed = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('Expected object.');
    return parsed;
  } catch (error) {
    throw new AppError('VALIDATION_ERROR', 'Request JSON is invalid.', { cause: error });
  }
}

function getSessionToken(request) {
  const authorization = request.headers.authorization;
  if (typeof authorization === 'string' && authorization.startsWith('Bearer ')) {
    return { token: authorization.slice(7).trim(), kind: 'bearer' };
  }
  return { token: parseCookies(request.headers.cookie).get(SESSION_COOKIE) || '', kind: 'cookie' };
}

function setSessionCookies(config, session) {
  const secure = config.secureCookies ? '; Secure' : '';
  const maxAge = Math.max(0, Math.floor((Date.parse(session.expiresAt) - Date.now()) / 1000));
  return [
    `${SESSION_COOKIE}=${session.token}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${maxAge}${secure}`,
    `${CSRF_COOKIE}=${session.csrfToken}; Path=/; SameSite=Strict; Max-Age=${maxAge}${secure}`,
  ];
}

function clearSessionCookies(config) {
  const secure = config.secureCookies ? '; Secure' : '';
  return [
    `${SESSION_COOKIE}=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0${secure}`,
    `${CSRF_COOKIE}=; Path=/; SameSite=Strict; Max-Age=0${secure}`,
  ];
}

async function validateOrigin(request, config, platform) {
  const origin = request.headers.origin;
  const allowedOrigins = platform ? await platform.getAllowedOrigins() : config.allowedOrigins;
  if (origin && !allowedOrigins.includes(origin)) {
    throw new AppError('FORBIDDEN', 'Request origin is not allowed.');
  }
}

async function requirePrincipal(request, sessions) {
  const credentials = getSessionToken(request);
  if (!credentials.token) throw new AppError('AUTH_REQUIRED', 'Session is missing.');
  const principal = await sessions.authenticate(credentials.token);
  return { ...credentials, principal };
}

function requireCsrf(request, credentials, sessions) {
  if (credentials.kind === 'bearer') return;
  const cookies = parseCookies(request.headers.cookie);
  const cookieToken = cookies.get(CSRF_COOKIE) || '';
  const headerToken = request.headers['x-csrf-token'] || '';
  if (!cookieToken || !headerToken || !secureEqual(cookieToken, headerToken)
    || !sessions.verifyCsrf(credentials.principal, headerToken)) {
    throw new AppError('FORBIDDEN', 'CSRF token is missing or invalid.');
  }
}

function requirePermission(permissionCatalog, principal, permissionId) {
  if (!permissionCatalog.has(principal.role, permissionId)) {
    throw new AppError('FORBIDDEN', `Permission denied: ${permissionId}.`);
  }
}

function normalizeIpAddress(value) {
  if (typeof value !== 'string') return null;
  let address = value.trim().toLowerCase();
  if (address.startsWith('::ffff:') && isIP(address.slice(7)) === 4) address = address.slice(7);
  return isIP(address) ? address : null;
}

function getClientAddress(request, trustedProxyAddresses) {
  const socketAddress = normalizeIpAddress(request.socket?.remoteAddress);
  if (!socketAddress) return request.socket?.remoteAddress || 'unknown';
  const trustedProxies = new Set(trustedProxyAddresses);
  if (!trustedProxies.has(socketAddress)) return socketAddress;

  const forwardedHeader = request.headers?.['x-forwarded-for'];
  if (typeof forwardedHeader !== 'string') return socketAddress;
  const forwardedAddresses = forwardedHeader.split(',').map(normalizeIpAddress);
  if (!forwardedAddresses.length || forwardedAddresses.some((address) => !address)) return socketAddress;

  let clientAddress = socketAddress;
  for (let index = forwardedAddresses.length - 1;
    index >= 0 && trustedProxies.has(clientAddress);
    index -= 1) {
    clientAddress = forwardedAddresses[index];
  }
  return clientAddress;
}

function createRateLimiter({ windowMs = 60_000, max = 10, now = () => Date.now(), trustedProxyAddresses = [] } = {}) {
  const buckets = new Map();
  return (request, route) => {
    const key = `${route}:${getClientAddress(request, trustedProxyAddresses)}`;
    const current = now();
    let bucket = buckets.get(key);
    if (!bucket || bucket.expiresAt <= current) bucket = { count: 0, expiresAt: current + windowMs };
    bucket.count += 1;
    buckets.set(key, bucket);
    if (buckets.size > 10_000) {
      for (const [itemKey, item] of buckets) if (item.expiresAt <= current) buckets.delete(itemKey);
    }
    if (bucket.count > max) throw new AppError('RATE_LIMITED', 'Rate limit exceeded.');
  };
}

function publicPrincipal(principal) {
  return {
    id: principal.id,
    tenantId: principal.tenantId,
    role: principal.role,
    name: principal.name,
    email: principal.email,
    expiresAt: principal.expiresAt,
  };
}

function createApiHandler({ config, accounts, sessions, permissionCatalog, courses, enrollments, platform, logger }) {
  const rateLimit = createRateLimiter({ trustedProxyAddresses: config.trustedProxyAddresses || [] });
  return async function handleApi(request, response, { traceId, requestUrl }) {
    if (!requestUrl.pathname.startsWith('/api/')) return false;
    const route = `${request.method} ${requestUrl.pathname}`;
    try {
      if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(request.method)) await validateOrigin(request, config, platform);

      if (request.method === 'GET' && requestUrl.pathname === '/api/setup/status') {
        writeJson(response, 200, { managerConfigured: await accounts.isManagerConfigured() });
        return true;
      }

      if (request.method === 'POST' && requestUrl.pathname === '/api/setup') {
        rateLimit(request, route);
        const body = await readJson(request, config.maxBodyBytes);
        const result = await accounts.bootstrapManager(body);
        writeJson(response, 201, result);
        return true;
      }

      if (request.method === 'POST' && requestUrl.pathname === '/api/register') {
        rateLimit(request, route);
        const body = await readJson(request, config.maxBodyBytes);
        const result = await accounts.registerStudent(body);
        writeJson(response, 201, result);
        return true;
      }

      if (request.method === 'POST' && requestUrl.pathname === '/api/login') {
        rateLimit(request, route);
        const body = await readJson(request, config.maxBodyBytes);
        const result = await accounts.login(body);
        const cookies = setSessionCookies(config, result);
        writeJson(response, 200, {
          user: result.user,
          permissions: result.permissions,
          expiresAt: result.expiresAt,
        }, { 'Set-Cookie': cookies });
        return true;
      }

      if (request.method === 'GET' && requestUrl.pathname === '/api/session') {
        const credentials = getSessionToken(request);
        if (!credentials.token) {
          writeJson(response, 200, { user: null, permissions: [] });
          return true;
        }
        try {
          const principal = await sessions.authenticate(credentials.token);
          writeJson(response, 200, { user: publicPrincipal(principal), permissions: principal.permissions });
        } catch (error) {
          if (error.code !== 'AUTH_REQUIRED') throw error;
          writeJson(response, 200, { user: null, permissions: [] }, { 'Set-Cookie': clearSessionCookies(config) });
        }
        return true;
      }

      if (request.method === 'POST' && requestUrl.pathname === '/api/logout') {
        const credentials = await requirePrincipal(request, sessions);
        requireCsrf(request, credentials, sessions);
        await sessions.revoke(credentials.token);
        writeJson(response, 200, { signedOut: true }, { 'Set-Cookie': clearSessionCookies(config) });
        return true;
      }

      if (request.method === 'GET' && requestUrl.pathname === '/api/courses') {
        const { principal } = await requirePrincipal(request, sessions);
        requirePermission(permissionCatalog, principal, 'courses:read');
        if (!courses) throw new AppError('NOT_FOUND', 'Course service is unavailable.');
        writeJson(response, 200, { courses: await courses.search(principal, Object.fromEntries(requestUrl.searchParams)) });
        return true;
      }

      const courseMatch = requestUrl.pathname.match(/^\/api\/courses\/([0-9a-f-]{36})$/i);
      if (request.method === 'GET' && courseMatch) {
        const { principal } = await requirePrincipal(request, sessions);
        requirePermission(permissionCatalog, principal, 'courses:read');
        if (!courses) throw new AppError('NOT_FOUND', 'Course service is unavailable.');
        writeJson(response, 200, { course: await courses.getById(principal, courseMatch[1]) });
        return true;
      }

      if (request.method === 'POST' && requestUrl.pathname === '/api/courses') {
        const credentials = await requirePrincipal(request, sessions);
        requireCsrf(request, credentials, sessions);
        requirePermission(permissionCatalog, credentials.principal, 'courses:manage');
        if (!courses) throw new AppError('NOT_FOUND', 'Course service is unavailable.');
        const body = await readJson(request, config.maxBodyBytes);
        const created = await courses.create(credentials.principal, body);
        writeJson(response, 201, { course: created });
        return true;
      }

      if (request.method === 'PATCH' && courseMatch) {
        const credentials = await requirePrincipal(request, sessions);
        requireCsrf(request, credentials, sessions);
        requirePermission(permissionCatalog, credentials.principal, 'courses:manage');
        if (!courses) throw new AppError('NOT_FOUND', 'Course service is unavailable.');
        const body = await readJson(request, config.maxBodyBytes);
        writeJson(response, 200, { course: await courses.update(credentials.principal, courseMatch[1], body) });
        return true;
      }

      if (request.method === 'POST' && requestUrl.pathname === '/api/enrollments') {
        const credentials = await requirePrincipal(request, sessions);
        requireCsrf(request, credentials, sessions);
        requirePermission(permissionCatalog, credentials.principal, 'enrollments:create:self');
        if (!enrollments) throw new AppError('NOT_FOUND', 'Enrollment service is unavailable.');
        const body = await readJson(request, config.maxBodyBytes);
        const idempotencyKey = request.headers['idempotency-key'];
        const result = await enrollments.submit(credentials.principal, body.courseId, idempotencyKey);
        writeJson(response, result.duplicate ? 200 : 201, result);
        return true;
      }

      if (platform && await platform.handleApi(request, response, {
        traceId,
        requestUrl,
        principalLoader: () => requirePrincipal(request, sessions),
        readJson: (httpRequest) => readJson(httpRequest, config.maxBodyBytes),
        requireCsrf: (httpRequest, credentials) => requireCsrf(httpRequest, credentials, sessions),
        writeJson,
      })) return true;
      writeJson(response, 404, { error: { code: 'NOT_FOUND', message: '找不到指定資源。', traceId } });
      return true;
    } catch (error) {
      const publicError = require('../core/errors').toPublicError(error, traceId);
      const statusCode = Number.isInteger(error.status) ? error.status : 500;
      const logLevel = statusCode >= 500 ? 'error' : 'warn';
      if (logger && typeof logger[logLevel] === 'function') {
        try {
          await logger[logLevel]({
            event: 'http.request.failed', traceId, code: publicError.code,
            method: request.method, statusCode,
          });
        } catch {
          // A logging sink failure must not prevent a safe HTTP error response.
        }
      }
      writeJson(response, error.status || 500, { error: publicError });
      return true;
    }
  };
}

module.exports = { createApiHandler, getSessionToken, parseCookies, readJson, requireCsrf, requirePermission };
