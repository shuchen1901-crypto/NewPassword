'use strict';

const crypto = require('node:crypto');
const { AppError } = require('../core/errors');

const SAFE_TASKS = new Set(['health_snapshot', 'cleanup_expired_sessions']);
const MAX_TIMEOUT = 2_147_000_000;

class SchedulerService {
  constructor({ store, eventBus, now = () => new Date() }) {
    this.store = store;
    this.eventBus = eventBus;
    this.now = now;
    this.timers = new Map();
    this.closed = false;
  }

  async restore() {
    const state = await this.store.read();
    for (const job of state.schedules || []) if (job.status === 'scheduled') this.#arm(job);
  }

  async list(tenantId) {
    const state = await this.store.read();
    return (state.schedules || []).filter((job) => job.tenantId === tenantId)
      .sort((a, b) => a.runAt.localeCompare(b.runAt))
      .map(({ id, task, runAt, status, createdAt, completedAt }) => ({ id, task, runAt, status, createdAt, completedAt }));
  }

  async schedule(principal, task, runAt) {
    if (!SAFE_TASKS.has(task)) throw new AppError('VALIDATION_ERROR', 'Scheduled task is not available.');
    const due = Date.parse(runAt);
    const current = this.now().getTime();
    if (typeof runAt !== 'string' || !Number.isFinite(due) || due <= current || due > current + 365 * 24 * 60 * 60 * 1000) {
      throw new AppError('VALIDATION_ERROR', 'Schedule time must be within the next 365 days.');
    }
    const job = {
      id: crypto.randomUUID(), tenantId: principal.tenantId, task,
      runAt: new Date(due).toISOString(), status: 'scheduled',
      createdBy: principal.id, createdAt: this.now().toISOString(),
    };
    await this.store.update((state) => {
      state.schedules ||= [];
      state.schedules.push(job);
      state.auditLogs.push({ id: crypto.randomUUID(), tenantId: principal.tenantId, actorId: principal.id,
        action: 'schedule.created', targetId: job.id, createdAt: job.createdAt });
    });
    this.#arm(job);
    await this.#publish(job, 'started');
    return this.#public(job);
  }

  async cancel(principal, id) {
    let removed = false;
    await this.store.update((state) => {
      const job = (state.schedules || []).find((item) => item.id === id && item.tenantId === principal.tenantId);
      if (!job) throw new AppError('NOT_FOUND', 'Schedule was not found.');
      if (job.status !== 'scheduled') throw new AppError('CONFLICT', 'Only a scheduled task can be cancelled.');
      job.status = 'aborted';
      job.completedAt = this.now().toISOString();
      state.auditLogs.push({ id: crypto.randomUUID(), tenantId: principal.tenantId, actorId: principal.id,
        action: 'schedule.cancelled', targetId: id, createdAt: job.completedAt });
      removed = true;
    });
    const timer = this.timers.get(id);
    if (timer) clearTimeout(timer);
    this.timers.delete(id);
    if (removed) await this.#publish({ id, tenantId: principal.tenantId, task: 'scheduled_task' }, 'aborted');
    return removed;
  }

  close() {
    this.closed = true;
    for (const timer of this.timers.values()) clearTimeout(timer);
    this.timers.clear();
  }

  #public(job) {
    return { id: job.id, task: job.task, runAt: job.runAt, status: job.status, createdAt: job.createdAt, completedAt: job.completedAt };
  }

  #arm(job) {
    if (this.closed || this.timers.has(job.id)) return;
    const remaining = Date.parse(job.runAt) - this.now().getTime();
    const timer = setTimeout(() => {
      this.timers.delete(job.id);
      if (remaining > MAX_TIMEOUT) this.#arm(job);
      else this.#run(job).catch(() => undefined);
    }, Math.max(0, Math.min(remaining, MAX_TIMEOUT)));
    timer.unref?.();
    this.timers.set(job.id, timer);
  }

  async #run(job) {
    let result;
    await this.store.update((state) => {
      const current = (state.schedules || []).find((item) => item.id === job.id && item.status === 'scheduled');
      if (!current) return;
      current.status = 'running';
      result = current;
    });
    if (!result) return;
    await this.#publish(job, 'running');
    let summary;
    try {
      if (job.task === 'health_snapshot') {
        const state = await this.store.read();
        summary = { tenantRecords: ['accounts', 'courses', 'enrollments'].reduce((n, key) => n
          + state[key].filter((item) => item.tenantId === job.tenantId).length, 0) };
      } else if (job.task === 'cleanup_expired_sessions') {
        let removed = 0;
        await this.store.update((state) => {
          const before = state.sessions.length;
          state.sessions = state.sessions.filter((session) => session.tenantId !== job.tenantId
            || Date.parse(session.expiresAt) > this.now().getTime());
          removed = before - state.sessions.length;
        });
        summary = { expiredSessionsRemoved: removed };
      }
      await this.store.update((state) => {
        const current = state.schedules.find((item) => item.id === job.id);
        if (!current) return;
        current.status = 'finished';
        current.completedAt = this.now().toISOString();
        current.result = summary;
        state.auditLogs.push({ id: crypto.randomUUID(), tenantId: job.tenantId, actorId: current.createdBy,
          action: 'schedule.finished', targetId: job.id, createdAt: current.completedAt });
      });
      await this.#publish(job, 'finished', summary);
    } catch {
      await this.store.update((state) => {
        const current = state.schedules.find((item) => item.id === job.id);
        if (current) { current.status = 'error'; current.completedAt = this.now().toISOString(); }
      });
      await this.#publish(job, 'error');
    }
  }

  async #publish(job, status, summary = {}) {
    if (!this.eventBus) return;
    await this.eventBus.publish({ type: 'schedule.operation', version: 1, tenantId: job.tenantId,
      correlationId: job.id, idempotencyKey: `${job.id}:${status}`, state: status,
      payload: { task: job.task, status, ...summary } });
  }
}

module.exports = { SchedulerService, SAFE_TASKS };
