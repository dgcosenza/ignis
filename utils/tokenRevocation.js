'use strict';

const crypto = require('crypto');
const Logger = require('./Logger');

const logger = new Logger();

const MAX_REVOKED_TOKENS = 10000;
const FALLBACK_TTL_MS = 30 * 24 * 60 * 60 * 1000;

// In-memory mirror mapping revocation key (`jti:<uuid>` or `tok:<sha256>`) ->
// expiry timestamp in ms. Backed by SQLite `auth_revoked_sessions` when
// initialized via initRevocationStore(sequelize) so revocations survive restarts.
const revokedTokens = new Map();
let dbSequelize = null;

const tokenHashKey = (token) =>
  `tok:${crypto.createHash('sha256').update(String(token)).digest('base64url')}`;

const getRevocationKey = (token, decoded) => {
  if (decoded && typeof decoded.jti === 'string' && decoded.jti.length > 0) {
    return `jti:${decoded.jti}`;
  }
  if (typeof token === 'string' && token.length > 0) {
    return tokenHashKey(token);
  }
  return null;
};

const getDbJti = (token, decoded) => {
  if (decoded && typeof decoded.jti === 'string' && decoded.jti.length > 0) {
    return decoded.jti;
  }
  if (typeof token === 'string' && token.length > 0) {
    return tokenHashKey(token);
  }
  return null;
};

const dbJtiToMapKey = (dbJti) =>
  typeof dbJti === 'string' && dbJti.startsWith('tok:')
    ? dbJti
    : `jti:${dbJti}`;

const pruneExpired = (now = Date.now()) => {
  for (const [key, expMs] of revokedTokens.entries()) {
    if (expMs <= now) {
      revokedTokens.delete(key);
    }
  }
};

const enforceMaxSize = (maxSize = MAX_REVOKED_TOKENS) => {
  while (revokedTokens.size >= maxSize) {
    const oldestKey = revokedTokens.keys().next().value;
    if (oldestKey === undefined) break;
    revokedTokens.delete(oldestKey);
  }
};

const recordInMemory = (key, expMs, maxSize = MAX_REVOKED_TOKENS, now = Date.now()) => {
  if (revokedTokens.size >= maxSize) {
    pruneExpired(now);
    enforceMaxSize(maxSize);
  }
  revokedTokens.delete(key);
  revokedTokens.set(key, expMs);
};

const initRevocationStore = async (sequelize) => {
  dbSequelize = sequelize || null;
  if (!dbSequelize) return 0;

  const nowSec = Math.floor(Date.now() / 1000);
  await dbSequelize.query('DELETE FROM auth_revoked_sessions WHERE exp <= ?', {
    replacements: [nowSec],
  });

  const [rows] = await dbSequelize.query(
    'SELECT jti, exp FROM auth_revoked_sessions WHERE exp > ?',
    { replacements: [nowSec] }
  );

  let loaded = 0;
  for (const row of rows || []) {
    if (!row || typeof row.jti !== 'string' || !row.jti) continue;
    const expMs = Number(row.exp) * 1000;
    if (!Number.isFinite(expMs) || expMs <= Date.now()) continue;
    recordInMemory(dbJtiToMapKey(row.jti), expMs);
    loaded += 1;
  }

  return loaded;
};

const detachRevocationStore = () => {
  dbSequelize = null;
};

const revokeToken = (token, decoded, { maxSize = MAX_REVOKED_TOKENS } = {}) => {
  const key = getRevocationKey(token, decoded);
  if (!key) return false;

  const now = Date.now();
  const expMs =
    decoded && typeof decoded.exp === 'number' && Number.isFinite(decoded.exp)
      ? decoded.exp * 1000
      : now + FALLBACK_TTL_MS;

  if (expMs <= now) {
    return false;
  }

  recordInMemory(key, expMs, maxSize, now);
  return true;
};

const revokeTokenAsync = async (
  token,
  decoded,
  { maxSize = MAX_REVOKED_TOKENS } = {}
) => {
  const key = getRevocationKey(token, decoded);
  const dbJti = getDbJti(token, decoded);
  if (!key || !dbJti) return false;

  const now = Date.now();
  const expMs =
    decoded && typeof decoded.exp === 'number' && Number.isFinite(decoded.exp)
      ? decoded.exp * 1000
      : now + FALLBACK_TTL_MS;

  if (expMs <= now) {
    return false;
  }

  recordInMemory(key, expMs, maxSize, now);

  if (dbSequelize) {
    const expSec = Math.ceil(expMs / 1000);
    const nowSec = Math.floor(now / 1000);
    try {
      await dbSequelize.query(
        'INSERT OR REPLACE INTO auth_revoked_sessions (jti, exp) VALUES (?, ?)',
        { replacements: [dbJti, expSec] }
      );
      await dbSequelize.query(
        'DELETE FROM auth_revoked_sessions WHERE exp <= ?',
        { replacements: [nowSec] }
      );
    } catch (err) {
      logger.log(
        `Failed to persist revoked session to SQLite: ${err.message}`,
        'WARN'
      );
      throw err;
    }
  }

  return true;
};

const isTokenRevoked = (token, decoded) => {
  const now = Date.now();
  const keys = [];
  if (decoded && typeof decoded.jti === 'string' && decoded.jti.length > 0) {
    keys.push(`jti:${decoded.jti}`);
  }
  if (typeof token === 'string' && token.length > 0) {
    keys.push(tokenHashKey(token));
  }

  for (const key of keys) {
    const expMs = revokedTokens.get(key);
    if (expMs === undefined) continue;
    if (expMs <= now) {
      revokedTokens.delete(key);
      continue;
    }
    return true;
  }

  return false;
};

const clearRevocations = () => {
  revokedTokens.clear();
};

const clearRevocationsAsync = async () => {
  revokedTokens.clear();
  if (dbSequelize) {
    await dbSequelize.query('DELETE FROM auth_revoked_sessions');
  }
};

const getRevocationCount = () => {
  pruneExpired();
  return revokedTokens.size;
};

module.exports = {
  MAX_REVOKED_TOKENS,
  initRevocationStore,
  detachRevocationStore,
  revokeToken,
  revokeTokenAsync,
  isTokenRevoked,
  pruneExpired,
  clearRevocations,
  clearRevocationsAsync,
  getRevocationCount,
};
