'use strict';

const PUBLIC_MESSAGES = Object.freeze({
  AUTH_REQUIRED: '請先登入後再繼續。',
  FORBIDDEN: '目前帳號沒有執行此操作的權限。',
  VALIDATION_ERROR: '請檢查輸入資料後再試一次。',
  NOT_FOUND: '找不到指定資料。',
  CONFLICT: '資料狀態已變更，請重新整理後再試。',
  RATE_LIMITED: '操作過於頻繁，請稍後再試。',
  SETUP_CLOSED: '系統初始設定已完成。',
  INTERNAL_ERROR: '系統暫時無法完成此操作，請稍後再試。',
});

const STATUS_BY_CODE = Object.freeze({
  AUTH_REQUIRED: 401,
  FORBIDDEN: 403,
  VALIDATION_ERROR: 400,
  NOT_FOUND: 404,
  CONFLICT: 409,
  RATE_LIMITED: 429,
  SETUP_CLOSED: 410,
  INTERNAL_ERROR: 500,
  PERSISTENCE_ERROR: 500,
});

class AppError extends Error {
  constructor(code, internalMessage, options = {}) {
    super(internalMessage || code, options.cause ? { cause: options.cause } : undefined);
    this.name = 'AppError';
    this.code = code;
    this.status = options.status || STATUS_BY_CODE[code] || 500;
    this.traceId = options.traceId || null;
  }
}

function toPublicError(error, traceId = null) {
  const known = error instanceof AppError && Object.hasOwn(PUBLIC_MESSAGES, error.code);
  const code = known ? error.code : 'INTERNAL_ERROR';
  return {
    code,
    message: PUBLIC_MESSAGES[code],
    traceId: traceId || (known ? error.traceId : null) || undefined,
  };
}

module.exports = { AppError, PUBLIC_MESSAGES, STATUS_BY_CODE, toPublicError };
