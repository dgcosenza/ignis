const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const fingerprint = require('./passwordFingerprint');
const { getSigningSecret } = require('./secret');
const { isTokenRevoked } = require('./tokenRevocation');

// Verifies signature (HS256 only), expiry, current credentials fingerprint,
// MFA completion state, and server-side revocation state. Returns the decoded
// payload or throws. Pending MFA tokens are rejected unless allowMfaPending is
// explicitly set to true.
const verifyToken = (token, { allowMfaPending = false } = {}) => {
  const decoded = jwt.verify(token, getSigningSecret(), {
    algorithms: ['HS256'],
  });

  if (!decoded || typeof decoded.pwf !== 'string') {
    throw new Error('Token has no password fingerprint');
  }

  const given = Buffer.from(decoded.pwf);
  const expected = Buffer.from(fingerprint());

  if (
    given.length !== expected.length ||
    !crypto.timingSafeEqual(given, expected)
  ) {
    throw new Error('Token does not match current password');
  }

  if (decoded.mfaPending === true && !allowMfaPending) {
    throw new Error('Two-factor verification required');
  }

  if (isTokenRevoked(token, decoded)) {
    throw new Error('Token has been revoked');
  }

  return decoded;
};

module.exports = verifyToken;
