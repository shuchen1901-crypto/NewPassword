'use strict';

const crypto = require('node:crypto');
const fs = require('node:fs/promises');
const path = require('node:path');
const { AppError } = require('../core/errors');

const MAGIC = Buffer.from('NHCS', 'ascii');
const FORMAT_VERSION = 1;
const IV_BYTES = 12;
const TAG_BYTES = 16;
const HEADER_BYTES = MAGIC.length + 1 + IV_BYTES + TAG_BYTES;
const DEFAULT_MAX_BYTES = 10 * 1024 * 1024;

function validateState(state) {
  if (!state || typeof state !== 'object' || Array.isArray(state)
    || !Number.isInteger(state.schemaVersion) || state.schemaVersion !== 1) {
    throw new AppError('PERSISTENCE_ERROR', 'Stored state schema is invalid.');
  }
}

class EncryptedStore {
  constructor({ filePath, key, defaultState, maxBytes = DEFAULT_MAX_BYTES }) {
    if (typeof filePath !== 'string' || !filePath) throw new TypeError('filePath is required.');
    if (!Buffer.isBuffer(key) || key.length !== 32) throw new TypeError('A 32-byte encryption key is required.');
    if (!Number.isSafeInteger(maxBytes) || maxBytes < HEADER_BYTES + 2) throw new TypeError('maxBytes is invalid.');
    this.filePath = filePath;
    this.key = Buffer.from(key);
    this.defaultState = structuredClone(defaultState);
    this.maxBytes = maxBytes;
    this.state = null;
    this.loaded = false;
    this.queue = Promise.resolve();
  }

  async load() {
    if (this.loaded) return this.read();
    let bytes;
    try {
      bytes = await fs.readFile(this.filePath);
    } catch (error) {
      if (error.code !== 'ENOENT') throw new AppError('PERSISTENCE_ERROR', 'State file could not be read.', { cause: error });
      validateState(this.defaultState);
      this.state = structuredClone(this.defaultState);
      await this.#write(this.state);
      this.loaded = true;
      return this.read();
    }
    if (bytes.length > this.maxBytes || bytes.length < HEADER_BYTES + 1
      || !bytes.subarray(0, MAGIC.length).equals(MAGIC)
      || bytes[MAGIC.length] !== FORMAT_VERSION) {
      throw new AppError('PERSISTENCE_ERROR', 'State file format is invalid.');
    }
    const ivStart = MAGIC.length + 1;
    const tagStart = ivStart + IV_BYTES;
    const ciphertextStart = tagStart + TAG_BYTES;
    try {
      const decipher = crypto.createDecipheriv('aes-256-gcm', this.key, bytes.subarray(ivStart, tagStart));
      decipher.setAAD(Buffer.concat([MAGIC, Buffer.from([FORMAT_VERSION])]));
      decipher.setAuthTag(bytes.subarray(tagStart, ciphertextStart));
      const plaintext = Buffer.concat([
        decipher.update(bytes.subarray(ciphertextStart)),
        decipher.final(),
      ]);
      const parsed = JSON.parse(plaintext.toString('utf8'));
      validateState(parsed);
      this.state = parsed;
      this.loaded = true;
      return this.read();
    } catch (error) {
      throw new AppError('PERSISTENCE_ERROR', 'State file integrity check failed.', { cause: error });
    }
  }

  async read() {
    if (!this.loaded) throw new AppError('PERSISTENCE_ERROR', 'State store has not been loaded.');
    return structuredClone(this.state);
  }

  async update(mutator) {
    if (!this.loaded) throw new AppError('PERSISTENCE_ERROR', 'State store has not been loaded.');
    if (typeof mutator !== 'function') throw new TypeError('mutator must be a function.');
    const operation = this.queue.then(async () => {
      const draft = structuredClone(this.state);
      const result = await mutator(draft);
      validateState(draft);
      await this.#write(draft);
      this.state = draft;
      return result === undefined ? structuredClone(draft) : structuredClone(result);
    });
    this.queue = operation.catch(() => undefined);
    return operation;
  }

  async #write(state) {
    const plaintext = Buffer.from(JSON.stringify(state), 'utf8');
    if (plaintext.length > this.maxBytes - HEADER_BYTES) {
      throw new AppError('PERSISTENCE_ERROR', 'State exceeds the configured storage limit.');
    }
    const iv = crypto.randomBytes(IV_BYTES);
    const cipher = crypto.createCipheriv('aes-256-gcm', this.key, iv);
    cipher.setAAD(Buffer.concat([MAGIC, Buffer.from([FORMAT_VERSION])]));
    const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final()]);
    const bytes = Buffer.concat([
      MAGIC,
      Buffer.from([FORMAT_VERSION]),
      iv,
      cipher.getAuthTag(),
      ciphertext,
    ]);
    const directory = path.dirname(this.filePath);
    const tempPath = `${this.filePath}.${process.pid}.${crypto.randomUUID()}.tmp`;
    await fs.mkdir(directory, { recursive: true });
    try {
      const handle = await fs.open(tempPath, 'wx', 0o600);
      try {
        await handle.writeFile(bytes);
        await handle.sync();
      } finally {
        await handle.close();
      }
      await fs.rename(tempPath, this.filePath);
    } catch (error) {
      await fs.rm(tempPath, { force: true }).catch(() => undefined);
      throw new AppError('PERSISTENCE_ERROR', 'State file could not be saved.', { cause: error });
    }
  }
}

module.exports = { EncryptedStore };
