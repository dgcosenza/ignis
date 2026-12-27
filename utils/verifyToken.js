const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const fingerprint = require('./passwordFingerprint');
const { getSigningSecret } = require('./secret');
const { isTokenRevoked } = require('./tokenRevocation');

// Verifies signature (HS256 only), expiry, current credentials fingerprint,
// and server-side revocation state. Returns the decoded payload or throws.
const verifyToken = (token) => {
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

  if (isTokenRevoked(token, decoded)) {
    throw new Error('Token has been revoked');
  }

  return decoded;
};

module.exports = verifyToken;
