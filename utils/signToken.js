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
const DEFAULT_DURATION = '14d';

const resolveDuration = (expiresIn) =>
  ALLOWED_DURATIONS.includes(expiresIn) ? expiresIn : DEFAULT_DURATION;

const signTokenWithMeta = (expiresIn) => {
  const ttl = resolveDuration(expiresIn);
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

const signToken = (expiresIn) => signTokenWithMeta(expiresIn).token;

signToken.withMeta = signTokenWithMeta;
signToken.resolveDuration = resolveDuration;
signToken.ALLOWED_DURATIONS = ALLOWED_DURATIONS;
signToken.DURATION_SECONDS = DURATION_SECONDS;
signToken.DEFAULT_DURATION = DEFAULT_DURATION;

module.exports = signToken;
