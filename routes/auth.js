const express = require('express');
const { rateLimit, MemoryStore } = require('express-rate-limit');
const router = express.Router();

const { login, logout, session, validate } = require('../controllers/auth');
const auth = require('../middleware/auth');
const csrfProtection = require('../middleware/csrfProtection');
const requireBody = require('../middleware/requireBody');

const LOGIN_WINDOW_MS = 15 * 60 * 1000; // 15 minutes
const LOGIN_MAX_FAILED_ATTEMPTS = 5;

const loginStore = new MemoryStore();
const validateStore = new MemoryStore();

const rateLimitHandler = (message) => (req, res, _next, options) => {
  const resetTime = req.rateLimit && req.rateLimit.resetTime;
  const retryAfterSec =
    resetTime instanceof Date
      ? Math.max(1, Math.ceil((resetTime.getTime() - Date.now()) / 1000))
      : Math.ceil(options.windowMs / 1000);

  res.setHeader('Retry-After', String(retryAfterSec));
  res.setHeader('Cache-Control', 'no-store');
  return res.status(options.statusCode || 429).json({
    success: false,
    error: message,
    retryAfter: retryAfterSec,
  });
};

// Throttle failed login attempts (max 5 failed attempts per IP per 15 minutes).
// Only failed attempts count toward the limit so valid logins are never blocked.
const loginLimiter = rateLimit({
  windowMs: LOGIN_WINDOW_MS,
  limit: LOGIN_MAX_FAILED_ATTEMPTS,
  skipSuccessfulRequests: true,
  standardHeaders: true,
  legacyHeaders: false,
  store: loginStore,
  handler: rateLimitHandler(
    'Too many failed login attempts. Please try again later.'
  ),
});

// Throttle failed token validation attempts to limit unauthenticated abuse
// while never throttling valid sessions checking token freshness.
const validateLimiter = rateLimit({
  windowMs: LOGIN_WINDOW_MS,
  limit: 60,
  skipSuccessfulRequests: true,
  standardHeaders: true,
  legacyHeaders: false,
  store: validateStore,
  handler: rateLimitHandler(
    'Too many token validation attempts. Please try again later.'
  ),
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
  if (typeof loginStore.resetAll === 'function') loginStore.resetAll();
  if (typeof validateStore.resetAll === 'function') validateStore.resetAll();
};

module.exports = router;
