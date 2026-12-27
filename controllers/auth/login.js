'use strict';

const crypto = require('crypto');
const asyncWrapper = require('../../middleware/asyncWrapper');
const ErrorResponse = require('../../utils/ErrorResponse');
const signToken = require('../../utils/signToken');
const { getConfiguredUsername } = require('../../utils/authConfig');
const { setSessionCookie } = require('../../utils/sessionCookie');
const { resolveActivePasswordHash } = require('../../utils/passwordAuth');
const {
  Argon2BusyError,
  verifyPasswordConstantTime,
} = require('../../utils/argon2id');

// Constant-time comparison via fixed-length SHA-256 digests so username checks
// do not leak prefix matches or length.
const sha256 = (value) =>
  crypto.createHash('sha256').update(String(value)).digest();
const safeEqual = (a, b) => crypto.timingSafeEqual(sha256(a), sha256(b));

// @desc      Login user using native OpenSSL RFC 9106 Argon2id
// @route     POST /api/auth/login (and POST /api/auth for compatibility)
// @access    Public
const login = asyncWrapper(async (req, res, next) => {
  const { username, password, duration } = req.body;

  const configuredUsername = getConfiguredUsername();
  const usernameProvided =
    typeof username === 'string' ? username.trim() : '';

  // Always execute constant-time username SHA-256 comparison even when
  // USERNAME is unset or omitted so branch timing stays uniform.
  const usernameDigestMatches = safeEqual(
    usernameProvided,
    configuredUsername || 'ignis-no-username-configured'
  );
  const usernameValid =
    configuredUsername.length === 0 ||
    (usernameProvided.length > 0 && usernameDigestMatches);

  const activeHash = await resolveActivePasswordHash();

  let passwordValid = false;
  try {
    // Always execute async Argon2id inside the OOM-safe concurrency semaphore
    // (running DUMMY_ARGON2ID_HASH when username fails or password is empty /
    // >256 bytes) to eliminate username-enumeration timing oracles.
    passwordValid = await verifyPasswordConstantTime(password, activeHash, {
      runDummy: !usernameValid || !activeHash,
    });
  } catch (err) {
    if (err instanceof Argon2BusyError) {
      res.setHeader('Retry-After', String(err.retryAfter || 2));
      res.setHeader('Cache-Control', 'no-store');
      return res.status(503).json({
        success: false,
        error: err.message,
        retryAfter: err.retryAfter || 2,
      });
    }
    throw err;
  }

  if (!usernameValid || !passwordValid) {
    if (typeof req.recordAuthFailure === 'function') {
      await req.recordAuthFailure();
    }
    res.setHeader('Cache-Control', 'no-store');
    return next(new ErrorResponse('Invalid credentials', 401));
  }

  const { token, maxAgeSec, expiresAt } = signToken.withMeta(duration);
  setSessionCookie(res, req, token, maxAgeSec);

  res.setHeader('Cache-Control', 'no-store');
  res.status(200).json({
    success: true,
    data: {
      token,
      authenticated: true,
      expiresAt,
    },
  });
});

login.safeEqual = safeEqual;

module.exports = login;
