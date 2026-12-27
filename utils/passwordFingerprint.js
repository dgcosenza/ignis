const crypto = require('crypto');

// Keyed fingerprint of the admin credentials, embedded in every token as `pwf`.
// HMAC (keyed with SECRET) so the claim, which is readable in the JWT payload,
// can't be used for offline guessing. Changing PASSWORD, USERNAME, or SECRET
// changes the fingerprint and invalidates previously issued tokens.
const fingerprint = (
  password = process.env.PASSWORD,
  secret = process.env.SECRET,
  username = process.env.USERNAME || ''
) => {
  const normalizedUser = typeof username === 'string' ? username.trim() : '';
  const material = normalizedUser
    ? `flame-pwd-v2:${normalizedUser}\0${String(password)}`
    : `flame-pwd-v1:${String(password)}`;

  return crypto
    .createHmac('sha256', String(secret))
    .update(material)
    .digest('base64url')
    .slice(0, 22);
};

module.exports = fingerprint;
