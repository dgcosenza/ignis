const { join } = require('path');
const express = require('express');
const helmet = require('helmet');
const compression = require('compression');
const expressStaticGzip = require('express-static-gzip');
const morgan = require('morgan');
const {
  auth,
  csrfProtection,
  requireAuth,
  requireLoginGate,
  errorHandler,
} = require('./middleware');
const {
  apiLimiter,
  apiWriteLimiter,
  uploadsLimiter,
  changelogLimiter,
} = require('./middleware/rateLimit');
const healthRoutes = require('./routes/health');
const changelog = require('./routes/changelog');
const version = require('./routes/version');
const Logger = require('./utils/Logger');
const { createRotatingAccessLog } = require('./utils/accessLog');
const { renderIndexHtml } = require('./utils/flameCssState');

const logger = new Logger();
const api = express();

// Parse TRUST_PROXY safely: allow positive integer hop count or "loopback",
// reject negative numbers, booleans, and arbitrary strings.
const parseTrustProxy = (raw) => {
  if (raw === undefined || raw === null || raw === '') return false;
  const trimmed = String(raw).trim();
  if (!trimmed || trimmed.toLowerCase() === 'false' || trimmed === '0') {
    return false;
  }
  if (trimmed.toLowerCase() === 'loopback') {
    return 'loopback';
  }
  if (/^\d+$/.test(trimmed)) {
    const hops = Number(trimmed);
    if (Number.isSafeInteger(hops) && hops > 0) {
      return hops;
    }
  }
  return false;
};

// Trust the configured number of reverse-proxy hops so rate limiting and access
// logs see the real client IP. Defaults to off (safe when directly exposed);
// set TRUST_PROXY=1 (or the hop count, or "loopback") behind a reverse proxy.
api.set('trust proxy', parseTrustProxy(process.env.TRUST_PROXY));

// Content-Security-Policy: defence-in-depth against XSS. Scripts, frames and
// objects are locked down, while images, styles, fonts and network requests stay
// open because Ignis loads app/bookmark icons from arbitrary user-supplied URLs
// (http and https, incl. LAN hosts), fetches external SVG icons, checks GitHub
// for updates, and supports custom CSS that may @import remote fonts. Set
// CSP=off to disable it if a custom setup breaks. Search-bar navigation uses
// location/window.open (not <form>), so form-action stays 'self'.
const cspDisabled = String(process.env.CSP || '').toLowerCase() === 'off';
if (cspDisabled) {
  logger.log(
    'WARNING: CSP=off - Content-Security-Policy is DISABLED. This removes a layer of XSS protection.',
    'WARN'
  );
}
const cspDirectives = {
  defaultSrc: ["'self'"],
  scriptSrc: ["'self'"],
  objectSrc: ["'none'"],
  frameSrc: ["'none'"],
  baseUri: ["'self'"],
  formAction: ["'self'"],
  frameAncestors: ["'self'"],
  imgSrc: ['*', 'data:', 'blob:'],
  styleSrc: ["'self'", "'unsafe-inline'", 'https:'],
  fontSrc: ["'self'", 'data:', 'https:'],
  connectSrc: ["'self'", 'https:', 'http:', 'ws:', 'wss:'],
  workerSrc: ["'self'", 'blob:'],
  manifestSrc: ["'self'"],
};

// Other security headers (clickjacking protection, nosniff, HSTS, etc.). COEP is
// off to avoid blocking cross-origin icons. Helmet always enforces CSP by default;
// the documented CSP=off escape hatch strips the header only when explicitly set.
api.use(
  helmet({
    contentSecurityPolicy: { useDefaults: false, directives: cspDirectives },
    crossOriginEmbedderPolicy: false,
  })
);
if (cspDisabled) {
  api.use((_req, res, next) => {
    res.removeHeader('Content-Security-Policy');
    next();
  });
}

// Gzip/deflate text responses (JSON API, JS/CSS bundles, icon payloads). Big win
// on first load since the client bundle and @mdi icon data are sizable.
api.use(compression());

// Access logging - enables fail2ban. Resolves to /app/log/access.log inside the
// container with automatic rotation to access.log.1. Disabled when ACCESS_LOG=off
// or NODE_ENV=test. Health checks are skipped to avoid flooding the log.
const accessLogDisabled =
  String(process.env.ACCESS_LOG || '').toLowerCase() === 'off' ||
  process.env.NODE_ENV === 'test';

let accessLogWriter = null;
if (!accessLogDisabled) {
  accessLogWriter = createRotatingAccessLog({
    filePath: join(process.cwd(), 'log', 'access.log'),
    onError: (err) => {
      logger.log(`Access log write failed: ${err.message}`, 'WARN');
    },
  });
  api.use(
    morgan('combined', {
      stream: accessLogWriter,
      skip: (req) => {
        const reqPath = (req.originalUrl || req.url || '').split('?')[0];
        return reqPath === '/health';
      },
    })
  );
}

const closeAccessLog = () =>
  accessLogWriter ? accessLogWriter.close() : Promise.resolve();

// Register health route BEFORE static content handler
api.use('/health', healthRoutes);

// Serve SPA index.html with Zero-RTT empty flame.css optimization:
// omit <link rel="stylesheet" href="/flame.css" /> when public/flame.css is
// empty or whitespace-only so first paint skips a redundant stylesheet request.
const serveIndexHtml = async (req, res, next) => {
  try {
    const html = await renderIndexHtml();
    res.setHeader('Cache-Control', 'no-cache');
    res.type('text/html; charset=utf-8').send(html);
  } catch (err) {
    if (err && err.code === 'ENOENT') {
      return res.status(404).type('text/plain; charset=utf-8').send('Not Found');
    }
    next(err);
  }
};

api.get(['/', '/index.html'], serveIndexHtml);

// Static files. Vite emits content-hashed filenames under /assets, so those are
// safe to cache aggressively. Icons and favicon are cached for 1 day. Everything
// else (flame.css, customQueries.json) must stay fresh so edits show immediately.
//
// express-static-gzip serves the build's precompressed .br/.gz siblings (emitted
// by vite-plugin-compression) when the client accepts them - brotli preferred -
// so the bundle/icon payloads aren't re-gzipped on every request. When no
// precompressed variant or matching Accept-Encoding exists it falls back to the
// raw file, which the compression() middleware above still gzips on the fly.
api.use(
  expressStaticGzip(join(__dirname, 'public'), {
    enableBrotli: true,
    orderPreference: ['br', 'gz'],
    index: false,
    serveStatic: {
      index: false,
      setHeaders: (res, filePath) => {
        if (/[\\/]assets[\\/]/.test(filePath)) {
          res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
        } else if (
          /[\\/]icons[\\/]/.test(filePath) ||
          /[\\/]favicon\.ico(?:\.(?:br|gz))?$/i.test(filePath)
        ) {
          res.setHeader('Cache-Control', 'public, max-age=86400');
        } else {
          res.setHeader('Cache-Control', 'no-cache');
        }
      },
    },
  })
);

// Uploaded icons are user-supplied. Forbid MIME sniffing and sandbox them so a
// malicious upload (e.g. an SVG/HTML file) can't execute script if navigated to
// directly. When dashboard login is required, unauthenticated requests receive
// 401 and authenticated responses are never stored in shared caches.
api.use('/uploads', uploadsLimiter);
api.use(
  '/uploads',
  auth,
  requireLoginGate,
  express.static(join(__dirname, 'data/uploads'), {
    setHeaders: (res) => {
      if (res.req && res.req.requireLogin) {
        res.setHeader('Cache-Control', 'private, no-store');
        res.vary('Cookie');
      } else {
        res.setHeader('Cache-Control', 'public, max-age=604800');
      }
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader(
        'Content-Security-Policy',
        "default-src 'none'; style-src 'unsafe-inline'; sandbox"
      );
    },
  })
);

// Default cache and Vary headers for API responses. Public ETag-friendly routes
// (themes, queries, changelog, icons) override Cache-Control only for guests.
api.use('/api', apiLimiter);
api.use('/api', apiWriteLimiter);
api.use('/api', (req, res, next) => {
  res.vary('Authorization-Flame');
  res.vary('Authorization');
  res.vary('Cookie');
  res.setHeader('Cache-Control', 'no-store');
  next();
});
api.use('/api', auth);
api.use('/api', csrfProtection);
api.use('/api', requireLoginGate);

// Body parsers. Authenticate /api/backup/import BEFORE buffering up to 10 MB so
// unauthenticated callers receive 401 without allocating a large body buffer.
// Every other route is capped at 100 kb.
const backupImportJsonParser = express.json({ limit: '10mb' });
const defaultJsonParser = express.json({ limit: '100kb' });

api.use('/api/backup/import', auth, requireAuth, backupImportJsonParser);
api.use((req, res, next) => {
  if (/^\/api\/backup\/import(?:\/|$)/.test(req.path)) return next();
  return defaultJsonParser(req, res, next);
});

// Link controllers with routes
api.use('/api/apps', require('./routes/apps'));
api.use('/api/app-categories', require('./routes/appCategory'));
api.use('/api/config', require('./routes/config'));
api.use('/api/weather', require('./routes/weather'));
api.use('/api/pihole', require('./routes/pihole'));
api.use('/api/calendar', require('./routes/calendar'));
api.use('/api/categories', require('./routes/category'));
api.use('/api/bookmarks', require('./routes/bookmark'));
api.use('/api/queries', require('./routes/queries'));
api.use('/api/auth', require('./routes/auth'));
api.use('/api/themes', require('./routes/themes'));
api.use('/api/backup', require('./routes/backup'));
api.use('/api/changelog', changelog);
api.use('/app/changelog', changelogLimiter);
api.use('/app/changelog', auth, requireLoginGate, changelog);
api.use('/api/version', version);
api.use('/api/icons', require('./routes/icons'));

api.get('/robots.txt', (_req, res) => {
  res
    .type('text/plain; charset=utf-8')
    .set('Cache-Control', 'no-cache')
    .send('User-agent: *\nAllow: /\n');
});

api.get(/^\/(?!api)/, serveIndexHtml);

// Custom error handler
api.use(errorHandler);

api.closeAccessLog = closeAccessLog;
api.parseTrustProxy = parseTrustProxy;

module.exports = api;
