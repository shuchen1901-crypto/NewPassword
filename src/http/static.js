'use strict';

const fs = require('node:fs/promises');
const path = require('node:path');
const { AppError } = require('../core/errors');

const CONTENT_TYPES = Object.freeze({
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.yaml': 'application/yaml; charset=utf-8',
});
const MAX_ASSET_BYTES = 1_000_000;

function createOpenApiHandler(specPath) {
  const absolutePath = path.resolve(specPath);
  return async function serveOpenApi(request, response, { requestUrl }) {
    if (!['GET', 'HEAD'].includes(request.method) || requestUrl.pathname !== '/openapi.yaml') return false;
    try {
      const stat = await fs.stat(absolutePath);
      if (!stat.isFile() || stat.size > MAX_ASSET_BYTES) throw new AppError('NOT_FOUND', 'OpenAPI document is unavailable.');
      const bytes = await fs.readFile(absolutePath);
      response.writeHead(200, {
        'Content-Type': 'application/yaml; charset=utf-8',
        'Content-Length': bytes.length,
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
      });
      response.end(request.method === 'HEAD' ? undefined : bytes);
      return true;
    } catch (error) {
      if (error.code === 'ENOENT') return false;
      if (error instanceof AppError) throw error;
      throw new AppError('INTERNAL_ERROR', 'OpenAPI document could not be read.', { cause: error });
    }
  };
}

function createStaticHandler(publicRoot) {
  const root = path.resolve(publicRoot);
  return async function serveStatic(request, response, { requestUrl }) {
    if (!['GET', 'HEAD'].includes(request.method)) return false;
    let pathname;
    try {
      pathname = decodeURIComponent(requestUrl.pathname);
    } catch {
      throw new AppError('NOT_FOUND', 'Static resource path is invalid.');
    }
    if (pathname.includes('\0') || pathname.includes('\\')) throw new AppError('NOT_FOUND', 'Static resource path is invalid.');
    const relative = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
    if (relative.split('/').some((segment) => segment === '.' || segment === '..')) {
      throw new AppError('NOT_FOUND', 'Static resource path is invalid.');
    }
    const filePath = path.resolve(root, relative);
    if (!filePath.startsWith(`${root}${path.sep}`)) throw new AppError('NOT_FOUND', 'Static resource path is invalid.');
    const extension = path.extname(filePath).toLowerCase();
    const contentType = CONTENT_TYPES[extension];
    if (!contentType) return false;
    let stat;
    try {
      stat = await fs.stat(filePath);
    } catch (error) {
      if (error.code === 'ENOENT' || error.code === 'ENOTDIR') return false;
      throw new AppError('INTERNAL_ERROR', 'Static asset could not be read.', { cause: error });
    }
    if (!stat.isFile() || stat.size > MAX_ASSET_BYTES) {
      throw new AppError('NOT_FOUND', 'Static resource is unavailable.');
    }
    let bytes;
    try {
      bytes = await fs.readFile(filePath);
    } catch (error) {
      throw new AppError('INTERNAL_ERROR', 'Static asset could not be read.', { cause: error });
    }
    response.writeHead(200, {
      'Content-Type': contentType,
      'Content-Length': bytes.length,
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
    });
    response.end(request.method === 'HEAD' ? undefined : bytes);
    return true;
  };
}

module.exports = { createOpenApiHandler, createStaticHandler };
