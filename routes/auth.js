'use strict';

const express = require('express');
const router = express.Router();

const {
  login,
  logout,
  session,
  validate,
  verifyMfa,
  mfaPasskeyOptions,
  mfaPasskeyVerify,
  passkeyLoginOptions,
  passkeyLoginVerify,
  getSecurityState,
  updateEmail,
  totpStart,
  totpConfirm,
  totpDisable,
  passkeyRegisterOptions,
  passkeyRegisterVerify,
  passkeyRename,
  passkeyDelete,
} = require('../controllers/auth');
const auth = require('../middleware/auth');
const requireAuth = require('../middleware/requireAuth');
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

// Throttle failed MFA / TOTP disable checks in a separate rate-limit bucket so
// repeated failed 2FA attempts cannot brute-force codes across sessions.
const mfaLimiter = createRateLimitMiddleware({
  scope: 'mfa',
  windowMs: LOGIN_WINDOW_MS,
  maxAttempts: 10,
  message: 'Too many failed verification attempts. Please try again later.',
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

router.route('/login').post(loginLimiter, requireBody(['password']), login);

router.route('/').post(loginLimiter, requireBody(['password']), login);

router.route('/logout').post(auth, csrfProtection, logout);

router.route('/validate').post(validateLimiter, requireBody(['token']), validate);

// Pending MFA verification (2FA TOTP / recovery code / passkey fallback)
router
  .route('/mfa')
  .post(auth, csrfProtection, mfaLimiter, requireBody(['code']), verifyMfa);

router
  .route('/mfa/passkey/options')
  .post(auth, csrfProtection, mfaPasskeyOptions);

router
  .route('/mfa/passkey/verify')
  .post(auth, csrfProtection, mfaLimiter, mfaPasskeyVerify);

// Discoverable WebAuthn passkey sign-in
router.route('/passkey/login/options').post(csrfProtection, passkeyLoginOptions);

router
  .route('/passkey/login/verify')
  .post(csrfProtection, loginLimiter, passkeyLoginVerify);

// Authenticated Account Security management (requires full non-MFA session + CSRF)
router.route('/security').get(auth, requireAuth, getSecurityState);

router
  .route('/security/email')
  .put(auth, requireAuth, csrfProtection, updateEmail);

router
  .route('/security/totp/start')
  .post(auth, requireAuth, csrfProtection, totpStart);

router
  .route('/security/totp/confirm')
  .post(auth, requireAuth, csrfProtection, requireBody(['code']), totpConfirm);

router
  .route('/security/totp/disable')
  .post(
    auth,
    requireAuth,
    csrfProtection,
    mfaLimiter,
    requireBody(['password']),
    totpDisable
  );

router
  .route('/security/passkeys/register/options')
  .post(auth, requireAuth, csrfProtection, passkeyRegisterOptions);

router
  .route('/security/passkeys/register/verify')
  .post(auth, requireAuth, csrfProtection, passkeyRegisterVerify);

router
  .route('/security/passkeys/:id')
  .put(auth, requireAuth, csrfProtection, requireBody(['name']), passkeyRename)
  .delete(auth, requireAuth, csrfProtection, passkeyDelete);

router.resetRateLimiters = () => {
  clearRateLimits();
};

router.resetRateLimitersAsync = async () => {
  await clearRateLimitsAsync();
};

module.exports = router;
