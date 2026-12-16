'use strict';

const { randomUUID } = require('node:crypto');
const { AppError } = require('./errors');

const ALLOWED_STATES = new Set(['started', 'running', 'blocked', 'error', 'aborted', 'finished']);
const SENSITIVE_KEY = /(password|secret|token|email|phone|address|credential|private.?key)/i;

function assertRedacted(value, depth = 0) {
  if (depth > 8) throw new AppError('VALIDATION_ERROR', 'Event payload is too deeply nested.');
  if (Array.isArray(value)) {
    for (const item of value) assertRedacted(item, depth + 1);
    return;
  }
  if (value && typeof value === 'object') {
    for (const [key, item] of Object.entries(value)) {
      if (SENSITIVE_KEY.test(key)) throw new AppError('VALIDATION_ERROR', 'Sensitive data is not allowed in events.');
      assertRedacted(item, depth + 1);
    }
  }
}

class EventBus {
  constructor({ maxListenersPerTenant = 100, maxPayloadBytes = 16_384, maxRememberedKeys = 10_000 } = {}) {
    this.maxListenersPerTenant = maxListenersPerTenant;
    this.maxPayloadBytes = maxPayloadBytes;
    this.maxRememberedKeys = maxRememberedKeys;
    this.listeners = new Map();
    this.idempotency = new Map();
  }

  subscribe(tenantId, listener) {
    if (typeof tenantId !== 'string' || !tenantId || typeof listener !== 'function') {
      throw new AppError('VALIDATION_ERROR', 'Invalid event subscription.');
    }
    const listeners = this.listeners.get(tenantId) || new Set();
    if (listeners.size >= this.maxListenersPerTenant) {
      throw new AppError('RATE_LIMITED', 'Event subscriber limit reached.');
    }
    listeners.add(listener);
    this.listeners.set(tenantId, listeners);
    return () => {
      listeners.delete(listener);
      if (listeners.size === 0) this.listeners.delete(tenantId);
    };
  }

  async publish(input) {
    if (!input || typeof input !== 'object' || Array.isArray(input)) {
      throw new AppError('VALIDATION_ERROR', 'Event envelope is invalid.');
    }
    const { type, version, tenantId, correlationId, idempotencyKey, state, payload } = input;
    if (typeof type !== 'string' || !/^[a-z][a-z0-9.:-]{1,95}$/.test(type)
      || version !== 1
      || typeof tenantId !== 'string' || !tenantId
      || typeof correlationId !== 'string' || !correlationId
      || typeof idempotencyKey !== 'string' || !idempotencyKey
      || !ALLOWED_STATES.has(state)
      || !payload || typeof payload !== 'object' || Array.isArray(payload)) {
      throw new AppError('VALIDATION_ERROR', 'Event envelope is missing required fields.');
    }
    assertRedacted(payload);
    const payloadText = JSON.stringify(payload);
    if (Buffer.byteLength(payloadText, 'utf8') > this.maxPayloadBytes) {
      throw new AppError('VALIDATION_ERROR', 'Event payload is too large.');
    }
    const idempotencyIdentity = `${tenantId}:${type}:${idempotencyKey}`;
    if (this.idempotency.has(idempotencyIdentity)) {
      return { duplicate: true, event: this.idempotency.get(idempotencyIdentity) };
    }

    const event = Object.freeze({
      eventId: randomUUID(),
      occurredAt: new Date().toISOString(),
      type,
      version,
      tenantId,
      correlationId,
      idempotencyKey,
      state,
      payload: JSON.parse(payloadText),
    });
    this.idempotency.set(idempotencyIdentity, event);
    if (this.idempotency.size > this.maxRememberedKeys) {
      const firstKey = this.idempotency.keys().next().value;
      this.idempotency.delete(firstKey);
    }
    for (const listener of this.listeners.get(tenantId) || []) {
      try {
        listener(event);
      } catch {
        // A subscriber cannot break delivery to other subscribers.
      }
    }
    return { duplicate: false, event };
  }
}

module.exports = { EventBus };
