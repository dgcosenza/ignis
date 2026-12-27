const asyncWrapper = require('../../middleware/asyncWrapper');
const ErrorResponse = require('../../utils/ErrorResponse');
const verifyToken = require('../../utils/verifyToken');
const { getSessionCookieToken } = require('../../utils/sessionCookie');

// @desc      Verify token (from request body or session cookie)
// @route     POST /api/auth/validate
// @access    Public
const validate = asyncWrapper(async (req, res, next) => {
  res.setHeader('Cache-Control', 'no-store');
  const bodyToken =
    req.body && typeof req.body.token === 'string' ? req.body.token.trim() : '';
  const token = bodyToken || getSessionCookieToken(req) || '';

  if (!token) {
    if (typeof req.recordAuthFailure === 'function') {
      await req.recordAuthFailure();
    }
    return next(new ErrorResponse('Invalid or expired token', 401));
  }

  try {
    const decoded = verifyToken(token);

    res.status(200).json({
      success: true,
      data: {
        token: {
          isValid: true,
          expiresAt: typeof decoded.exp === 'number' ? decoded.exp : null,
        },
      },
    });
  } catch {
    if (typeof req.recordAuthFailure === 'function') {
      await req.recordAuthFailure();
    }
    return next(new ErrorResponse('Invalid or expired token', 401));
  }
});

module.exports = validate;
