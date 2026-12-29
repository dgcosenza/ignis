const crypto = require('crypto');
const { getSigningSecret } = require('./secret');
const { getCredentialBindingMaterial } = require('./passwordAuth');

// Keyed fingerprint of the admin credential binding material, embedded in every
// token as `pwf`. HMAC (keyed with the active signing secret) over already-KDF-
// derived binding material so the claim, which is readable in the JWT payload,
// can't be used for offline guessing. Changing PASSWORD_HASH, PASSWORD,
// USERNAME, SESSION_SECRET, or SECRET changes the fingerprint and invalidates
// previously issued tokens.
const fingerprint = (
  bindingMaterial = getCredentialBindingMaterial(),
  secret = getSigningSecret(),
  username = process.env.USERNAME || ''
) => {
  const normalizedUser = typeof username === 'string' ? username.trim() : '';
  const material = normalizedUser
    ? `flame-pwd-v2:${normalizedUser}\0${String(bindingMaterial)}`
    : `flame-pwd-v1:${String(bindingMaterial)}`;

  return crypto
    .createHmac('sha256', String(secret))
    .update(material)
    .digest('base64url')
    .slice(0, 22);
};

module.exports = fingerprint;
