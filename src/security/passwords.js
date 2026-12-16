'use strict';

const crypto = require('node:crypto');
const { promisify } = require('node:util');
const { AppError } = require('../core/errors');

const scryptAsync = promisify(crypto.scrypt);
const SCRYPT_OPTIONS = Object.freeze({ N: 32_768, r: 8, p: 1, maxmem: 128 * 1024 * 1024 });
const HASH_BYTES = 64;

function normalizeEmail(value) {
  if (typeof value !== 'string') throw new AppError('VALIDATION_ERROR', 'Email must be text.');
  const email = value.trim().toLowerCase();
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new AppError('VALIDATION_ERROR', 'Email format is invalid.');
  }
  return email;
}

function normalizeName(value) {
  if (typeof value !== 'string') throw new AppError('VALIDATION_ERROR', 'Name must be text.');
  const name = value.trim().normalize('NFC');
  const length = [...name].length;
  if (length < 1 || length > 80 || /[\u0000-\u001f\u007f]/.test(name)) {
    throw new AppError('VALIDATION_ERROR', 'Name is invalid.');
  }
  return name;
}

function validatePassword(value) {
  if (typeof value !== 'string' || value.length < 14 || value.length > 128 || /[\u0000-\u001f\u007f]/.test(value)) {
    throw new AppError('VALIDATION_ERROR', 'Password must contain 14 to 128 printable characters.');
  }
  return value;
}

function validateAccountInput(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new AppError('VALIDATION_ERROR', 'Account input must be an object.');
  }
  return {
    name: normalizeName(input.name),
    email: normalizeEmail(input.email),
    password: validatePassword(input.password),
  };
}

async function hashPassword(password, salt = crypto.randomBytes(16)) {
  validatePassword(password);
  const hash = await scryptAsync(password, salt, HASH_BYTES, SCRYPT_OPTIONS);
  return {
    algorithm: 'scrypt',
    cost: SCRYPT_OPTIONS.N,
    salt: Buffer.from(salt).toString('base64url'),
    hash: Buffer.from(hash).toString('base64url'),
  };
}

async function verifyPassword(password, record) {
  if (typeof password !== 'string' || !record || record.algorithm !== 'scrypt'
    || typeof record.salt !== 'string' || typeof record.hash !== 'string') return false;
  const expected = Buffer.from(record.hash, 'base64url');
  if (expected.length !== HASH_BYTES) return false;
  const actual = await scryptAsync(password, Buffer.from(record.salt, 'base64url'), HASH_BYTES, SCRYPT_OPTIONS);
  return crypto.timingSafeEqual(Buffer.from(actual), expected);
}

module.exports = { hashPassword, normalizeEmail, normalizeName, validateAccountInput, validatePassword, verifyPassword };
