'use strict';

const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');

process.env.SECRET = 'test-status-monitor-secret';
process.env.PASSWORD = 'test-status-monitor-password';
process.env.ACCESS_LOG = 'off';
process.env.TRUST_PROXY = '1';
delete process.env.REQUIRE_LOGIN;
delete process.env.SHOW_APP_STATUS;
delete process.env.STATUS_CHECK_INTERVAL_SEC;

const api = require('../api');
const { sequelize } = require('../db');
const App = require('../models/App');
const loadConfig = require('../utils/loadConfig');
const initConfig = require('../utils/init/initConfig');
const authRoutes = require('../routes/auth');
const tokenRevocation = require('../utils/tokenRevocation');
const updateConfig = require('../controllers/config/updateConfig');
const {
  PROBE_USER_AGENT,
  clampIntervalSec,
  resolveStatusConfig,
  normalizeProbeUrl,
  probeAppUrl,
  runWithConcurrency,
  createAppStatusMonitor,
  appStatusMonitor,
} = require('../utils/appStatusMonitor');

const listen = (srv) =>
  new Promise((resolve) =>
    srv.listen(0, '127.0.0.1', () => resolve(srv.address().port))
  );

const closeServer = (srv) =>
  new Promise((resolve) => {
    if (!srv) return resolve();
    if (typeof srv.closeAllConnections === 'function') {
      srv.closeAllConnections();
    }
    srv.close(() => resolve());
  });

const getSetCookies = (res) => {
  if (typeof res.headers.getSetCookie === 'function') {
    return res.headers.getSetCookie();
  }
  const single = res.headers.get('set-cookie');
  return single ? [single] : [];
};

const extractCookiePair = (setCookieHeaders, name) => {
  for (const h of setCookieHeaders) {
    const first = h.split(';')[0];
    if (first.startsWith(`${name}=`)) return first;
  }
  return null;
};

// Mock upstream server that supports multiple status behaviors by path.
let mockTargetServer;
let mockTargetBase;
let mockRequestLog = [];

let apiServer;
let apiBase;
let createdDataConfig = false;
let createdAppIds = [];

before(async () => {
  mockTargetServer = http.createServer((req, res) => {
    mockRequestLog.push({
      method: req.method,
      url: req.url,
      ua: req.headers['user-agent'],
      range: req.headers.range,
    });

    if (req.url === '/ok') {
      res.writeHead(200, { 'Content-Type': 'text/plain' });
      return res.end('ok');
    }

    if (req.url === '/redirect') {
      res.writeHead(302, { Location: '/should-not-follow' });
      return res.end();
    }

    if (req.url === '/should-not-follow') {
      res.writeHead(500);
      return res.end('redirect was followed');
    }

    if (req.url === '/auth-401') {
      res.writeHead(401, { 'WWW-Authenticate': 'Basic realm="test"' });
      return res.end();
    }

    if (req.url === '/forbidden-403') {
      res.writeHead(403);
      return res.end();
    }

    if (req.url === '/casaos-405') {
      if (req.method === 'HEAD') {
        res.writeHead(405);
        return res.end();
      }
      setTimeout(() => {
        res.writeHead(206, {
          'Content-Type': 'text/html',
          'Content-Range': 'bytes 0-0/100',
        });
        res.end('x');
      }, 15);
      return;
    }

    if (req.url === '/proxmox-501') {
      if (req.method === 'HEAD') {
        res.writeHead(501);
        return res.end();
      }
      setTimeout(() => {
        res.writeHead(200, { 'Content-Type': 'text/html' });
        res.end('pve');
      }, 15);
      return;
    }

    if (req.url === '/proxmox-501-down') {
      if (req.method === 'HEAD') {
        res.writeHead(501);
        return res.end();
      }
      res.writeHead(502);
      return res.end('bad gateway');
    }

    if (req.url === '/down-503') {
      res.writeHead(503);
      return res.end('service unavailable');
    }

    if (req.url === '/slow-timeout') {
      // Hold open longer than the test probe timeout.
      setTimeout(() => {
        if (!res.writableEnded) {
          res.writeHead(200);
          res.end('too late');
        }
      }, 2000).unref();
      return;
    }

    res.writeHead(404);
    res.end();
  });

  const mockPort = await listen(mockTargetServer);
  mockTargetBase = `http://127.0.0.1:${mockPort}`;

  const dataDir = path.join(__dirname, '..', 'data');
  const configFile = path.join(dataDir, 'config.json');
  fs.mkdirSync(dataDir, { recursive: true });
  if (!fs.existsSync(configFile)) {
    await initConfig();
    createdDataConfig = true;
  }

  await sequelize.sync();

  apiServer = http.createServer(api);
  const apiPort = await listen(apiServer);
  apiBase = `http://127.0.0.1:${apiPort}`;
});

after(async () => {
  delete process.env.REQUIRE_LOGIN;
  delete process.env.SHOW_APP_STATUS;
  delete process.env.STATUS_CHECK_INTERVAL_SEC;
  appStatusMonitor.resetForTests();
  loadConfig.clearCache();
  tokenRevocation.clearRevocations();
  authRoutes.resetRateLimiters();

  if (createdAppIds.length > 0) {
    await App.destroy({ where: { id: createdAppIds } }).catch(() => {});
  }

  if (createdDataConfig) {
    const configFile = path.join(__dirname, '..', 'data', 'config.json');
    if (fs.existsSync(configFile)) {
      fs.rmSync(configFile, { force: true });
    }
  }

  await api.closeAccessLog();
  await closeServer(apiServer);
  await closeServer(mockTargetServer);
});

beforeEach(() => {
  mockRequestLog = [];
  delete process.env.REQUIRE_LOGIN;
  delete process.env.SHOW_APP_STATUS;
  delete process.env.STATUS_CHECK_INTERVAL_SEC;
  appStatusMonitor.resetForTests();
  loadConfig.clearCache();
  tokenRevocation.clearRevocations();
  authRoutes.resetRateLimiters();
});

// --- Unit tests: URL validation, config clamping, HTTP probing ---

test('normalizeProbeUrl strictly permits http: and https: and strips credentials', () => {
  assert.deepEqual(normalizeProbeUrl('https://user:pass@example.com/path'), {
    ok: true,
    url: 'https://example.com/path',
  });
  assert.deepEqual(normalizeProbeUrl('http://192.168.1.101:8384/'), {
    ok: true,
    url: 'http://192.168.1.101:8384/',
  });

  for (const invalid of [
    '',
    '   ',
    null,
    123,
    'not-a-url',
    'ftp://example.com/file',
    'file:///etc/passwd',
    'javascript:alert(1)',
    'ssh://host.local',
    'data:text/plain,hello',
  ]) {
    const res = normalizeProbeUrl(invalid);
    assert.equal(res.ok, false, `expected invalid URL rejection for ${String(invalid)}`);
  }
});

test('probeAppUrl rejects invalid protocols without making any network request', async () => {
  let called = false;
  const fakeFetch = async () => {
    called = true;
    throw new Error('fetch should not be called');
  };

  const res = await probeAppUrl('file:///etc/passwd', { fetch: fakeFetch });
  assert.equal(called, false);
  assert.equal(res.online, false);
  assert.equal(res.statusCode, null);
  assert.equal(res.latencyMs, null);
  assert.equal(res.reason, 'Unsupported URL protocol');
});

test('probeAppUrl reports online with real latency for 200, 302 (no redirect follow), 401, and 403', async () => {
  const r200 = await probeAppUrl(`${mockTargetBase}/ok`);
  assert.equal(r200.online, true);
  assert.equal(r200.statusCode, 200);
  assert.ok(Number.isInteger(r200.latencyMs) && r200.latencyMs >= 1);
  assert.equal(r200.reason, null);
  assert.equal(mockRequestLog[0].method, 'HEAD');
  assert.equal(mockRequestLog[0].ua, PROBE_USER_AGENT);

  mockRequestLog = [];
  const r302 = await probeAppUrl(`${mockTargetBase}/redirect`);
  assert.equal(r302.online, true);
  assert.equal(r302.statusCode, 302);
  assert.ok(r302.latencyMs >= 1);
  assert.equal(mockRequestLog.length, 1, 'redirect must not be followed');

  const r401 = await probeAppUrl(`${mockTargetBase}/auth-401`);
  assert.equal(r401.online, true);
  assert.equal(r401.statusCode, 401);
  assert.ok(r401.latencyMs >= 1);

  const r403 = await probeAppUrl(`${mockTargetBase}/forbidden-403`);
  assert.equal(r403.online, true);
  assert.equal(r403.statusCode, 403);
  assert.ok(r403.latencyMs >= 1);
});

test('probeAppUrl retries once with minimal Range GET on HEAD 405 (CasaOS) and HEAD 501 (Proxmox VE)', async () => {
  mockRequestLog = [];
  const casa = await probeAppUrl(`${mockTargetBase}/casaos-405`);
  assert.equal(casa.online, true);
  assert.equal(casa.statusCode, 206);
  assert.ok(casa.latencyMs >= 10, `expected real GET latency, got ${casa.latencyMs}`);
  assert.equal(mockRequestLog.length, 2);
  assert.equal(mockRequestLog[0].method, 'HEAD');
  assert.equal(mockRequestLog[1].method, 'GET');
  assert.equal(mockRequestLog[1].range, 'bytes=0-0');

  mockRequestLog = [];
  const pve = await probeAppUrl(`${mockTargetBase}/proxmox-501`);
  assert.equal(pve.online, true);
  assert.equal(pve.statusCode, 200);
  assert.ok(pve.latencyMs >= 10, `expected real GET latency, got ${pve.latencyMs}`);
  assert.equal(mockRequestLog.length, 2);
  assert.equal(mockRequestLog[0].method, 'HEAD');
  assert.equal(mockRequestLog[1].method, 'GET');
  assert.equal(mockRequestLog[1].range, 'bytes=0-0');

  // If GET fallback itself returns >= 500, classify offline.
  const pveDown = await probeAppUrl(`${mockTargetBase}/proxmox-501-down`);
  assert.equal(pveDown.online, false);
  assert.equal(pveDown.statusCode, 502);
  assert.equal(pveDown.latencyMs, null);
  assert.equal(pveDown.reason, 'HTTP 502');
});

test('probeAppUrl classifies HTTP 503 and timeouts as offline', async () => {
  mockRequestLog = [];
  const r503 = await probeAppUrl(`${mockTargetBase}/down-503`);
  assert.equal(r503.online, false);
  assert.equal(r503.statusCode, 503);
  assert.equal(r503.latencyMs, null);
  assert.equal(r503.reason, 'HTTP 503');
  assert.equal(mockRequestLog.length, 1, '503 should not trigger GET fallback');

  const rTimeout = await probeAppUrl(`${mockTargetBase}/slow-timeout`, {
    timeoutMs: 80,
  });
  assert.equal(rTimeout.online, false);
  assert.equal(rTimeout.statusCode, null);
  assert.equal(rTimeout.latencyMs, null);
  assert.equal(rTimeout.reason, 'Connection timed out');
});

test('runWithConcurrency bounds simultaneous workers and monitor coalesces parallel single-flight sweeps', async () => {
  let active = 0;
  let peak = 0;
  const items = Array.from({ length: 24 }, (_, idx) => idx + 1);
  await runWithConcurrency(items, 6, async () => {
    active += 1;
    peak = Math.max(peak, active);
    await new Promise((r) => setTimeout(r, 8));
    active -= 1;
  });
  assert.ok(peak <= 6, `peak concurrency ${peak} exceeded limit 6`);
  assert.ok(peak >= 2, 'worker pool must process items concurrently');

  let probeCalls = 0;
  const monitor = createAppStatusMonitor({
    loadApps: async () => [
      { id: 1, url: 'http://example.local/1' },
      { id: 2, url: 'http://example.local/2' },
    ],
    loadConfig: async () => ({ showAppStatus: true, statusCheckInterval: 60 }),
    probeUrl: async () => {
      probeCalls += 1;
      await new Promise((r) => setTimeout(r, 30));
      return {
        online: true,
        statusCode: 200,
        latencyMs: 12,
        checkedAt: '2026-12-27T00:00:00.000Z',
        reason: null,
      };
    },
    env: {},
  });

  // Fire 5 parallel getSnapshot calls on a cold cache -> must run only 1 sweep (2 probes total).
  const results = await Promise.all(
    Array.from({ length: 5 }, () => monitor.getSnapshot({ ensureFresh: true }))
  );
  assert.equal(probeCalls, 2, 'single-flight must coalesce parallel cold sweeps');
  for (const snap of results) {
    assert.equal(snap.enabled, true);
    assert.equal(snap.statuses['1'].online, true);
    assert.equal(snap.statuses['2'].latencyMs, 12);
  }
});

test('resolveStatusConfig honors SHOW_APP_STATUS and STATUS_CHECK_INTERVAL_SEC with clamping (15..3600)', () => {
  assert.equal(clampIntervalSec(5), 15);
  assert.equal(clampIntervalSec(9999), 3600);
  assert.equal(clampIntervalSec('abc'), 60);

  const fromConfig = resolveStatusConfig(
    { showAppStatus: false, statusCheckInterval: 120 },
    {}
  );
  assert.deepEqual(fromConfig, {
    enabled: false,
    enabledLocked: false,
    intervalSec: 120,
    intervalLocked: false,
  });

  const fromEnv = resolveStatusConfig(
    { showAppStatus: false, statusCheckInterval: 120 },
    { SHOW_APP_STATUS: 'true', STATUS_CHECK_INTERVAL_SEC: '5' }
  );
  assert.deepEqual(fromEnv, {
    enabled: true,
    enabledLocked: true,
    intervalSec: 15,
    intervalLocked: true,
  });
});

test('updateConfig validates showAppStatus boolean and statusCheckInterval 15..3600 range', async () => {
  loadConfig.setCache({
    showAppStatus: true,
    statusCheckInterval: 60,
    defaultTheme: '#E6EDF7;#60A5FA;#0B1020',
  });

  const runUpdate = async (body) => {
    let err = null;
    await updateConfig(
      { body },
      { status: () => ({ send: () => {} }) },
      (e) => {
        err = e;
      }
    );
    return err;
  };

  const badBool = await runUpdate({ showAppStatus: 'yes' });
  assert.equal(badBool && badBool.statusCode, 400);

  const tooLow = await runUpdate({ statusCheckInterval: 14 });
  assert.equal(tooLow && tooLow.statusCode, 400);

  const tooHigh = await runUpdate({ statusCheckInterval: 3601 });
  assert.equal(tooHigh && tooHigh.statusCode, 400);
});

// --- HTTP integration tests: auth gate, Cache-Control, CSRF, cooldown, zero open SSRF ---

test('GET /api/apps/status enforces 401 when REQUIRE_LOGIN=true, sets Cache-Control: no-store, and ignores arbitrary query URLs', async () => {
  process.env.REQUIRE_LOGIN = 'true';

  const appRow = await App.create({
    name: 'Status Test App',
    url: `${mockTargetBase}/ok`,
    icon: 'server',
    isPinned: true,
    isPublic: 1,
    description: 'Local test server',
  });
  createdAppIds.push(appRow.id);

  // Unauthenticated must fail closed with 401 and Cache-Control: no-store.
  const unauthRes = await fetch(`${apiBase}/api/apps/status`);
  assert.equal(unauthRes.status, 401);
  assert.equal(unauthRes.headers.get('cache-control'), 'no-store');

  // Login with HttpOnly cookie.
  const loginRes = await fetch(`${apiBase}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ password: 'test-status-monitor-password' }),
  });
  assert.equal(loginRes.status, 200);
  const cookiePair = extractCookiePair(getSetCookies(loginRes), 'ignis_session');
  assert.ok(cookiePair);

  // Pass a bogus url query param to verify zero open SSRF (must be ignored).
  mockRequestLog = [];
  const authedRes = await fetch(
    `${apiBase}/api/apps/status?url=${encodeURIComponent(`${mockTargetBase}/should-not-follow`)}`,
    { headers: { Cookie: cookiePair } }
  );
  assert.equal(authedRes.status, 200);
  assert.equal(authedRes.headers.get('cache-control'), 'no-store');
  const body = await authedRes.json();
  assert.equal(body.success, true);
  assert.equal(body.data.enabled, true);
  assert.equal(body.data.intervalSec, 60);
  assert.equal(typeof body.data.checkedAt, 'string');
  assert.equal(body.data.statuses[String(appRow.id)].online, true);
  assert.equal(body.data.statuses[String(appRow.id)].statusCode, 200);
  assert.ok(body.data.statuses[String(appRow.id)].latencyMs >= 1);
  assert.equal(
    mockRequestLog.some((r) => r.url === '/should-not-follow'),
    false,
    'query parameter url must never be probed'
  );
});

test('POST /api/apps/status/refresh enforces auth, same-origin CSRF, and 10s server cooldown', async () => {
  process.env.REQUIRE_LOGIN = 'true';

  // Unauthenticated -> 401.
  const unauthRefresh = await fetch(`${apiBase}/api/apps/status/refresh`, {
    method: 'POST',
    headers: { 'X-Requested-With': 'ignis' },
  });
  assert.equal(unauthRefresh.status, 401);

  const loginRes = await fetch(`${apiBase}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ password: 'test-status-monitor-password' }),
  });
  const cookiePair = extractCookiePair(getSetCookies(loginRes), 'ignis_session');

  // Cross-origin CSRF attempt -> 403.
  const crossOrigin = await fetch(`${apiBase}/api/apps/status/refresh`, {
    method: 'POST',
    headers: {
      Cookie: cookiePair,
      Origin: 'https://evil.example',
    },
  });
  assert.equal(crossOrigin.status, 403);

  // Headerless cookie POST -> 403.
  const headerless = await fetch(`${apiBase}/api/apps/status/refresh`, {
    method: 'POST',
    headers: {
      Cookie: cookiePair,
    },
  });
  assert.equal(headerless.status, 403);

  // Valid same-origin POST -> 200 with Cache-Control: no-store.
  const firstRefresh = await fetch(`${apiBase}/api/apps/status/refresh`, {
    method: 'POST',
    headers: {
      Cookie: cookiePair,
      Origin: apiBase,
    },
  });
  assert.equal(firstRefresh.status, 200);
  assert.equal(firstRefresh.headers.get('cache-control'), 'no-store');
  const firstBody = await firstRefresh.json();
  assert.equal(firstBody.success, true);

  // Immediate second refresh hits 10s cooldown -> 429 with Retry-After.
  const secondRefresh = await fetch(`${apiBase}/api/apps/status/refresh`, {
    method: 'POST',
    headers: {
      Cookie: cookiePair,
      'X-Requested-With': 'ignis',
    },
  });
  assert.equal(secondRefresh.status, 429);
  const retryAfter = Number(secondRefresh.headers.get('retry-after'));
  assert.ok(Number.isFinite(retryAfter) && retryAfter >= 1 && retryAfter <= 10);
});
