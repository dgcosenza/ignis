'use strict';

const net = require('net');
const Logger = require('./Logger');

const logger = new Logger();

const LOGIN_WINDOW_MS = 15 * 60 * 1000; // 15 minutes
const LOGIN_MAX_FAILED_ATTEMPTS = 5;
const VALIDATE_WINDOW_MS = 15 * 60 * 1000;
const VALIDATE_MAX_FAILED_ATTEMPTS = 60;
const MAX_MEMORY_BUCKETS = 4096;
const GLOBAL_PRUNE_INTERVAL_MS = 60 * 1000;

let dbSequelize = null;
let lastGlobalPruneMs = 0;

// Bounded in-memory fallback used when no SQLite store is attached (e.g. unit tests).
const memoryBuckets = new Map();
// Synchronous per-bucket in-flight attempt counter to prevent concurrent
// brute-force TOCTOU bypasses while Argon2id hashing is in progress.
const inFlightBuckets = new Map();

const decrementInFlight = (bucketKey) => {
  const cur = inFlightBuckets.get(bucketKey) || 0;
  if (cur <= 1) {
    inFlightBuckets.delete(bucketKey);
  } else {
    inFlightBuckets.set(bucketKey, cur - 1);
  }
};

// Parse an IPv6 string (including compressed "::" and trailing dotted-quad IPv4)
// into 8 unsigned 16-bit hextets, or null if malformed.
const parseIpv6Hextets = (ip) => {
  let addr = ip.toLowerCase();
  // Handle embedded IPv4 suffix (e.g. ::ffff:192.0.2.128)
  const lastColon = addr.lastIndexOf(':');
  const tail = lastColon >= 0 ? addr.slice(lastColon + 1) : '';
  if (tail.includes('.')) {
    if (net.isIP(tail) !== 4) return null;
    const octets = tail.split('.').map(Number);
    const hi = ((octets[0] << 8) | octets[1]).toString(16);
    const lo = ((octets[2] << 8) | octets[3]).toString(16);
    addr = `${addr.slice(0, lastColon + 1)}${hi}:${lo}`;
  }

  const halves = addr.split('::');
  if (halves.length > 2) return null;

  const parsePart = (part) => {
    if (!part) return [];
    const groups = part.split(':');
    const out = [];
    for (const g of groups) {
      if (!/^[0-9a-f]{1,4}$/.test(g)) return null;
      out.push(parseInt(g, 16));
    }
    return out;
  };

  const left = parsePart(halves[0]);
  if (left === null) return null;

  if (halves.length === 1) {
    return left.length === 8 ? left : null;
  }

  const right = parsePart(halves[1]);
  if (right === null) return null;

  const missing = 8 - (left.length + right.length);
  if (missing < 1) return null;

  return [...left, ...new Array(missing).fill(0), ...right];
};

// RFC 5952 canonical compression for 8 hextets.
const formatIpv6Hextets = (hextets) => {
  let bestStart = -1;
  let bestLen = 0;
  let runStart = -1;
  let runLen = 0;

  for (let i = 0; i < 8; i += 1) {
    if (hextets[i] === 0) {
      if (runStart === -1) runStart = i;
      runLen += 1;
      if (runLen > bestLen) {
        bestStart = runStart;
        bestLen = runLen;
      }
    } else {
      runStart = -1;
      runLen = 0;
    }
  }

  if (bestLen < 2) {
    return hextets.map((h) => h.toString(16)).join(':');
  }

  const before = hextets
    .slice(0, bestStart)
    .map((h) => h.toString(16))
    .join(':');
  const after = hextets
    .slice(bestStart + bestLen)
    .map((h) => h.toString(16))
    .join(':');
  return `${before}::${after}`;
};

// Normalize client IP for rate-limit bucketing:
// - Strips IPv6 zone IDs and optional port numbers
// - Unwraps IPv4-mapped IPv6 addresses (::ffff:a.b.c.d -> a.b.c.d)
// - Buckets all IPv6 addresses to their canonical /64 prefix so attackers
//   cannot bypass rate limits by rotating 64-bit interface identifiers
const normalizeRateLimitIp = (rawIp) => {
  if (typeof rawIp !== 'string') return 'unknown';
  let ip = rawIp.trim();
  if (!ip) return 'unknown';

  // Strip bracketed IPv6 host:port (e.g. [2001:db8::1]:443)
  if (ip.startsWith('[')) {
    const end = ip.indexOf(']');
    if (end > 1) {
      ip = ip.slice(1, end);
    }
  }

  // Strip IPv6 zone index (e.g. fe80::1%eth0)
  const zoneIdx = ip.indexOf('%');
  if (zoneIdx !== -1) {
    ip = ip.slice(0, zoneIdx);
  }

  // Strip IPv4 :port (single colon only)
  if (ip.includes('.') && ip.indexOf(':') === ip.lastIndexOf(':') && ip.includes(':')) {
    ip = ip.slice(0, ip.indexOf(':'));
  }

  // Allow idempotent re-normalization of already-bucketed IPv6 /64 prefixes.
  if (ip.endsWith('/64') && net.isIP(ip.slice(0, -3)) === 6) {
    ip = ip.slice(0, -3);
  }

  const family = net.isIP(ip);
  if (family === 4) {
    return ip;
  }

  if (family === 6) {
    const hextets = parseIpv6Hextets(ip);
    if (!hextets) return 'unknown';

    // IPv4-mapped IPv6 (::ffff:0:0/96) -> canonical IPv4
    if (
      hextets[0] === 0 &&
      hextets[1] === 0 &&
      hextets[2] === 0 &&
      hextets[3] === 0 &&
      hextets[4] === 0 &&
      hextets[5] === 0xffff
    ) {
      const a = (hextets[6] >> 8) & 0xff;
      const b = hextets[6] & 0xff;
      const c = (hextets[7] >> 8) & 0xff;
      const d = hextets[7] & 0xff;
      return `${a}.${b}.${c}.${d}`;
    }

    // Bucket IPv6 to its /64 network prefix (zero out lower 64 bits).
    const prefixHextets = [
      hextets[0],
      hextets[1],
      hextets[2],
      hextets[3],
      0,
      0,
      0,
      0,
    ];
    return `${formatIpv6Hextets(prefixHextets)}/64`;
  }

  return 'unknown';
};

// Express computes req.ip strictly according to `app.get('trust proxy')`
// (configured from TRUST_PROXY). When TRUST_PROXY is off/0/false, X-Forwarded-For
// is ignored and the direct socket peer address is used.
const extractClientIp = (req) => {
  if (req && typeof req.ip === 'string' && req.ip) {
    return normalizeRateLimitIp(req.ip);
  }
  const peer = req && req.socket && req.socket.remoteAddress;
  return normalizeRateLimitIp(peer || '');
};

const makeBucketKey = (ip, scope = 'login') => {
  const normalized = normalizeRateLimitIp(ip);
  return scope === 'login' ? normalized : `${scope}:${normalized}`;
};

const pruneMemoryBucket = (key, cutoff) => {
  const list = memoryBuckets.get(key);
  if (!list) return [];
  const fresh = list.filter((ts) => ts > cutoff);
  if (fresh.length === 0) {
    memoryBuckets.delete(key);
    return [];
  }
  memoryBuckets.set(key, fresh);
  return fresh;
};

const enforceMemoryBound = (now, windowMs) => {
  if (memoryBuckets.size < MAX_MEMORY_BUCKETS) return;
  const cutoff = now - windowMs;
  for (const [k, list] of memoryBuckets.entries()) {
    const fresh = list.filter((ts) => ts > cutoff);
    if (fresh.length === 0) memoryBuckets.delete(k);
    else memoryBuckets.set(k, fresh);
  }
  while (memoryBuckets.size >= MAX_MEMORY_BUCKETS) {
    const oldestKey = memoryBuckets.keys().next().value;
    if (oldestKey === undefined) break;
    memoryBuckets.delete(oldestKey);
  }
};

const initRateLimitStore = async (sequelize) => {
  dbSequelize = sequelize || null;
  lastGlobalPruneMs = 0;
  if (!dbSequelize) return;

  try {
    const cutoff = Date.now() - Math.max(LOGIN_WINDOW_MS, VALIDATE_WINDOW_MS);
    await dbSequelize.query('DELETE FROM auth_rate_limits WHERE ts <= ?', {
      replacements: [cutoff],
    });
    lastGlobalPruneMs = Date.now();
  } catch (err) {
    logger.log(
      `Failed to prune auth_rate_limits on startup: ${err.message}`,
      'WARN'
    );
  }
};

const detachRateLimitStore = () => {
  dbSequelize = null;
  lastGlobalPruneMs = 0;
};

const maybeGlobalPruneDb = async (now) => {
  if (!dbSequelize) return;
  if (now - lastGlobalPruneMs < GLOBAL_PRUNE_INTERVAL_MS) return;
  lastGlobalPruneMs = now;
  const cutoff = now - Math.max(LOGIN_WINDOW_MS, VALIDATE_WINDOW_MS);
  await dbSequelize.query('DELETE FROM auth_rate_limits WHERE ts <= ?', {
    replacements: [cutoff],
  });
};

const checkRateLimit = async (
  bucketKey,
  {
    windowMs = LOGIN_WINDOW_MS,
    maxAttempts = LOGIN_MAX_FAILED_ATTEMPTS,
    now = Date.now(),
  } = {}
) => {
  const cutoff = now - windowMs;

  if (dbSequelize) {
    const [rows] = await dbSequelize.query(
      'SELECT COUNT(*) AS cnt, MIN(ts) AS oldestTs FROM auth_rate_limits WHERE ip = ? AND ts > ?',
      { replacements: [bucketKey, cutoff] }
    );
    const row = rows && rows[0] ? rows[0] : { cnt: 0, oldestTs: null };
    const count = Number(row.cnt) || 0;
    const oldestTs = row.oldestTs !== null ? Number(row.oldestTs) : now;

    if (count >= maxAttempts) {
      const retryAfterSec = Math.max(
        1,
        Math.ceil((oldestTs + windowMs - now) / 1000)
      );
      return {
        limited: true,
        count,
        remaining: 0,
        retryAfterSec,
      };
    }

    return {
      limited: false,
      count,
      remaining: Math.max(0, maxAttempts - count),
      retryAfterSec: 0,
    };
  }

  const fresh = pruneMemoryBucket(bucketKey, cutoff);
  if (fresh.length >= maxAttempts) {
    const oldestTs = fresh[0];
    const retryAfterSec = Math.max(
      1,
      Math.ceil((oldestTs + windowMs - now) / 1000)
    );
    return {
      limited: true,
      count: fresh.length,
      remaining: 0,
      retryAfterSec,
    };
  }

  return {
    limited: false,
    count: fresh.length,
    remaining: Math.max(0, maxAttempts - fresh.length),
    retryAfterSec: 0,
  };
};

const recordFailedAttempt = async (
  bucketKey,
  { windowMs = LOGIN_WINDOW_MS, now = Date.now() } = {}
) => {
  const cutoff = now - windowMs;

  if (dbSequelize) {
    await dbSequelize.query(
      'DELETE FROM auth_rate_limits WHERE ip = ? AND ts <= ?',
      { replacements: [bucketKey, cutoff] }
    );
    await dbSequelize.query(
      'INSERT INTO auth_rate_limits (ip, ts) VALUES (?, ?)',
      { replacements: [bucketKey, now] }
    );
    await maybeGlobalPruneDb(now);
    return;
  }

  enforceMemoryBound(now, windowMs);
  const fresh = pruneMemoryBucket(bucketKey, cutoff);
  fresh.push(now);
  memoryBuckets.set(bucketKey, fresh);
};

const clearRateLimits = () => {
  memoryBuckets.clear();
  inFlightBuckets.clear();
};

const clearRateLimitsAsync = async () => {
  memoryBuckets.clear();
  inFlightBuckets.clear();
  if (dbSequelize) {
    await dbSequelize.query('DELETE FROM auth_rate_limits');
  }
};

const createRateLimitMiddleware = ({
  scope = 'login',
  windowMs = LOGIN_WINDOW_MS,
  maxAttempts = LOGIN_MAX_FAILED_ATTEMPTS,
  message = 'Too many failed login attempts. Please try again later.',
} = {}) => {
  return async (req, res, next) => {
    const clientIp = extractClientIp(req);
    const bucketKey = scope === 'login' ? clientIp : `${scope}:${clientIp}`;

    // Reserve an in-flight slot synchronously BEFORE awaiting DB/Argon2id so
    // parallel requests cannot all slip under maxAttempts before the first
    // failed attempt is persisted.
    const priorInFlight = inFlightBuckets.get(bucketKey) || 0;
    if (priorInFlight >= maxAttempts) {
      const retryAfterSec = Math.max(1, Math.ceil(windowMs / 1000));
      res.setHeader('Retry-After', String(retryAfterSec));
      res.setHeader('Cache-Control', 'no-store');
      return res.status(429).json({
        success: false,
        error: message,
        retryAfter: retryAfterSec,
      });
    }

    inFlightBuckets.set(bucketKey, priorInFlight + 1);
    let slotReleased = false;
    const releaseSlot = () => {
      if (slotReleased) return;
      slotReleased = true;
      decrementInFlight(bucketKey);
    };

    try {
      const result = await checkRateLimit(bucketKey, { windowMs, maxAttempts });

      if (result.limited || result.count + priorInFlight >= maxAttempts) {
        releaseSlot();
        const retryAfterSec =
          result.retryAfterSec > 0
            ? result.retryAfterSec
            : Math.max(1, Math.ceil(windowMs / 1000));
        res.setHeader('Retry-After', String(retryAfterSec));
        res.setHeader('Cache-Control', 'no-store');
        return res.status(429).json({
          success: false,
          error: message,
          retryAfter: retryAfterSec,
        });
      }

      if (res && typeof res.once === 'function') {
        res.once('finish', releaseSlot);
        res.once('close', releaseSlot);
      }

      req.rateLimitBucket = bucketKey;
      req.recordAuthFailure = async () => {
        try {
          await recordFailedAttempt(bucketKey, { windowMs });
        } finally {
          releaseSlot();
        }
      };

      return next();
    } catch (err) {
      releaseSlot();
      return next(err);
    }
  };
};

module.exports = {
  LOGIN_WINDOW_MS,
  LOGIN_MAX_FAILED_ATTEMPTS,
  VALIDATE_WINDOW_MS,
  VALIDATE_MAX_FAILED_ATTEMPTS,
  normalizeRateLimitIp,
  extractClientIp,
  makeBucketKey,
  initRateLimitStore,
  detachRateLimitStore,
  checkRateLimit,
  recordFailedAttempt,
  clearRateLimits,
  clearRateLimitsAsync,
  createRateLimitMiddleware,
};
