'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const express = require('express');
const WebSocket = require('ws');

const ssrfGuard = require('../utils/ssrfGuard');
const { parseTrustProxy } = require('../utils/trustProxy');
const checkAppStatus = require('../utils/checkAppStatus');
const appStatusMonitor = require('../utils/appStatusMonitor');
const useDocker = require('../controllers/apps/docker/useDocker');
const fetchText = require('../utils/fetchText');
const calendar = require('../utils/calendar');
const pihole = require('../utils/pihole');
const authRateLimit = require('../utils/authRateLimit');
const { apiLimiter, uploadsLimiter } = require('../middleware/rateLimit');
const uploadMiddleware = require('../middleware/multer');
const errorHandler = require('../middleware/errorHandler');
const { UPLOADS_DIR } = require('../utils/uploadCleanup');
const { validateBackup } = require('../utils/backup/validate');
const sessionCookie = require('../utils/sessionCookie');
const Socket = require('../Socket');
const loadConfig = require('../utils/loadConfig');

test('ssrfGuard blocks cloud metadata, link-local, obfuscated IPs, trailing-dot FQDNs, and DNS rebinding while allowing self-hosted targets', async () => {
  const blockedHosts = [
    '169.254.169.254',
    '169.254.170.2',
    '169.254.0.1',
    '100.100.100.200',
    '192.0.0.192',
    '2852039166',
    '0251.0376.0251.0376',
    '0xa9fea9fe',
    'fe80::1',
    '[fe80::1]',
    '[fe80::1%25eth0]',
    'fd00:ec2::254',
    '[fd00:ec2::254]',
    '::ffff:169.254.169.254',
    '[::ffff:a9fe:a9fe]',
    '[64:ff9b::169.254.169.254]',
    '[2002:a9fe:a9fe::1]',
    'metadata',
    'metadata.',
    'metadata.google.internal',
    'metadata.google.internal.',
    'sub.metadata.google.internal.',
    'metadata.goog.',
    'instance-data.ec2.internal',
  ];

  for (const host of blockedHosts) {
    assert.equal(
      ssrfGuard.isBlockedMetadataHostname(host),
      true,
      `expected ${host} to be blocked`
    );
  }

  for (const allowed of ['localhost', '127.0.0.1', '::1', '192.0.2.10', 'example.com']) {
    assert.equal(
      ssrfGuard.isBlockedMetadataHostname(allowed),
      false,
      `expected ${allowed} to remain allowed`
    );
  }

  await assert.rejects(
    ssrfGuard.assertSafeTargetUrl('http://rebind.example/secret', {
      lookup: async () => [{ address: '169.254.169.254', family: 4 }],
    }),
    (err) => err.code === 'ERR_SSRF_BLOCKED'
  );

  await assert.rejects(
    ssrfGuard.assertSafeTargetUrl('http://rebind-v6.example/secret', {
      lookup: async () => [{ address: 'fe80::1', family: 6 }],
    }),
    (err) => err.code === 'ERR_SSRF_BLOCKED'
  );

  const ok = await ssrfGuard.assertSafeTargetUrl('http://lan.example/', {
    lookup: async () => [{ address: '192.0.2.55', family: 4 }],
  });
  assert.equal(ok.hostname, 'lan.example');
});

test('outbound helpers block cloud metadata hosts, DNS rebinding, and metadata redirects', async (t) => {
  // checkAppStatus.probe
  assert.deepEqual(await checkAppStatus.probe('http://169.254.169.254/latest/meta-data/'), {
    ok: false,
  });
  assert.deepEqual(await checkAppStatus.probe('http://metadata.google.internal./'), {
    ok: false,
  });
  assert.deepEqual(
    await checkAppStatus.probe('http://rebind.example/', {
      lookup: async () => [{ address: '169.254.169.254', family: 4 }],
    }),
    { ok: false }
  );

  // appStatusMonitor.normalizeProbeUrl & probeAppUrl
  assert.equal(
    appStatusMonitor.normalizeProbeUrl('http://169.254.169.254/').ok,
    false
  );
  assert.equal(
    appStatusMonitor.normalizeProbeUrl('http://[fe80::1]/').ok,
    false
  );
  let fetchCalled = false;
  const probeRes = await appStatusMonitor.probeAppUrl('http://rebind.example/', {
    lookup: async () => [{ address: '169.254.169.254', family: 4 }],
    fetch: async () => {
      fetchCalled = true;
      return { status: 200 };
    },
  });
  assert.equal(fetchCalled, false);
  assert.equal(probeRes.online, false);
  assert.equal(probeRes.reason, 'Blocked URL target');

  // useDocker host & DNS rebinding checks
  for (const badDocker of [
    'http://metadata.google.internal.',
    'http://[fe80::1]',
    'http://100.100.100.200',
    'http://169.254.1.1:2375',
  ]) {
    assert.equal(useDocker.isValidDockerHost(badDocker), false);
  }
  await assert.rejects(
    useDocker.dockerGet({
      url: 'http://rebind-docker.example:2375/containers/json',
      lookup: async () => [{ address: '169.254.169.254', family: 4 }],
    }),
    (err) => err.code === 'ERR_SSRF_BLOCKED'
  );

  // calendar & pihole URL normalization + SSRF guard
  assert.equal(calendar.normalizeFeedUrl('https://169.254.169.254/cal.ics'), null);
  assert.equal(calendar.normalizeFeedUrl('https://metadata.google.internal./cal.ics'), null);
  assert.equal(pihole.normalizeBaseUrl('http://169.254.169.254'), null);
  assert.equal(pihole.normalizeBaseUrl('http://[fe80::1]'), null);
  await assert.rejects(
    pihole.requestJson('http://rebind-pihole.example/api/auth', {
      lookup: async () => [{ address: '169.254.169.254', family: 4 }],
    }),
    (err) => err.code === 'ERR_SSRF_BLOCKED'
  );

  // fetchText & calendar.fetchFeedConditional reject HTTPS->HTTPS redirect to metadata IP
  t.mock.method(globalThis, 'fetch', async () => ({
    status: 302,
    ok: false,
    headers: {
      get: (k) =>
        k.toLowerCase() === 'location'
          ? 'https://169.254.169.254/latest/meta-data/'
          : null,
    },
    body: { cancel: async () => {} },
  }));

  await assert.rejects(
    fetchText('https://example.com/version.json', {
      allowHttp: false,
      lookup: async () => [{ address: '192.0.2.10', family: 4 }],
    }),
    (err) => err.code === 'ERR_SSRF_BLOCKED'
  );

  await assert.rejects(
    calendar.fetchFeedConditional('https://example.com/secret-token-123/basic.ics', {
      lookup: async () => [{ address: '192.0.2.10', family: 4 }],
    }),
    (err) => {
      assert.ok(err instanceof calendar.CalendarError);
      assert.equal(err.message.includes('secret-token-123'), false);
      return true;
    }
  );
});

test('authRateLimit prevents concurrent TOCTOU brute-force bursts beyond maxAttempts', async () => {
  authRateLimit.clearRateLimits();
  const app = express();
  app.set('trust proxy', 1);
  app.use(apiLimiter);
  let enteredHandler = 0;

  app.post(
    '/rate-limit-probe',
    authRateLimit.createRateLimitMiddleware({
      scope: 'toctou-test',
      maxAttempts: 5,
      windowMs: 60_000,
    }),
    async (req, res) => {
      enteredHandler += 1;
      // Simulate slow Argon2id verification so all requests overlap in flight.
      await new Promise((r) => setTimeout(r, 60));
      await req.recordAuthFailure();
      res.status(401).json({ success: false });
    }
  );

  const server = http.createServer(app);
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;

  try {
    const responses = await Promise.all(
      Array.from({ length: 12 }, () =>
        fetch(`${base}/rate-limit-probe`, {
          method: 'POST',
          headers: { 'X-Forwarded-For': '198.51.100.77' },
        })
      )
    );
    const statuses = responses.map((r) => r.status);
    const count401 = statuses.filter((s) => s === 401).length;
    const count429 = statuses.filter((s) => s === 429).length;

    assert.equal(enteredHandler, 5, `expected at most 5 handler runs, got ${enteredHandler}`);
    assert.equal(count401, 5);
    assert.equal(count429, 7);

    // Follow-up request after burst must still be rate-limited.
    const followUp = await fetch(`${base}/rate-limit-probe`, {
      method: 'POST',
      headers: { 'X-Forwarded-For': '198.51.100.77' },
    });
    assert.equal(followUp.status, 429);
  } finally {
    authRateLimit.clearRateLimits();
    await new Promise((r) => server.close(r));
  }
});

test('multer enforces MIME/extension pairing, magic-byte validation, SVG XSS rejection, and temp-file cleanup', async () => {
  const runFilter = (mimetype, originalname) =>
    new Promise((resolve) => {
      uploadMiddleware.fileFilter({}, { mimetype, originalname }, (err, ok) =>
        resolve({ err, ok })
      );
    });

  // MIME/extension mismatch must be rejected
  const mismatch1 = await runFilter('image/png', 'evil.svg');
  assert.equal(mismatch1.err && mismatch1.err.statusCode, 400);
  const mismatch2 = await runFilter('image/svg+xml', 'spoof.png');
  assert.equal(mismatch2.err && mismatch2.err.statusCode, 400);

  // Magic byte checks
  const validPng = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00]);
  const validJpg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]);
  const validWebp = Buffer.from('RIFF\x24\x00\x00\x00WEBPVP8 ', 'latin1');
  const validIco = Buffer.from([0x00, 0x00, 0x01, 0x00, 0x01, 0x00, 0x10, 0x10]);
  const validSvg = Buffer.from(
    '<?xml version="1.0"?><!-- icon --><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="M0 0h24v24H0z"/></svg>'
  );

  assert.equal(uploadMiddleware.validateIconBuffer(validPng, '.png').ok, true);
  assert.equal(uploadMiddleware.validateIconBuffer(validJpg, '.jpg').ok, true);
  assert.equal(uploadMiddleware.validateIconBuffer(validWebp, '.webp').ok, true);
  assert.equal(uploadMiddleware.validateIconBuffer(validIco, '.ico').ok, true);
  assert.equal(uploadMiddleware.validateIconBuffer(validSvg, '.svg').ok, true);

  assert.equal(
    uploadMiddleware.validateIconBuffer(Buffer.from('<html><script>alert(1)</script></html>'), '.png').ok,
    false
  );
  assert.equal(
    uploadMiddleware.validateIconBuffer(Buffer.from('not-a-jpeg'), '.jpeg').ok,
    false
  );
  assert.equal(
    uploadMiddleware.validateIconBuffer(Buffer.from('RIFF\x00\x00\x00\x00WAVE'), '.webp').ok,
    false
  );
  assert.equal(
    uploadMiddleware.validateIconBuffer(Buffer.from([0x00, 0x00, 0x01, 0x00, 0x00, 0x00]), '.ico').ok,
    false
  );

  const maliciousSvgs = [
    '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>',
    '<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"></svg>',
    '<svg xmlns="http://www.w3.org/2000/svg"><foreignObject><body xmlns="http://www.w3.org/1999/xhtml"><img src=x onerror=alert(1)></body></foreignObject></svg>',
    '<svg xmlns="http://www.w3.org/2000/svg"><a href="javascript:alert(1)"><rect width="10" height="10"/></a></svg>',
    '<svg xmlns="http://www.w3.org/2000/svg"><a href="&#x6a;avascript:alert(1)"><rect width="10" height="10"/></a></svg>',
    '<!DOCTYPE svg [<!ENTITY xxe SYSTEM "file:///etc/passwd">]><svg>&xxe;</svg>',
    '<svg xmlns="http://www.w3.org/2000/svg"><style>@import url(https://evil.example/a.css);</style></svg>',
    '<svg xmlns="http://www.w3.org/2000/svg"><set attributeName="onbegin" to="alert(1)"/></svg>',
  ];
  for (const svg of maliciousSvgs) {
    assert.equal(
      uploadMiddleware.validateIconBuffer(Buffer.from(svg), '.svg').ok,
      false,
      `expected SVG rejection for ${svg}`
    );
  }

  // End-to-end HTTP upload test: bad PNG bytes get 400 and leave no orphan file on disk.
  const app = express();
  app.use(uploadsLimiter);
  app.post('/upload', uploadMiddleware, (req, res) => {
    res.status(200).json({ filename: req.file && req.file.filename });
  });
  app.use(errorHandler);

  const server = http.createServer(app);
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const beforeFiles = new Set(fs.readdirSync(UPLOADS_DIR));

  try {
    const badForm = new FormData();
    badForm.append(
      'icon',
      new Blob(['<script>alert(1)</script>'], { type: 'image/png' }),
      'fake-icon.png'
    );
    const badRes = await fetch(`${base}/upload`, { method: 'POST', body: badForm });
    assert.equal(badRes.status, 400);

    await new Promise((r) => setTimeout(r, 40));
    const afterFiles = fs.readdirSync(UPLOADS_DIR);
    const orphans = afterFiles.filter((f) => !beforeFiles.has(f));
    assert.deepEqual(orphans, [], 'rejected upload must be deleted from uploads dir');
  } finally {
    await new Promise((r) => server.close(r));
  }
});

test('validateBackup blocks prototype pollution, excessive nesting, oversized CSS, and malformed items', () => {
  const polluted = JSON.parse(
    '{"ignisBackup":true,"schemaVersion":1,"data":{"config":{"__proto__":{"polluted":true}}}}'
  );
  assert.equal(validateBackup(polluted).ok, false);

  const ctorPolluted = JSON.parse(
    '{"ignisBackup":true,"schemaVersion":1,"data":{"apps":[{"constructor":{"prototype":{}}}]}}'
  );
  assert.equal(validateBackup(ctorPolluted).ok, false);

  // Excessive depth
  let deep = {};
  let cur = deep;
  for (let i = 0; i < 15; i += 1) {
    cur.next = {};
    cur = cur.next;
  }
  assert.equal(
    validateBackup({ ignisBackup: true, schemaVersion: 1, data: { config: deep } }).ok,
    false
  );

  // Bad defaultTheme in backup config
  assert.equal(
    validateBackup({
      ignisBackup: true,
      schemaVersion: 1,
      data: { config: { defaultTheme: '#fff;background:url(evil);#000' } },
    }).ok,
    false
  );

  // Non-string or oversized customCss
  assert.equal(
    validateBackup({
      ignisBackup: true,
      schemaVersion: 1,
      data: { customCss: { bad: true } },
    }).ok,
    false
  );
  assert.equal(
    validateBackup({
      ignisBackup: true,
      schemaVersion: 1,
      data: { customCss: 'a'.repeat(300 * 1024) },
    }).ok,
    false
  );

  // Non-object entry in apps or queries
  assert.equal(
    validateBackup({
      ignisBackup: true,
      schemaVersion: 1,
      data: { apps: ['not-an-object'] },
    }).ok,
    false
  );
  assert.equal(
    validateBackup({
      ignisBackup: true,
      schemaVersion: 1,
      data: { queries: [{ name: 123, prefix: 'g', template: 'https://example.com/' }] },
    }).ok,
    false
  );
});

test('useDocker tolerates Traefik 1.x Host label without colon and sanitizes unsafe flame.icon', async (t) => {
  const App = require('../models/App');
  const applySyncPlan = require('../utils/applySyncPlan');
  loadConfig.setCache({
    useOrdering: 'orderId',
    unpinStoppedApps: false,
    dockerHost: 'http://192.0.2.50:2375',
  });
  t.mock.method(globalThis, 'fetch', async () => ({
    ok: true,
    body: (async function* () {
      yield Buffer.from(
        JSON.stringify([
          {
            Id: 'c1',
            Labels: {
              'traefik.frontend.rule': 'HostRegexp:{subdomain:[a-z]+}.example.com',
              'flame.type': 'app',
              'flame.name': 'SafeApp',
              'flame.url': 'https://safe.example',
              'flame.icon': 'javascript:alert(1)',
            },
          },
        ])
      );
    })(),
  }));
  t.mock.method(App, 'findAll', async () => []);
  const created = [];
  t.mock.method(App, 'create', async (row) => {
    created.push(row);
    return row;
  });
  try {
    await useDocker();
    assert.equal(created.length, 1);
    assert.equal(created[0].name, 'SafeApp');
    assert.equal(created[0].icon, 'docker');
  } finally {
    loadConfig.clearCache();
    void applySyncPlan;
  }
});

test('sessionCookie ignores spoofed X-Forwarded-Proto when Express trust proxy is disabled', async () => {
  const app = express();
  app.set('trust proxy', false);
  app.get('/check', (req, res) => {
    res.json({
      secure: sessionCookie.isSecureRequest(req),
      cookieName: sessionCookie.getCookieName(req),
    });
  });

  const server = http.createServer(app);
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;

  try {
    const res = await fetch(`${base}/check`, {
      headers: { 'X-Forwarded-Proto': 'https' },
    });
    const body = await res.json();
    assert.equal(body.secure, false);
    assert.equal(body.cookieName, 'ignis_session');
  } finally {
    await new Promise((r) => server.close(r));
  }
});

test('Socket uses strict parseTrustProxy and fails closed if config load throws', async () => {
  assert.equal(parseTrustProxy('-1'), false);
  assert.equal(parseTrustProxy('true'), false);
  assert.equal(parseTrustProxy('bogus'), false);
  assert.equal(parseTrustProxy('1'), 1);
  assert.equal(parseTrustProxy('loopback'), 'loopback');

  const prevTrustProxy = process.env.TRUST_PROXY;
  const prevRequireLogin = process.env.REQUIRE_LOGIN;
  process.env.TRUST_PROXY = 'true'; // invalid for parseTrustProxy -> must not trust X-Forwarded-Host
  delete process.env.REQUIRE_LOGIN;

  const wsServer = http.createServer();
  const sock = new Socket(wsServer, {
    loadConfig: async () => {
      throw new Error('corrupt config');
    },
  });
  await new Promise((r) => wsServer.listen(0, '127.0.0.1', r));
  const port = wsServer.address().port;
  const wsUrl = `ws://127.0.0.1:${port}/socket`;

  const expectRejected = (headers, expectedStatus) =>
    new Promise((resolve, reject) => {
      const ws = new WebSocket(wsUrl, { headers });
      ws.once('unexpected-response', (_req, res) => {
        ws.terminate();
        try {
          assert.equal(res.statusCode, expectedStatus);
          resolve();
        } catch (e) {
          reject(e);
        }
      });
      ws.once('open', () => {
        ws.terminate();
        reject(new Error(`expected HTTP ${expectedStatus}, got open`));
      });
      ws.once('error', () => {});
    });

  try {
    // Spoofed X-Forwarded-Host must NOT allow cross-origin when TRUST_PROXY='true' (invalid).
    await expectRejected(
      {
        Origin: 'https://evil.example',
        'X-Forwarded-Host': 'evil.example',
      },
      403
    );

    // If loadConfig throws (e.g. corrupt config.json), WebSocket must fail closed with 401.
    await expectRejected({ Origin: `http://127.0.0.1:${port}` }, 401);
  } finally {
    if (prevTrustProxy === undefined) delete process.env.TRUST_PROXY;
    else process.env.TRUST_PROXY = prevTrustProxy;
    if (prevRequireLogin === undefined) delete process.env.REQUIRE_LOGIN;
    else process.env.REQUIRE_LOGIN = prevRequireLogin;
    loadConfig.clearCache();
    await sock.close();
    await new Promise((r) => wsServer.close(r));
  }
});
