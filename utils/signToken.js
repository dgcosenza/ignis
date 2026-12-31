const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const fingerprint = require('./passwordFingerprint');
const { getSigningSecret } = require('./secret');

// Cap token lifetime to the values the UI offers, so a client can't request an
// arbitrarily long-lived (or never-expiring) token by posting a custom duration.
const DURATION_SECONDS = {
  '1h': 60 * 60,
  '1d': 24 * 60 * 60,
  '7d': 7 * 24 * 60 * 60,
  '14d': 14 * 24 * 60 * 60,
  '30d': 30 * 24 * 60 * 60,
  '1y': 365 * 24 * 60 * 60,
};
const ALLOWED_DURATIONS = Object.keys(DURATION_SECONDS);
const UI_SESSION_DURATIONS = ['1d', '7d', '14d', '30d'];
const DEFAULT_DURATION = '14d';
const DEFAULT_LOGIN_DURATION = '7d';
const MFA_PENDING_MAX_AGE_SEC = 10 * 60;

const resolveDuration = (expiresIn, fallback = DEFAULT_DURATION) =>
  ALLOWED_DURATIONS.includes(expiresIn) ? expiresIn : fallback;

const signTokenWithMeta = (expiresIn, fallback = DEFAULT_DURATION) => {
  const ttl = resolveDuration(expiresIn, fallback);
  const maxAgeSec = DURATION_SECONDS[ttl];
  const jti = crypto.randomUUID();
  const token = jwt.sign(
    { app: 'flame', pwf: fingerprint() },
    getSigningSecret(),
    {
      expiresIn: ttl,
      algorithm: 'HS256',
      jwtid: jti,
    }
  );
  const decoded = jwt.decode(token);
  const expiresAt =
    decoded && typeof decoded.exp === 'number'
      ? decoded.exp
      : Math.floor(Date.now() / 1000) + maxAgeSec;

  return { token, jti, ttl, maxAgeSec, expiresAt };
};

// Short-lived (10 minute) MFA challenge token issued only after password
// verification succeeds on accounts with optional 2FA enabled. Rejected by
// verifyToken() on every protected API, upload, security, and WebSocket route.
const signMfaPending = (preferredDuration) => {
  const duration = resolveDuration(preferredDuration, DEFAULT_LOGIN_DURATION);
  const jti = crypto.randomUUID();
  const token = jwt.sign(
    { app: 'flame', pwf: fingerprint(), mfaPending: true, dur: duration },
    getSigningSecret(),
    {
      expiresIn: MFA_PENDING_MAX_AGE_SEC,
      algorithm: 'HS256',
      jwtid: jti,
    }
  );
  const decoded = jwt.decode(token);
  const expiresAt =
    decoded && typeof decoded.exp === 'number'
      ? decoded.exp
      : Math.floor(Date.now() / 1000) + MFA_PENDING_MAX_AGE_SEC;

  return {
    token,
    jti,
    duration,
    maxAgeSec: MFA_PENDING_MAX_AGE_SEC,
    expiresAt,
  };
};

const signToken = (expiresIn) => signTokenWithMeta(expiresIn).token;

signToken.withMeta = signTokenWithMeta;
signToken.signMfaPending = signMfaPending;
signToken.resolveDuration = resolveDuration;
signToken.ALLOWED_DURATIONS = ALLOWED_DURATIONS;
signToken.UI_SESSION_DURATIONS = UI_SESSION_DURATIONS;
signToken.DURATION_SECONDS = DURATION_SECONDS;
signToken.DEFAULT_DURATION = DEFAULT_DURATION;
signToken.DEFAULT_LOGIN_DURATION = DEFAULT_LOGIN_DURATION;
signToken.MFA_PENDING_MAX_AGE_SEC = MFA_PENDING_MAX_AGE_SEC;

module.exports = signToken;
