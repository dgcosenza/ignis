'use strict';

const ErrorResponse = require('../utils/ErrorResponse');
const { getSessionCookieToken } = require('../utils/sessionCookie');

const MUTATING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);
const ALLOWED_FETCH_SITES = new Set(['same-origin', 'none']);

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

const isTrustedSecFetchSite = (rawHeader) => {
  if (rawHeader === undefined || rawHeader === null) return true;
  if (typeof rawHeader !== 'string') return false;
  const value = rawHeader.split(',')[0].trim().toLowerCase();
  return ALLOWED_FETCH_SITES.has(value);
};

// Protects /api/auth/login, /api/auth/logout, and all cookie-authenticated
// state-changing requests (POST, PUT, PATCH, DELETE) using Fetch Metadata
// (Sec-Fetch-Site) plus Origin/Referer verification, while keeping explicit
// Authorization: Bearer API/CLI clients working cleanly.
const csrfProtection = (req, res, next) => {
  const method = String(req.method || 'GET').toUpperCase();
  if (!MUTATING_METHODS.has(method)) {
    return next();
  }

  const headers = (req && req.headers) || {};
  const secFetchSite = headers['sec-fetch-site'];
  const origin = headers.origin;
  const referer = headers.referer;
  const allowedHosts = getAllowedHosts(req);

  // 1. Strict Fetch Metadata check: reject cross-site and sibling-subdomain
  // same-site mutations even before a session cookie exists (e.g. login CSRF).
  if (secFetchSite !== undefined && !isTrustedSecFetchSite(secFetchSite)) {
    return next(new ErrorResponse('Cross-site request rejected', 403));
  }

  // 2. Reject untrusted Origin header whenever present (including login/logout).
  if (origin !== undefined && !isSameOriginHeader(origin, allowedHosts)) {
    return next(new ErrorResponse('Cross-origin request rejected', 403));
  }

  // 3. Reject untrusted Referer header whenever present (including login/logout).
  if (referer !== undefined && !isSameOriginHeader(referer, allowedHosts)) {
    return next(new ErrorResponse('Cross-origin request rejected', 403));
  }

  // 4. API/CLI clients authenticating via explicit Authorization Bearer headers
  // are exempt from cookie CSRF header requirements.
  if (req.authSource === 'header') {
    return next();
  }

  const usesCookie =
    req.authSource === 'cookie' || Boolean(getSessionCookieToken(req));
  if (!usesCookie) {
    return next();
  }

  // 5. Cookie-authenticated mutation: require at least one positive same-origin
  // proof (validated Origin, validated Referer, or X-Requested-With: ignis).
  if (origin !== undefined || referer !== undefined) {
    return next();
  }

  const requestedWith = String(headers['x-requested-with'] || '')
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
csrfProtection.isTrustedSecFetchSite = isTrustedSecFetchSite;

module.exports = csrfProtection;
