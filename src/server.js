'use strict';

const http = require('node:http');
const crypto = require('node:crypto');
const { loadConfig } = require('./config');
const { toPublicError } = require('./core/errors');

function writeJson(response, statusCode, value, headers = {}) {
  const body = Buffer.from(JSON.stringify(value), 'utf8');
  response.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': body.length,
    'Cache-Control': 'no-store',
    ...headers,
  });
  response.end(body);
}

function applySecurityHeaders(response) {
  response.setHeader('Content-Security-Policy', "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'");
  response.setHeader('X-Content-Type-Options', 'nosniff');
  response.setHeader('X-Frame-Options', 'DENY');
  response.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  response.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  response.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
}

function createApplication({ config, services = {} }) {
  if (!config || !Array.isArray(config.allowedOrigins)) throw new TypeError('Application config is required.');
  const server = http.createServer(async (request, response) => {
    const traceId = crypto.randomUUID();
    applySecurityHeaders(response);
    response.setHeader('X-Trace-Id', traceId);
    response.setHeader('X-App-Version', config.version);

    try {
      const origin = request.headers.origin;
      const allowedOrigins = services.getAllowedOrigins ? await services.getAllowedOrigins() : config.allowedOrigins;
      if (origin && allowedOrigins.includes(origin)) {
        response.setHeader('Access-Control-Allow-Origin', origin);
        response.setHeader('Access-Control-Allow-Credentials', 'true');
        response.setHeader('Vary', 'Origin');
        response.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,PATCH,DELETE,OPTIONS');
        response.setHeader('Access-Control-Allow-Headers', 'Content-Type, X-CSRF-Token, Authorization, Idempotency-Key');
      }
      if (request.method === 'OPTIONS') {
        if (origin && !allowedOrigins.includes(origin)) {
          writeJson(response, 403, { error: { code: 'FORBIDDEN', message: '來源未授權。', traceId } });
          return;
        }
        response.writeHead(204, { 'Cache-Control': 'no-store' });
        response.end();
        return;
      }
      const requestUrl = new URL(request.url, config.appOrigin);
      if (request.method === 'GET' && requestUrl.pathname === '/health/live') {
        writeJson(response, 200, { status: 'ok', version: config.version });
        return;
      }
      if (request.method === 'GET' && requestUrl.pathname === '/health/ready') {
        const ready = !services.store || services.store.loaded === true;
        writeJson(response, ready ? 200 : 503, {
          status: ready ? 'ready' : 'not_ready',
          version: config.version,
        });
        return;
      }
      if (services.handleRequest && await services.handleRequest(request, response, { traceId, requestUrl })) return;
      if (services.serveOpenApi && await services.serveOpenApi(request, response, { requestUrl })) return;
      if (services.serveStatic && await services.serveStatic(request, response, { requestUrl })) return;
      writeJson(response, 404, { error: { code: 'NOT_FOUND', message: '找不到指定資源。', traceId } });
    } catch (error) {
      if (response.headersSent) {
        response.destroy();
        return;
      }
      const publicError = toPublicError(error, traceId);
      const statusCode = Number.isInteger(error.status) ? error.status : 500;
      const logLevel = statusCode >= 500 ? 'error' : 'warn';
      if (services.logger && typeof services.logger[logLevel] === 'function') {
        try {
          await services.logger[logLevel]({
            event: 'http.request.failed', traceId, code: publicError.code,
            method: request.method, statusCode,
          });
        } catch {
          // A logging sink failure must not prevent a safe HTTP error response.
        }
      }
      writeJson(response, error.status || 500, { error: publicError });
    }
  });
  server.requestTimeout = 15_000;
  server.headersTimeout = 10_000;
  server.keepAliveTimeout = 5_000;
  server.maxRequestsPerSocket = 100;
  return server;
}

async function start() {
  const config = loadConfig();
  const { server } = await require('./app').createSystem({ config });
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(config.port, config.host, resolve);
  });
  process.stdout.write(`南湖社大報名系統 ${config.version} 已啟動於 ${config.host}:${config.port}\n`);
  let shuttingDown = false;
  const shutdown = () => {
    if (shuttingDown) return;
    shuttingDown = true;
    server.close(() => process.exit(0));
    server.closeAllConnections?.();
  };
  process.once('SIGINT', shutdown);
  process.once('SIGTERM', shutdown);
  return server;
}

if (require.main === module) {
  start().catch(() => {
    process.stderr.write('系統啟動失敗：請檢查必要設定與加密金鑰。\n');
    process.exitCode = 1;
  });
}

module.exports = { applySecurityHeaders, createApplication, start, writeJson };
