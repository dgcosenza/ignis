'use strict';

const express = require('express');
const router = express.Router();

const { login, logout, session, validate } = require('../controllers/auth');
const auth = require('../middleware/auth');
const csrfProtection = require('../middleware/csrfProtection');
const requireBody = require('../middleware/requireBody');
const {
  LOGIN_WINDOW_MS,
  LOGIN_MAX_FAILED_ATTEMPTS,
  VALIDATE_WINDOW_MS,
  VALIDATE_MAX_FAILED_ATTEMPTS,
  createRateLimitMiddleware,
  clearRateLimits,
  clearRateLimitsAsync,
} = require('../utils/authRateLimit');

// Throttle failed login attempts (max 5 failed attempts per IP / IPv6 /64 per
// 15 minutes), persisted in SQLite WAL when database is attached.
const loginLimiter = createRateLimitMiddleware({
  scope: 'login',
  windowMs: LOGIN_WINDOW_MS,
  maxAttempts: LOGIN_MAX_FAILED_ATTEMPTS,
  message: 'Too many failed login attempts. Please try again later.',
});

// Throttle failed token validation attempts to limit unauthenticated abuse
// while never throttling valid sessions checking token freshness.
const validateLimiter = createRateLimitMiddleware({
  scope: 'validate',
  windowMs: VALIDATE_WINDOW_MS,
  maxAttempts: VALIDATE_MAX_FAILED_ATTEMPTS,
  message: 'Too many token validation attempts. Please try again later.',
});

router.route('/session').get(auth, session);

router
  .route('/login')
  .post(loginLimiter, requireBody(['password']), login);

router
  .route('/')
  .post(loginLimiter, requireBody(['password']), login);

router
  .route('/logout')
  .post(auth, csrfProtection, logout);

router
  .route('/validate')
  .post(validateLimiter, requireBody(['token']), validate);

router.resetRateLimiters = () => {
  clearRateLimits();
};

router.resetRateLimitersAsync = async () => {
  await clearRateLimitsAsync();
};

module.exports = router;
