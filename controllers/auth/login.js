const crypto = require('crypto');
const asyncWrapper = require('../../middleware/asyncWrapper');
const ErrorResponse = require('../../utils/ErrorResponse');
const signToken = require('../../utils/signToken');
const { getConfiguredUsername } = require('../../utils/authConfig');
const { setSessionCookie } = require('../../utils/sessionCookie');

// Constant-time comparison via fixed-length SHA-256 digests, so login timing
// doesn't leak how much of the credentials matched (or their length).
const sha256 = (value) =>
  crypto.createHash('sha256').update(String(value)).digest();
const safeEqual = (a, b) => crypto.timingSafeEqual(sha256(a), sha256(b));

// @desc      Login user
// @route     POST /api/auth/login (and POST /api/auth for compatibility)
// @access    Public
const login = asyncWrapper(async (req, res, next) => {
  const { username, password, duration } = req.body;

  const configuredPassword =
    typeof process.env.PASSWORD === 'string' ? process.env.PASSWORD : '';
  const configuredUsername = getConfiguredUsername();

  // Always compute both digests before branching so timing does not leak
  // whether username or password failed first.
  const passwordValid =
    configuredPassword.length > 0 &&
    typeof password === 'string' &&
    safeEqual(password, configuredPassword);

  const usernameProvided =
    typeof username === 'string' ? username.trim() : '';
  const usernameValid =
    configuredUsername.length === 0 ||
    (usernameProvided.length > 0 &&
      safeEqual(usernameProvided, configuredUsername));

  if (!passwordValid || !usernameValid) {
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
