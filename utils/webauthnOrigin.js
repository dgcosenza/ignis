'use strict';

const net = require('net');
const { isSecureRequest } = require('./sessionCookie');

const HOSTNAME_LABEL_RE = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;

const isValidDomainHostname = (hostname) => {
  if (typeof hostname !== 'string') return false;
  const normalized = hostname.trim().toLowerCase();
  if (!normalized || normalized.length > 253) return false;
  if (normalized === 'localhost') return true;
  if (net.isIP(normalized) !== 0) return false;
  const labels = normalized.split('.');
  if (labels.length < 2) return false;
  return labels.every((label) => HOSTNAME_LABEL_RE.test(label));
};

const parseHostHeader = (rawHost) => {
  if (typeof rawHost !== 'string') return null;
  const first = rawHost.split(',')[0].trim().toLowerCase();
  if (!first || first.length > 260) return null;
  if (/[\s/@?#\\]/.test(first)) return null;
  try {
    const parsed = new URL(`https://${first}`);
    if (parsed.username || parsed.password) return null;
    if (parsed.pathname !== '/' || parsed.search || parsed.hash) return null;
    const hostname = parsed.hostname.replace(/^\[|\]$/g, '').toLowerCase();
    return {
      host: parsed.host.toLowerCase(),
      hostname,
      port: parsed.port,
    };
  } catch {
    return null;
  }
};

const isLoopbackHostname = (hostname) =>
  hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '::1';

const parseConfiguredOrigins = (raw) => {
  if (typeof raw !== 'string' || !raw.trim()) return [];
  const origins = [];
  for (const part of raw.split(',')) {
    const trimmed = part.trim();
    if (!trimmed) continue;
    try {
      const parsed = new URL(trimmed);
      if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') continue;
      if (parsed.protocol === 'http:' && !isLoopbackHostname(parsed.hostname)) {
        continue;
      }
      origins.push(parsed.origin.toLowerCase());
    } catch {
      // Skip malformed configured origin entries.
    }
  }
  return origins;
};

const resolveRequestHost = (req) => {
  const headers = (req && req.headers) || {};
  const trustProxy =
    req && req.app && typeof req.app.get === 'function'
      ? Boolean(req.app.get('trust proxy'))
      : false;

  if (trustProxy && typeof headers['x-forwarded-host'] === 'string') {
    const parsedFwd = parseHostHeader(headers['x-forwarded-host']);
    if (parsedFwd) return parsedFwd;
  }

  return parseHostHeader(headers.host);
};

// Derive WebAuthn Relying Party ID and expected origin cleanly from optional
// environment overrides (IGNIS_WEBAUTHN_RP_ID, IGNIS_WEBAUTHN_ORIGIN) or from
// sanitized request host headers. Never hardcodes deployment-specific domains.
const resolveWebAuthnContext = (req, env = process.env) => {
  const reqHost = resolveRequestHost(req);
  const envRpId =
    env && typeof env.IGNIS_WEBAUTHN_RP_ID === 'string'
      ? env.IGNIS_WEBAUTHN_RP_ID.trim().toLowerCase()
      : '';
  const envOrigins = parseConfiguredOrigins(env && env.IGNIS_WEBAUTHN_ORIGIN);

  let rpId = '';
  if (envRpId) {
    if (!isValidDomainHostname(envRpId)) {
      throw new Error('Invalid IGNIS_WEBAUTHN_RP_ID configuration');
    }
    if (
      reqHost &&
      reqHost.hostname !== envRpId &&
      !reqHost.hostname.endsWith(`.${envRpId}`)
    ) {
      throw new Error('Request host does not match configured WebAuthn RP ID');
    }
    rpId = envRpId;
  } else if (reqHost) {
    if (isValidDomainHostname(reqHost.hostname)) {
      rpId = reqHost.hostname;
    } else if (isLoopbackHostname(reqHost.hostname)) {
      rpId = 'localhost';
    } else {
      throw new Error('WebAuthn requires a valid domain name or localhost');
    }
  } else {
    throw new Error('Unable to determine WebAuthn Relying Party ID');
  }

  if (envOrigins.length > 0) {
    return {
      rpId,
      origin: envOrigins[0],
      expectedOrigin: envOrigins.length === 1 ? envOrigins[0] : envOrigins,
    };
  }

  const hostWithPort = reqHost ? reqHost.host : rpId;
  const hostname = reqHost ? reqHost.hostname : rpId;
  const protocol =
    isLoopbackHostname(hostname) && !isSecureRequest(req) ? 'http' : 'https';
  const origin = `${protocol}://${hostWithPort}`;

  return {
    rpId,
    origin,
    expectedOrigin: origin,
  };
};

module.exports = {
  isValidDomainHostname,
  parseHostHeader,
  parseConfiguredOrigins,
  resolveWebAuthnContext,
};
