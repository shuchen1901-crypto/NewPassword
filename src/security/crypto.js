'use strict';

const crypto = require('node:crypto');
const { AppError } = require('../core/errors');

function seal(key, value, purpose) {
  if (!Buffer.isBuffer(key) || key.length !== 32 || typeof purpose !== 'string' || !purpose) {
    throw new TypeError('A 32-byte key and a purpose are required.');
  }
  const plaintext = Buffer.isBuffer(value) ? value : Buffer.from(String(value), 'utf8');
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  cipher.setAAD(Buffer.from(purpose, 'utf8'));
  const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  return Object.freeze({
    version: 1,
    iv: iv.toString('base64url'),
    tag: cipher.getAuthTag().toString('base64url'),
    ciphertext: ciphertext.toString('base64url'),
  });
}

function unseal(key, envelope, purpose) {
  if (!Buffer.isBuffer(key) || key.length !== 32 || !envelope || envelope.version !== 1
    || typeof envelope.iv !== 'string' || typeof envelope.tag !== 'string'
    || typeof envelope.ciphertext !== 'string') {
    throw new AppError('PERSISTENCE_ERROR', 'Encrypted field envelope is invalid.');
  }
  try {
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(envelope.iv, 'base64url'));
    decipher.setAAD(Buffer.from(purpose, 'utf8'));
    decipher.setAuthTag(Buffer.from(envelope.tag, 'base64url'));
    return Buffer.concat([
      decipher.update(Buffer.from(envelope.ciphertext, 'base64url')),
      decipher.final(),
    ]);
  } catch (error) {
    throw new AppError('PERSISTENCE_ERROR', 'Encrypted field integrity check failed.', { cause: error });
  }
}

function lookupDigest(key, value) {
  return crypto.createHmac('sha256', key).update(value, 'utf8').digest('base64url');
}

function secureEqual(left, right) {
  const a = crypto.createHash('sha256').update(String(left)).digest();
  const b = crypto.createHash('sha256').update(String(right)).digest();
  return crypto.timingSafeEqual(a, b);
}

module.exports = { lookupDigest, seal, secureEqual, unseal };
