'use strict';

const ErrorResponse = require('../utils/ErrorResponse');
const { getSessionCookieToken } = require('../utils/sessionCookie');

const MUTATING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

const normalizeHost = (raw) => {
  if (typeof raw !== 'string') return '';
  return raw.split(',')[0].trim().toLowerCase();
};

const getAllowedHosts = (req) => {
  const hosts = new Set();
  const host = normalizeHost(req && req.headers && req.headers.host);
  if (host) hosts.add(host);

  const trustProxy =
    req && req.app && typeof req.app.get === 'function'
      ? req.app.get('trust proxy')
      : false;
  if (trustProxy) {
    const fwdHost = normalizeHost(
      req && req.headers && req.headers['x-forwarded-host']
    );
    if (fwdHost) hosts.add(fwdHost);
  }

  return hosts;
};

const parseOriginHost = (rawUrl) => {
  if (typeof rawUrl !== 'string') return null;
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.toLowerCase() === 'null') return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return null;
    }
    return parsed.host.toLowerCase();
  } catch {
    return null;
  }
};

const isSameOriginHeader = (headerValue, allowedHosts) => {
  const headerHost = parseOriginHost(headerValue);
  if (!headerHost) return false;
  return allowedHosts.has(headerHost);
};

// Protects cookie-authenticated mutating requests from CSRF and blocks
// cross-origin forged login requests when an Origin header is present.
const csrfProtection = (req, res, next) => {
  const method = String(req.method || 'GET').toUpperCase();
  if (!MUTATING_METHODS.has(method)) {
    return next();
  }

  const origin = req.headers && req.headers.origin;
  const referer = req.headers && req.headers.referer;
  const allowedHosts = getAllowedHosts(req);

  // Even before a session cookie exists (e.g. login), reject mismatched Origin.
  if (origin !== undefined) {
    if (!isSameOriginHeader(origin, allowedHosts)) {
      return next(new ErrorResponse('Cross-origin request rejected', 403));
    }
  }

  // API/CLI clients using explicit Authorization headers are exempt from cookie CSRF.
  if (req.authSource === 'header') {
    return next();
  }

  const usesCookie =
    req.authSource === 'cookie' || Boolean(getSessionCookieToken(req));
  if (!usesCookie) {
    return next();
  }

  // Cookie-authenticated mutation: require matching Origin, matching Referer,
  // or explicit custom header X-Requested-With: ignis.
  if (origin !== undefined) {
    // Already validated above as matching allowedHosts.
    return next();
  }

  if (referer !== undefined) {
    if (isSameOriginHeader(referer, allowedHosts)) {
      return next();
    }
    return next(new ErrorResponse('Cross-origin request rejected', 403));
  }

  const requestedWith = String(
    (req.headers && req.headers['x-requested-with']) || ''
  )
    .trim()
    .toLowerCase();
  if (requestedWith === 'ignis') {
    return next();
  }

  return next(new ErrorResponse('CSRF validation failed', 403));
};

csrfProtection.getAllowedHosts = getAllowedHosts;
csrfProtection.parseOriginHost = parseOriginHost;
csrfProtection.isSameOriginHeader = isSameOriginHeader;

module.exports = csrfProtection;
