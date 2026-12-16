'use strict';

const crypto = require('node:crypto');
const { AppError } = require('../core/errors');

function publicNotification(item) {
  return {
    id: item.id,
    type: item.type,
    message: item.message,
    isRead: item.isRead,
    createdAt: item.createdAt,
  };
}

class NotificationsService {
  constructor({ store, now = () => new Date() }) {
    this.store = store;
    this.now = now;
  }

  async list(principal) {
    if (!principal || !principal.permissions.includes('notifications:read:self')) {
      throw new AppError(principal ? 'FORBIDDEN' : 'AUTH_REQUIRED', 'Notification access denied.');
    }
    const state = await this.store.read();
    return state.notifications
      .filter((item) => item.tenantId === principal.tenantId && item.accountId === principal.id)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .map(publicNotification);
  }

  async markRead(principal, id, isRead) {
    if (!principal || !principal.permissions.includes('notifications:update:self')) {
      throw new AppError(principal ? 'FORBIDDEN' : 'AUTH_REQUIRED', 'Notification update denied.');
    }
    if (typeof isRead !== 'boolean') throw new AppError('VALIDATION_ERROR', 'Read state must be true or false.');
    let updated;
    await this.store.update((state) => {
      const item = state.notifications.find((entry) => entry.id === id
        && entry.tenantId === principal.tenantId && entry.accountId === principal.id);
      if (!item) throw new AppError('NOT_FOUND', 'Notification was not found.');
      item.isRead = isRead;
      item.updatedAt = this.now().toISOString();
      state.auditLogs.push({
        id: crypto.randomUUID(), tenantId: principal.tenantId, actorId: principal.id,
        action: isRead ? 'notification.read' : 'notification.unread', targetId: id,
        createdAt: item.updatedAt,
      });
      updated = publicNotification(item);
    });
    return updated;
  }

  async remove(principal, id) {
    if (!principal || !principal.permissions.includes('notifications:update:self')) {
      throw new AppError(principal ? 'FORBIDDEN' : 'AUTH_REQUIRED', 'Notification update denied.');
    }
    await this.store.update((state) => {
      const index = state.notifications.findIndex((entry) => entry.id === id
        && entry.tenantId === principal.tenantId && entry.accountId === principal.id);
      if (index < 0) throw new AppError('NOT_FOUND', 'Notification was not found.');
      state.notifications.splice(index, 1);
      state.auditLogs.push({
        id: crypto.randomUUID(), tenantId: principal.tenantId, actorId: principal.id,
        action: 'notification.deleted', targetId: id, createdAt: this.now().toISOString(),
      });
    });
  }
}

module.exports = { NotificationsService, publicNotification };
