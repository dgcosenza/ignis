'use strict';

const asyncWrapper = require('../../middleware/asyncWrapper');
const { clearSessionCookie } = require('../../utils/sessionCookie');
const { revokeTokenAsync } = require('../../utils/tokenRevocation');
const { deleteMfaPending } = require('../../utils/authSecurityStore');
const Sockets = require('../../Sockets');

// @desc      Logout user, clear session cookie, and persist revocation to SQLite
// @route     POST /api/auth/logout
// @access    Public (CSRF-protected when cookie is present)
const logout = asyncWrapper(async (req, res) => {
  if (req.authToken) {
    await revokeTokenAsync(req.authToken, req.authPayload);
  }
  if (req.isMfaPending && req.mfaAuthToken) {
    await revokeTokenAsync(req.mfaAuthToken, req.mfaAuthPayload);
    if (req.mfaAuthPayload && req.mfaAuthPayload.jti) {
      await deleteMfaPending(req.mfaAuthPayload.jti);
    }
  }

  const weatherSocket = Sockets.getSocket('weather');
  if (weatherSocket && typeof weatherSocket.disconnectRevoked === 'function') {
    weatherSocket.disconnectRevoked();
  }

  clearSessionCookie(res, req);
  res.setHeader('Cache-Control', 'no-store');
  res.status(200).json({
    success: true,
    data: { authenticated: false },
  });
});

module.exports = logout;
