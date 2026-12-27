'use strict';

const crypto = require('crypto');

const MAX_REVOKED_TOKENS = 10000;
const FALLBACK_TTL_MS = 30 * 24 * 60 * 60 * 1000;

// Maps revocation key (jti or SHA-256 digest of raw token) -> expiry timestamp in ms.
const revokedTokens = new Map();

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

  if (revokedTokens.size >= maxSize) {
    pruneExpired(now);
    enforceMaxSize(maxSize);
  }

  revokedTokens.delete(key);
  revokedTokens.set(key, expMs);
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

const getRevocationCount = () => {
  pruneExpired();
  return revokedTokens.size;
};

module.exports = {
  MAX_REVOKED_TOKENS,
  revokeToken,
  isTokenRevoked,
  pruneExpired,
  clearRevocations,
  getRevocationCount,
};
