const verifyToken = require('../utils/verifyToken');
const { getSessionCookieToken } = require('../utils/sessionCookie');

const extractBearerToken = (headerValue) => {
  if (typeof headerValue !== 'string') return '';
  if (!headerValue.startsWith('Bearer ')) return '';
  return headerValue.slice(7).trim();
};

const readHeader = (req, name) => {
  if (typeof req.header === 'function') {
    const val = req.header(name);
    if (val !== undefined) return val;
  }
  if (req.headers) {
    return req.headers[name.toLowerCase()];
  }
  return undefined;
};

const auth = (req, res, next) => {
  const flameToken = extractBearerToken(readHeader(req, 'Authorization-Flame'));
  const standardToken = extractBearerToken(readHeader(req, 'Authorization'));
  const headerToken = flameToken || standardToken;

  let token = '';
  let source = null;

  if (headerToken) {
    token = headerToken;
    source = 'header';
  } else {
    const cookieToken = getSessionCookieToken(req);
    if (cookieToken) {
      token = cookieToken;
      source = 'cookie';
    }
  }

  let tokenIsValid = false;
  let payload = null;
  let mfaPending = false;
  let mfaPayload = null;

  if (token) {
    try {
      payload = verifyToken(token);
      tokenIsValid = true;
    } catch {
      tokenIsValid = false;
      payload = null;
      try {
        const pending = verifyToken(token, { allowMfaPending: true });
        if (pending && pending.mfaPending === true) {
          mfaPending = true;
          mfaPayload = pending;
        }
      } catch {
        mfaPending = false;
        mfaPayload = null;
      }
    }
  }

  req.isAuthenticated = tokenIsValid;
  req.authSource = tokenIsValid ? source : null;
  req.authToken = tokenIsValid ? token : null;
  req.authPayload = tokenIsValid ? payload : null;
  req.isMfaPending = mfaPending;
  req.mfaAuthSource = mfaPending ? source : null;
  req.mfaAuthToken = mfaPending ? token : null;
  req.mfaAuthPayload = mfaPending ? mfaPayload : null;

  next();
};

auth.extractBearerToken = extractBearerToken;

module.exports = auth;
