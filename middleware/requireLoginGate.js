'use strict';

const ErrorResponse = require('../utils/ErrorResponse');
const loadConfig = require('../utils/loadConfig');
const {
  getRequireLoginEnv,
  resolveRequireLogin,
} = require('../utils/authConfig');

const isAuthRoute = (req) => {
  const baseUrl = String(req.baseUrl || '');
  const path = String(req.path || '');
  const full = `${baseUrl}${path}`;
  return full === '/api/auth' || full.startsWith('/api/auth/');
};

// Fail-closed login gate: when dashboard login is required (via REQUIRE_LOGIN
// env var or config.requireLogin), unauthenticated callers receive 401 on all
// non-auth API endpoints and /uploads.
const requireLoginGate = async (req, res, next) => {
  try {
    if (isAuthRoute(req)) {
      return next();
    }

    const envSetting = getRequireLoginEnv();
    let loginRequired = false;

    if (envSetting !== null) {
      loginRequired = envSetting;
    } else {
      const config = await loadConfig();
      loginRequired = resolveRequireLogin(config);
    }

    req.requireLogin = loginRequired;

    if (loginRequired && !req.isAuthenticated) {
      res.setHeader('Cache-Control', 'no-store');
      return next(new ErrorResponse('Authentication required', 401));
    }

    return next();
  } catch (err) {
    return next(err);
  }
};

module.exports = requireLoginGate;
