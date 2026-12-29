'use strict';

const { rateLimit } = require('express-rate-limit');
const { extractClientIp } = require('../utils/authRateLimit');

const RATE_LIMIT_MESSAGE = {
  success: false,
  error: 'Too many requests. Please try again later.',
};

const rateLimitHandler = (_req, res, _next, options) => {
  res.setHeader('Cache-Control', 'no-store');
  res.status(options.statusCode).json(RATE_LIMIT_MESSAGE);
};

// General API limiter: generous enough for SPA initial loads, polling, and
// multi-tab usage (300 req/min per IP or IPv6 /64), while bounding abuse.
const apiLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: 300,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  keyGenerator: (req) => extractClientIp(req),
  validate: {
    xForwardedForHeader: false,
    keyGeneratorIpFallback: false,
  },
  handler: rateLimitHandler,
});

// Tighter cap for state-changing API requests (POST/PUT/PATCH/DELETE).
// Auth endpoints keep their stricter SQLite-persisted failed-attempt limiters.
const apiWriteLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: 120,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  skip: (req) =>
    req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS',
  keyGenerator: (req) => `write:${extractClientIp(req)}`,
  validate: {
    xForwardedForHeader: false,
    keyGeneratorIpFallback: false,
  },
  handler: rateLimitHandler,
});

// Uploaded icon assets limiter: dashboards with many custom icons fetch many
// images per page load (600 req/min per IP or IPv6 /64).
const uploadsLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: 600,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  keyGenerator: (req) => `uploads:${extractClientIp(req)}`,
  validate: {
    xForwardedForHeader: false,
    keyGeneratorIpFallback: false,
  },
  handler: rateLimitHandler,
});

// Legacy /app/changelog alias limiter (dedicated instance mounted before auth).
const changelogLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: 300,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  keyGenerator: (req) => `changelog:${extractClientIp(req)}`,
  validate: {
    xForwardedForHeader: false,
    keyGeneratorIpFallback: false,
  },
  handler: rateLimitHandler,
});

module.exports = {
  apiLimiter,
  apiWriteLimiter,
  uploadsLimiter,
  changelogLimiter,
};
