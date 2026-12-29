'use strict';

const SECURE_COOKIE_NAME = '__Host-ignis_session';
const PLAIN_COOKIE_NAME = 'ignis_session';

const getForwardedProto = (req) => {
  const header =
    req && req.headers ? req.headers['x-forwarded-proto'] : undefined;
  if (typeof header !== 'string' || !header) return '';
  return header.split(',')[0].trim().toLowerCase();
};

const isSecureRequest = (req) => {
  if (!req) return false;
  if (req.secure === true) return true;
  if (req.socket && req.socket.encrypted === true) return true;
  // In Express requests (where req.app and boolean req.secure exist), Express
  // already evaluated X-Forwarded-Proto strictly according to `trust proxy`.
  // Ignore spoofed X-Forwarded-Proto headers when Express marked req insecure.
  if (
    req.app &&
    typeof req.app.get === 'function' &&
    typeof req.secure === 'boolean'
  ) {
    return false;
  }
  return getForwardedProto(req) === 'https';
};

const getCookieName = (req) =>
  isSecureRequest(req) ? SECURE_COOKIE_NAME : PLAIN_COOKIE_NAME;

const parseCookies = (cookieHeader) => {
  const cookies = Object.create(null);
  if (typeof cookieHeader !== 'string' || !cookieHeader) return cookies;

  const pairs = cookieHeader.split(';');
  for (const pair of pairs) {
    const idx = pair.indexOf('=');
    if (idx <= 0) continue;
    const name = pair.slice(0, idx).trim();
    if (!name) continue;
    const rawVal = pair.slice(idx + 1).trim();
    if (cookies[name] !== undefined) continue;
    try {
      cookies[name] = decodeURIComponent(rawVal);
    } catch {
      cookies[name] = rawVal;
    }
  }
  return cookies;
};

const getSessionCookieToken = (req) => {
  const header =
    req && req.headers
      ? req.headers.cookie
      : typeof req?.header === 'function'
        ? req.header('Cookie')
        : undefined;
  if (!header) return null;
  const cookies = parseCookies(header);
  const secureVal = cookies[SECURE_COOKIE_NAME];
  if (typeof secureVal === 'string' && secureVal.length > 0) {
    return secureVal;
  }
  const plainVal = cookies[PLAIN_COOKIE_NAME];
  if (typeof plainVal === 'string' && plainVal.length > 0) {
    return plainVal;
  }
  return null;
};

const formatCookie = ({ name, value, maxAgeSec, secure, clear = false }) => {
  const parts = [`${name}=${clear ? '' : encodeURIComponent(value)}`, 'Path=/', 'HttpOnly', 'SameSite=Lax'];
  if (secure) {
    parts.push('Secure');
  }
  if (clear) {
    parts.push('Max-Age=0');
    parts.push('Expires=Thu, 01 Jan 1970 00:00:00 GMT');
  } else if (Number.isFinite(maxAgeSec) && maxAgeSec >= 0) {
    parts.push(`Max-Age=${Math.floor(maxAgeSec)}`);
  }
  return parts.join('; ');
};

const appendSetCookie = (res, cookieStrings) => {
  const list = Array.isArray(cookieStrings) ? cookieStrings : [cookieStrings];
  if (typeof res.append === 'function') {
    for (const c of list) {
      res.append('Set-Cookie', c);
    }
    return;
  }
  if (typeof res.getHeader === 'function' && typeof res.setHeader === 'function') {
    const existing = res.getHeader('Set-Cookie');
    const merged = existing
      ? [...(Array.isArray(existing) ? existing : [existing]), ...list]
      : list;
    res.setHeader('Set-Cookie', merged);
  }
};

const setSessionCookie = (res, req, token, maxAgeSec) => {
  const secure = isSecureRequest(req);
  const name = secure ? SECURE_COOKIE_NAME : PLAIN_COOKIE_NAME;
  const header = formatCookie({ name, value: token, maxAgeSec, secure });
  appendSetCookie(res, header);
  return { name, secure };
};

const clearSessionCookie = (res, req) => {
  const secure = isSecureRequest(req);
  const cookies = [];
  if (secure) {
    cookies.push(
      formatCookie({
        name: SECURE_COOKIE_NAME,
        value: '',
        secure: true,
        clear: true,
      })
    );
  }
  cookies.push(
    formatCookie({
      name: PLAIN_COOKIE_NAME,
      value: '',
      secure: false,
      clear: true,
    })
  );
  appendSetCookie(res, cookies);
};

module.exports = {
  SECURE_COOKIE_NAME,
  PLAIN_COOKIE_NAME,
  isSecureRequest,
  getCookieName,
  parseCookies,
  getSessionCookieToken,
  formatCookie,
  setSessionCookie,
  clearSessionCookie,
};
