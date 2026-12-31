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
const {
  ensureProfileRow,
  getEffectiveEmail,
  createMfaPending,
  listPasskeys,
} = require('../../utils/authSecurityStore');

// Constant-time comparison via fixed-length SHA-256 digests so username and
// email checks do not leak prefix matches or length.
const sha256 = (value) =>
  crypto.createHash('sha256').update(String(value)).digest();
const safeEqual = (a, b) => crypto.timingSafeEqual(sha256(a), sha256(b));

// @desc      Login user using native OpenSSL RFC 9106 Argon2id (username or email)
// @route     POST /api/auth/login (and POST /api/auth for compatibility)
// @access    Public
const login = asyncWrapper(async (req, res, next) => {
  const { identifier, username, password, duration } = req.body;

  const configuredUsername = getConfiguredUsername();
  const configuredEmail = await getEffectiveEmail();
  const rawIdentifier =
    typeof identifier === 'string'
      ? identifier
      : typeof username === 'string'
        ? username
        : '';
  const identifierProvided = rawIdentifier.trim();

  // Always execute both constant-time SHA-256 comparisons even when USERNAME
  // or email is unset or omitted so branch timing stays uniform.
  const usernameDigestMatches = safeEqual(
    identifierProvided,
    configuredUsername || 'ignis-no-username-configured'
  );
  const emailDigestMatches = safeEqual(
    identifierProvided.toLowerCase(),
    configuredEmail || 'ignis-no-email-configured'
  );

  const hasConfiguredIdentifier =
    configuredUsername.length > 0 || configuredEmail.length > 0;
  const identifierValid =
    !hasConfiguredIdentifier ||
    (identifierProvided.length > 0 &&
      ((configuredUsername.length > 0 && usernameDigestMatches) ||
        (configuredEmail.length > 0 && emailDigestMatches)));

  const activeHash = await resolveActivePasswordHash();

  let passwordValid = false;
  try {
    // Always execute async Argon2id inside the OOM-safe concurrency semaphore
    // (running DUMMY_ARGON2ID_HASH when identifier fails or password is empty /
    // >256 bytes) to eliminate identifier-enumeration timing oracles.
    passwordValid = await verifyPasswordConstantTime(password, activeHash, {
      runDummy: !identifierValid || !activeHash,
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

  if (!identifierValid || !passwordValid) {
    if (typeof req.recordAuthFailure === 'function') {
      await req.recordAuthFailure();
    }
    res.setHeader('Cache-Control', 'no-store');
    return next(new ErrorResponse('Invalid credentials', 401));
  }

  const resolvedDuration = signToken.resolveDuration(
    duration,
    signToken.DEFAULT_LOGIN_DURATION
  );

  // Optional 2FA: if TOTP is disabled (default), immediately mint a full
  // session with zero extra friction. If enabled, issue a short-lived pending
  // MFA cookie (10 min) that is rejected by all protected routes until verified.
  const profile = await ensureProfileRow();
  if (profile.totpEnabled) {
    const pending = signToken.signMfaPending(resolvedDuration);
    await createMfaPending({
      jti: pending.jti,
      duration: pending.duration,
      expiresAt: pending.expiresAt,
    });
    setSessionCookie(res, req, pending.token, pending.maxAgeSec);
    const passkeys = await listPasskeys();

    res.setHeader('Cache-Control', 'no-store');
    return res.status(200).json({
      success: true,
      data: {
        authenticated: false,
        mfaRequired: true,
        totpEnabled: true,
        passkeyCount: passkeys.length,
        expiresAt: pending.expiresAt,
      },
    });
  }

  const { token, maxAgeSec, expiresAt } = signToken.withMeta(
    resolvedDuration,
    signToken.DEFAULT_LOGIN_DURATION
  );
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
