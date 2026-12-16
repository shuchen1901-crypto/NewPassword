'use strict';

const EVENT_PATTERN = /^[a-z][a-z0-9._-]{1,95}$/;
const TRACE_PATTERN = /^[a-zA-Z0-9-]{8,80}$/;
const CODE_PATTERN = /^[A-Z][A-Z0-9_]{1,63}$/;
const HTTP_METHODS = new Set(['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS']);

function safeFields(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return {};
  const fields = {};
  if (typeof input.event === 'string' && EVENT_PATTERN.test(input.event)) fields.event = input.event;
  if (typeof input.traceId === 'string' && TRACE_PATTERN.test(input.traceId)) fields.traceId = input.traceId;
  if (typeof input.code === 'string' && CODE_PATTERN.test(input.code)) fields.code = input.code;
  if (typeof input.method === 'string' && HTTP_METHODS.has(input.method)) fields.method = input.method;
  if (Number.isInteger(input.statusCode) && input.statusCode >= 100 && input.statusCode <= 599) {
    fields.statusCode = input.statusCode;
  }
  return fields;
}

function createLogger({ writeLine, now = () => new Date() } = {}) {
  const output = writeLine || ((line, level) => {
    const stream = level === 'warn' || level === 'error' ? process.stderr : process.stdout;
    stream.write(`${line}\n`);
  });

  function write(level, input) {
    const record = {
      timestamp: now().toISOString(),
      level,
      ...safeFields(input),
    };
    try {
      output(JSON.stringify(record), level);
    } catch {
      // A logging sink failure must not change application behavior.
    }
  }

  return Object.freeze({
    debug: (input) => write('debug', input),
    info: (input) => write('info', input),
    warn: (input) => write('warn', input),
    error: (input) => write('error', input),
  });
}

module.exports = { createLogger };
