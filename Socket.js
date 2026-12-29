const WebSocket = require('ws');
const Logger = require('./utils/Logger');
const verifyToken = require('./utils/verifyToken');
const loadConfig = require('./utils/loadConfig');
const {
  getRequireLoginEnv,
  resolveRequireLogin,
} = require('./utils/authConfig');
const { getSessionCookieToken } = require('./utils/sessionCookie');
const { parseTrustProxy } = require('./utils/trustProxy');
const { extractBearerToken } = require('./middleware/auth');
const {
  isSameOriginHeader,
  isTrustedSecFetchSite,
} = require('./middleware/csrfProtection');
const logger = new Logger();

// Close codes in the private 4000-4999 range. The client stops reconnecting
// on AUTH_FAILED, because retrying with the same token can't succeed.
const CLOSE_AUTH_FAILED = 4401;
const CLOSE_AUTH_TIMEOUT = 4408;
const CLOSE_TRY_AGAIN_LATER = 1013;

// How long a new connection has to send its token before it is dropped.
const AUTH_TIMEOUT_MS = 10000;

// Cap concurrent WebSocket clients to prevent unbounded connection growth.
const MAX_CLIENTS = 100;

// True if `token` is a currently valid login token. verifyToken also rejects
// revoked tokens and tokens issued before a password/username change. Never throws.
const isValidToken = (token) => {
  if (typeof token !== 'string' || !token) return false;
  try {
    verifyToken(token);
    return true;
  } catch {
    return false;
  }
};

// Parse a client's auth message: {"type":"auth","token":"<jwt>"}. Pure.
const readAuthMessage = (data) => {
  try {
    const msg = JSON.parse(String(data));
    return msg && msg.type === 'auth' && typeof msg.token === 'string'
      ? msg.token
      : null;
  } catch {
    return null;
  }
};

const normalizeHost = (raw) => {
  if (typeof raw !== 'string') return '';
  return raw.split(',')[0].trim().toLowerCase();
};

const hasTrustedProxyEnv = () => Boolean(parseTrustProxy(process.env.TRUST_PROXY));

const isAllowedUpgradeOrigin = (req) => {
  const headers = (req && req.headers) || {};
  if (
    headers['sec-fetch-site'] !== undefined &&
    !isTrustedSecFetchSite(headers['sec-fetch-site'])
  ) {
    return false;
  }

  const origin = headers.origin;
  if (origin === undefined) return true;

  const hosts = new Set();
  const host = normalizeHost(headers.host);
  if (host) hosts.add(host);
  if (hasTrustedProxyEnv()) {
    const fwdHost = normalizeHost(headers['x-forwarded-host']);
    if (fwdHost) hosts.add(fwdHost);
  }
  return isSameOriginHeader(origin, hosts);
};

const extractUpgradeToken = (req) => {
  if (!req || !req.headers) return null;
  const flame = extractBearerToken(req.headers['authorization-flame']);
  if (flame) return flame;
  const standard = extractBearerToken(req.headers.authorization);
  if (standard) return standard;
  return getSessionCookieToken(req);
};

const isRequireLoginActive = async (loadConfigFn = loadConfig) => {
  const envValue = getRequireLoginEnv();
  if (envValue !== null) return envValue;
  try {
    const config = await loadConfigFn();
    return resolveRequireLogin(config);
  } catch {
    // Fail closed if config cannot be read/parsed.
    return true;
  }
};

class Socket {
  constructor(
    server,
    {
      authTimeoutMs = AUTH_TIMEOUT_MS,
      maxClients = MAX_CLIENTS,
      loadConfig: loadConfigFn = loadConfig,
    } = {}
  ) {
    this.maxClients = maxClients;

    // Only /socket is served. Clients send at most one small auth message,
    // so cap inbound frames at 1 KiB (ws default is 100 MiB) to stop
    // unauthenticated clients from forcing large allocations. Oversized frames
    // close with 1009.
    this.webSocketServer = new WebSocket.Server({
      server,
      path: '/socket',
      maxPayload: 1024,
      verifyClient: (info, done) => {
        if (!isAllowedUpgradeOrigin(info.req)) {
          return done(false, 403, 'Forbidden');
        }

        const upgradeToken = extractUpgradeToken(info.req);
        if (upgradeToken && isValidToken(upgradeToken)) {
          info.req._ignisAuthToken = upgradeToken;
          return done(true);
        }

        isRequireLoginActive(loadConfigFn)
          .then((required) => {
            if (required) {
              return done(false, 401, 'Unauthorized');
            }
            return done(true);
          })
          .catch(() => done(false, 401, 'Unauthorized'));
      },
    });

    this.webSocketServer.on('listening', () => {
      logger.log('Socket: listen');
    });

    this.webSocketServer.on('connection', (webSocketClient, req) => {
      if (this.webSocketServer.clients.size > this.maxClients) {
        webSocketClient.close(CLOSE_TRY_AGAIN_LATER, 'Too many connections');
        return;
      }

      // Weather is only for logged-in users. Browser sessions authenticate via
      // the HttpOnly session cookie on upgrade; API clients may also pass a
      // Bearer header on upgrade or send {"type":"auth","token":"<jwt>"} as the
      // first message when REQUIRE_LOGIN is not enforcing handshake rejection.
      const handshakeToken = req && req._ignisAuthToken;
      webSocketClient.token = handshakeToken || null;

      let authTimer = null;
      if (!webSocketClient.token) {
        authTimer = setTimeout(() => {
          if (!webSocketClient.token) {
            webSocketClient.close(CLOSE_AUTH_TIMEOUT, 'Authentication required');
          }
        }, authTimeoutMs);
      }

      webSocketClient.on('message', (data) => {
        if (webSocketClient.token) return; // already authenticated; ignore
        const token = readAuthMessage(data);
        if (authTimer) {
          clearTimeout(authTimer);
          authTimer = null;
        }
        if (isValidToken(token)) {
          webSocketClient.token = token;
        } else {
          webSocketClient.close(CLOSE_AUTH_FAILED, 'Invalid token');
        }
      });

      webSocketClient.on('close', () => {
        if (authTimer) {
          clearTimeout(authTimer);
          authTimer = null;
        }
      });

      // Track liveness for the heartbeat below so dead connections get reaped.
      webSocketClient.isAlive = true;
      webSocketClient.on('pong', () => {
        webSocketClient.isAlive = true;
      });
      // Without an 'error' listener, an oversized or malformed frame (ws emits
      // 'error' with code 1009/1002) would throw and crash the whole server.
      webSocketClient.on('error', (err) => {
        logger.log(`Socket client error: ${err.message}`, 'WARN');
      });
    });

    // Ping every 30s; terminate clients that didn't answer the previous ping.
    // This keeps the client set from filling up with half-open connections.
    this.heartbeat = setInterval(() => {
      this.webSocketServer.clients.forEach((client) => {
        if (client.isAlive === false) {
          return client.terminate();
        }
        client.isAlive = false;
        try {
          client.ping();
        } catch {
          client.terminate();
        }
      });
    }, 30000);
    this.heartbeat.unref();

    this.webSocketServer.on('close', () => {
      clearInterval(this.heartbeat);
    });
  }

  // Immediately close any connected clients whose token has been revoked or expired.
  disconnectRevoked() {
    this.webSocketServer.clients.forEach((client) => {
      if (client.readyState !== WebSocket.OPEN) return;
      if (client.token && !isValidToken(client.token)) {
        client.close(CLOSE_AUTH_FAILED, 'Session revoked');
      }
    });
  }

  // Broadcast to authenticated clients only. Each token is checked again, so
  // a client whose token expired, was revoked, or was issued before a password
  // change stops receiving updates and is disconnected.
  send(msg) {
    this.webSocketServer.clients.forEach((client) => {
      // Skip clients that aren't open or haven't authenticated, and isolate a
      // failing send so it can't abort the broadcast to the remaining clients.
      if (client.readyState !== WebSocket.OPEN || !client.token) return;
      if (!isValidToken(client.token)) {
        client.close(CLOSE_AUTH_FAILED, 'Invalid token');
        return;
      }
      try {
        client.send(msg);
      } catch (err) {
        logger.log(`Socket send failed: ${err.message}`, 'ERROR');
      }
    });
  }

  // Stop heartbeat, disconnect all clients, and close the WebSocket server.
  close() {
    clearInterval(this.heartbeat);
    this.webSocketServer.clients.forEach((client) => {
      try {
        client.close(1001, 'Server shutting down');
      } catch {
        client.terminate();
      }
    });
    return new Promise((resolve) => {
      this.webSocketServer.close(() => resolve());
    });
  }
}

Socket.CLOSE_AUTH_FAILED = CLOSE_AUTH_FAILED;
Socket.CLOSE_AUTH_TIMEOUT = CLOSE_AUTH_TIMEOUT;
Socket.CLOSE_TRY_AGAIN_LATER = CLOSE_TRY_AGAIN_LATER;
Socket.MAX_CLIENTS = MAX_CLIENTS;
Socket.readAuthMessage = readAuthMessage;
module.exports = Socket;
