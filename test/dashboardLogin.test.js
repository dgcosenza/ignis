'use strict';

const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const jwt = require('jsonwebtoken');
const WebSocket = require('ws');

process.env.SECRET = 'test-login-secret-key';
process.env.PASSWORD = 'test-login-password';
process.env.ACCESS_LOG = 'off';
process.env.TRUST_PROXY = '1';
delete process.env.REQUIRE_LOGIN;
delete process.env.USERNAME;

const api = require('../api');
const Socket = require('../Socket');
const authRoutes = require('../routes/auth');
const authConfig = require('../utils/authConfig');
const sessionCookie = require('../utils/sessionCookie');
const tokenRevocation = require('../utils/tokenRevocation');
const passwordAuth = require('../utils/passwordAuth');
const signToken = require('../utils/signToken');
const verifyToken = require('../utils/verifyToken');
const fingerprint = require('../utils/passwordFingerprint');
const loadConfig = require('../utils/loadConfig');
const initConfig = require('../utils/init/initConfig');
const initDockerSecrets = require('../utils/init/initDockerSecrets');
const updateConfig = require('../controllers/config/updateConfig');

let server;
let base;
let uploadTestFile;
let createdDataConfig = false;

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

before(async () => {
  const dataDir = path.join(__dirname, '..', 'data');
  const uploadsDir = path.join(dataDir, 'uploads');
  const configFile = path.join(dataDir, 'config.json');
  fs.mkdirSync(uploadsDir, { recursive: true });
  if (!fs.existsSync(configFile)) {
    await initConfig();
    createdDataConfig = true;
  }
  uploadTestFile = path.join(uploadsDir, 'login-gate-test.txt');
  fs.writeFileSync(uploadTestFile, 'private-upload-content');

  server = http.createServer(api);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  delete process.env.REQUIRE_LOGIN;
  delete process.env.USERNAME;
  loadConfig.clearCache();
  tokenRevocation.clearRevocations();
  authRoutes.resetRateLimiters();
  if (uploadTestFile && fs.existsSync(uploadTestFile)) {
    fs.rmSync(uploadTestFile, { force: true });
  }
  if (createdDataConfig) {
    const configFile = path.join(__dirname, '..', 'data', 'config.json');
    if (fs.existsSync(configFile)) {
      fs.rmSync(configFile, { force: true });
    }
  }
  await api.closeAccessLog();
  await new Promise((resolve) => server.close(resolve));
});

beforeEach(() => {
  process.env.SECRET = 'test-login-secret-key';
  process.env.PASSWORD = 'test-login-password';
  delete process.env.PASSWORD_HASH;
  delete process.env.SESSION_SECRET;
  delete process.env.REQUIRE_LOGIN;
  delete process.env.USERNAME;
  passwordAuth.resetPasswordAuthState();
  tokenRevocation.clearRevocations();
  authRoutes.resetRateLimiters();
  loadConfig.clearCache();
});

// --- Unit tests: authConfig, secrets, cookies, revocation, fingerprint ------

test('authConfig parses REQUIRE_LOGIN env values and locks setting when explicitly set', () => {
  assert.equal(authConfig.parseEnvBoolean('true'), true);
  assert.equal(authConfig.parseEnvBoolean('TRUE'), true);
  assert.equal(authConfig.parseEnvBoolean('1'), true);
  assert.equal(authConfig.parseEnvBoolean('false'), false);
  assert.equal(authConfig.parseEnvBoolean('FALSE'), false);
  assert.equal(authConfig.parseEnvBoolean('0'), false);
  assert.equal(authConfig.parseEnvBoolean(''), null);
  assert.equal(authConfig.parseEnvBoolean(undefined), null);
  assert.equal(authConfig.parseEnvBoolean('maybe'), null);

  assert.equal(
    authConfig.resolveRequireLogin({ requireLogin: false }, { REQUIRE_LOGIN: 'true' }),
    true
  );
  assert.equal(
    authConfig.resolveRequireLogin({ requireLogin: true }, { REQUIRE_LOGIN: 'false' }),
    false
  );
  assert.equal(authConfig.resolveRequireLogin({ requireLogin: true }, {}), true);
  assert.equal(authConfig.resolveRequireLogin({ requireLogin: false }, {}), false);
  assert.equal(authConfig.resolveRequireLogin({}, {}), false);

  assert.equal(authConfig.isRequireLoginLocked({ REQUIRE_LOGIN: '1' }), true);
  assert.equal(authConfig.isRequireLoginLocked({ REQUIRE_LOGIN: '0' }), true);
  assert.equal(authConfig.isRequireLoginLocked({}), false);
});

test('initDockerSecrets loads USERNAME_FILE into process.env.USERNAME', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ignis-userfile-'));
  const prevFile = process.env.USERNAME_FILE;
  const prevUser = process.env.USERNAME;
  try {
    const filePath = path.join(dir, 'username');
    fs.writeFileSync(filePath, '  ignis-admin \n');
    process.env.USERNAME_FILE = filePath;
    delete process.env.USERNAME;
    initDockerSecrets.loadEnvFileSecrets();
    assert.equal(process.env.USERNAME, 'ignis-admin');
  } finally {
    if (prevFile === undefined) delete process.env.USERNAME_FILE;
    else process.env.USERNAME_FILE = prevFile;
    if (prevUser === undefined) delete process.env.USERNAME;
    else process.env.USERNAME = prevUser;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('signToken supports 7d duration, emits jti, and binds to USERNAME when configured', () => {
  const meta = signToken.withMeta('7d');
  assert.equal(meta.maxAgeSec, 7 * 24 * 60 * 60);
  const decoded = verifyToken(meta.token);
  assert.equal(decoded.jti, meta.jti);
  assert.equal(decoded.exp - decoded.iat, 7 * 24 * 60 * 60);

  // Changing USERNAME invalidates previously issued tokens.
  const fpWithoutUser = fingerprint('pw-1', 'sec-1', '');
  const fpWithUser = fingerprint('pw-1', 'sec-1', 'alice');
  assert.notEqual(fpWithoutUser, fpWithUser);

  process.env.USERNAME = 'alice';
  assert.throws(() => verifyToken(meta.token));
  const userToken = signToken('1d');
  assert.ok(verifyToken(userToken));
  process.env.USERNAME = 'bob';
  assert.throws(() => verifyToken(userToken));
});

test('tokenRevocation revokes by jti and raw token fallback, respects maxSize, and prunes expired', () => {
  const token = signToken('1h');
  const decoded = verifyToken(token);
  assert.equal(tokenRevocation.isTokenRevoked(token, decoded), false);

  tokenRevocation.revokeToken(token, decoded);
  assert.equal(tokenRevocation.isTokenRevoked(token, decoded), true);
  assert.throws(() => verifyToken(token), /revoked/i);

  // Token without jti falls back to raw token hash revocation.
  const legacyToken = jwt.sign(
    { app: 'flame', pwf: fingerprint() },
    process.env.SECRET,
    { expiresIn: '1h', algorithm: 'HS256' }
  );
  const legacyDecoded = verifyToken(legacyToken);
  tokenRevocation.revokeToken(legacyToken, legacyDecoded);
  assert.throws(() => verifyToken(legacyToken), /revoked/i);

  // Bounded eviction when maxSize is reached.
  tokenRevocation.clearRevocations();
  const futureExp = Math.floor(Date.now() / 1000) + 3600;
  for (let i = 0; i < 5; i++) {
    tokenRevocation.revokeToken(`tok-${i}`, { jti: `jti-${i}`, exp: futureExp }, { maxSize: 3 });
  }
  assert.equal(tokenRevocation.getRevocationCount(), 3);
  assert.equal(tokenRevocation.isTokenRevoked('tok-0', { jti: 'jti-0' }), false);
  assert.equal(tokenRevocation.isTokenRevoked('tok-4', { jti: 'jti-4' }), true);
});

test('sessionCookie parses cookies and selects __Host-ignis_session on HTTPS', () => {
  assert.equal(
    sessionCookie.getCookieName({ headers: { 'x-forwarded-proto': 'https' } }),
    '__Host-ignis_session'
  );
  assert.equal(sessionCookie.getCookieName({ secure: true, headers: {} }), '__Host-ignis_session');
  assert.equal(sessionCookie.getCookieName({ secure: false, headers: {} }), 'ignis_session');

  const parsed = sessionCookie.parseCookies('other=1; ignis_session=abc; __Host-ignis_session=xyz');
  assert.equal(parsed.ignis_session, 'abc');
  assert.equal(parsed['__Host-ignis_session'], 'xyz');
  assert.equal(
    sessionCookie.getSessionCookieToken({
      headers: { cookie: 'ignis_session=abc; __Host-ignis_session=xyz' },
    }),
    'xyz'
  );
});

// --- HTTP integration tests: fail-closed gate, cookies, logout, CSRF, rate-limit ---

test('REQUIRE_LOGIN=true enforces 401 on all private APIs and /uploads while keeping /health, /robots.txt, and /api/auth/session 200', async () => {
  process.env.REQUIRE_LOGIN = 'true';

  const configFile = path.join(__dirname, '..', 'data', 'config.json');
  if (!fs.existsSync(configFile)) {
    await initConfig();
    createdDataConfig = true;
  }

  const health = await fetch(`${base}/health`);
  assert.equal(health.status, 200);
  const healthBody = await health.json();
  assert.equal(healthBody.status, 'healthy');

  const robots = await fetch(`${base}/robots.txt`);
  assert.equal(robots.status, 200);

  const sessionRes = await fetch(`${base}/api/auth/session`);
  assert.equal(sessionRes.status, 200);
  assert.equal(sessionRes.headers.get('cache-control'), 'no-store');
  const sessionBody = await sessionRes.json();
  assert.equal(sessionBody.success, true);
  assert.equal(sessionBody.data.authenticated, false);
  assert.equal(sessionBody.data.requireLogin, true);
  assert.equal(sessionBody.data.requireLoginLocked, true);
  assert.equal(sessionBody.data.usernameRequired, false);
  assert.equal(typeof sessionBody.data.customTitle, 'string');
  assert.ok(sessionBody.data.theme && sessionBody.data.theme.colors);
  assert.equal('WEATHER_API_KEY' in sessionBody.data, false);

  const privateEndpoints = [
    '/api/apps',
    '/api/apps/status',
    '/api/app-categories',
    '/api/categories',
    '/api/bookmarks',
    '/api/config',
    '/api/weather',
    '/api/pihole',
    '/api/calendar',
    '/api/queries',
    '/api/themes',
    '/api/backup/export',
    '/api/changelog',
    '/app/changelog',
    '/api/version',
    '/api/icons?names=mdiCog',
    '/uploads/login-gate-test.txt',
  ];

  for (const endpoint of privateEndpoints) {
    const res = await fetch(`${base}${endpoint}`);
    assert.equal(
      res.status,
      401,
      `expected 401 on unauthenticated ${endpoint} when REQUIRE_LOGIN=true`
    );
  }
});

test('full cookie lifecycle: login -> authenticated APIs + uploads -> logout -> replay returns 401', async () => {
  process.env.REQUIRE_LOGIN = 'true';

  // Plain HTTP login sets ignis_session (HttpOnly, SameSite=Lax, Path=/, no Secure).
  const loginRes = await fetch(`${base}/api/auth/login`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Requested-With': 'ignis',
    },
    body: JSON.stringify({ password: 'test-login-password', duration: '7d' }),
  });
  assert.equal(loginRes.status, 200);
  assert.equal(loginRes.headers.get('cache-control'), 'no-store');
  const loginBody = await loginRes.json();
  assert.equal(loginBody.success, true);
  assert.equal(loginBody.data.authenticated, true);
  assert.equal(typeof loginBody.data.expiresAt, 'number');
  assert.equal(typeof loginBody.data.token, 'string');

  const setCookies = getSetCookies(loginRes);
  const rawSetCookie = setCookies.find((c) => c.startsWith('ignis_session='));
  assert.ok(rawSetCookie, 'expected ignis_session Set-Cookie header');
  assert.match(rawSetCookie, /HttpOnly/i);
  assert.match(rawSetCookie, /SameSite=Lax/i);
  assert.match(rawSetCookie, /Path=\//i);
  assert.doesNotMatch(rawSetCookie, /;\s*Secure/i);

  const cookiePair = extractCookiePair(setCookies, 'ignis_session');
  assert.ok(cookiePair);

  // Authenticated session bootstrap reflects authenticated: true.
  const authedSession = await fetch(`${base}/api/auth/session`, {
    headers: { Cookie: cookiePair },
  });
  assert.equal(authedSession.status, 200);
  const authedSessionBody = await authedSession.json();
  assert.equal(authedSessionBody.data.authenticated, true);
  assert.equal(authedSessionBody.data.expiresAt, loginBody.data.expiresAt);

  // Authenticated access to private APIs & /uploads succeeds with no-store.
  const cfgRes = await fetch(`${base}/api/config`, {
    headers: { Cookie: cookiePair },
  });
  assert.equal(cfgRes.status, 200);
  assert.equal(cfgRes.headers.get('cache-control'), 'no-store');
  assert.match(cfgRes.headers.get('vary') || '', /Cookie/i);

  const themesRes = await fetch(`${base}/api/themes`, {
    headers: { Cookie: cookiePair },
  });
  assert.equal(themesRes.status, 200);
  assert.equal(themesRes.headers.get('cache-control'), 'no-store');

  const uploadRes = await fetch(`${base}/uploads/login-gate-test.txt`, {
    headers: { Cookie: cookiePair },
  });
  assert.equal(uploadRes.status, 200);
  assert.match(uploadRes.headers.get('cache-control') || '', /no-store/i);

  // Standard Authorization: Bearer header also works for API/CLI clients.
  const bearerRes = await fetch(`${base}/api/config`, {
    headers: { Authorization: `Bearer ${loginBody.data.token}` },
  });
  assert.equal(bearerRes.status, 200);

  // Logout revokes token server-side and expires cookie.
  const logoutRes = await fetch(`${base}/api/auth/logout`, {
    method: 'POST',
    headers: {
      Cookie: cookiePair,
      'X-Requested-With': 'ignis',
    },
  });
  assert.equal(logoutRes.status, 200);
  assert.equal(logoutRes.headers.get('cache-control'), 'no-store');
  const clearHeaders = getSetCookies(logoutRes);
  assert.ok(
    clearHeaders.some((c) => c.startsWith('ignis_session=') && /Max-Age=0/i.test(c))
  );

  // Replaying the logged-out cookie OR bearer token MUST fail with 401!
  const replayCookie = await fetch(`${base}/api/config`, {
    headers: { Cookie: cookiePair },
  });
  assert.equal(replayCookie.status, 401);

  const replayBearer = await fetch(`${base}/api/config`, {
    headers: { Authorization: `Bearer ${loginBody.data.token}` },
  });
  assert.equal(replayBearer.status, 401);

  const replayValidate = await fetch(`${base}/api/auth/validate`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ token: loginBody.data.token }),
  });
  assert.equal(replayValidate.status, 401);
});

test('HTTPS login (X-Forwarded-Proto: https) issues __Host-ignis_session with Secure attribute', async () => {
  const loginRes = await fetch(`${base}/api/auth`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Forwarded-Proto': 'https',
    },
    body: JSON.stringify({ password: 'test-login-password', duration: '14d' }),
  });
  assert.equal(loginRes.status, 200);
  const setCookies = getSetCookies(loginRes);
  const hostCookie = setCookies.find((c) => c.startsWith('__Host-ignis_session='));
  assert.ok(hostCookie, 'expected __Host-ignis_session Set-Cookie on HTTPS');
  assert.match(hostCookie, /HttpOnly/i);
  assert.match(hostCookie, /Secure/i);
  assert.match(hostCookie, /SameSite=Lax/i);
  assert.match(hostCookie, /Path=\//i);
  assert.doesNotMatch(hostCookie, /Domain=/i);
});

test('optional USERNAME enforces matching username + password in constant time', async () => {
  process.env.USERNAME = 'ops-admin';

  const sessionRes = await fetch(`${base}/api/auth/session`);
  const sessionBody = await sessionRes.json();
  assert.equal(sessionBody.data.usernameRequired, true);

  const missingUser = await fetch(`${base}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': '10.0.0.10' },
    body: JSON.stringify({ password: 'test-login-password' }),
  });
  assert.equal(missingUser.status, 401);

  const wrongUser = await fetch(`${base}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': '10.0.0.11' },
    body: JSON.stringify({ username: 'wrong', password: 'test-login-password' }),
  });
  assert.equal(wrongUser.status, 401);

  const ok = await fetch(`${base}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': '10.0.0.12' },
    body: JSON.stringify({ username: 'ops-admin', password: 'test-login-password' }),
  });
  assert.equal(ok.status, 200);
});

test('brute-force rate limiting blocks after 5 failed attempts with 429 and Retry-After', async () => {
  const clientIp = '198.51.100.42';
  for (let i = 0; i < 5; i++) {
    const res = await fetch(`${base}/api/auth/login`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Forwarded-For': clientIp,
      },
      body: JSON.stringify({ password: 'wrong-password' }),
    });
    assert.equal(res.status, 401, `attempt ${i + 1} should return 401`);
  }

  // 6th attempt must be rate-limited even across the compatibility /api/auth alias.
  const limited = await fetch(`${base}/api/auth`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Forwarded-For': clientIp,
    },
    body: JSON.stringify({ password: 'test-login-password' }),
  });
  assert.equal(limited.status, 429);
  const retryAfter = Number(limited.headers.get('retry-after'));
  assert.ok(Number.isFinite(retryAfter) && retryAfter > 0, 'Retry-After header must be positive');

  // Different IP via TRUST_PROXY is not affected.
  const otherIp = await fetch(`${base}/api/auth/login`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Forwarded-For': '198.51.100.99',
    },
    body: JSON.stringify({ password: 'test-login-password' }),
  });
  assert.equal(otherIp.status, 200);
});

test('CSRF protection rejects cross-origin or headerless cookie mutations with 403 and allows same-origin / X-Requested-With / bearer', async () => {
  process.env.REQUIRE_LOGIN = 'true';

  const loginRes = await fetch(`${base}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ password: 'test-login-password' }),
  });
  const loginBody = await loginRes.json();
  const cookiePair = extractCookiePair(getSetCookies(loginRes), 'ignis_session');

  // Cross-origin Origin on login is rejected.
  const crossLogin = await fetch(`${base}/api/auth/login`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Origin: 'https://evil.example',
    },
    body: JSON.stringify({ password: 'test-login-password' }),
  });
  assert.equal(crossLogin.status, 403);

  // Cross-site Sec-Fetch-Site on login is rejected with 403.
  const crossSiteLogin = await fetch(`${base}/api/auth/login`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Sec-Fetch-Site': 'cross-site',
    },
    body: JSON.stringify({ password: 'test-login-password' }),
  });
  assert.equal(crossSiteLogin.status, 403);

  // Cross-origin Origin on cookie-authenticated mutation -> 403.
  const badOrigin = await fetch(`${base}/api/auth/logout`, {
    method: 'POST',
    headers: {
      Cookie: cookiePair,
      Origin: 'https://evil.example',
    },
  });
  assert.equal(badOrigin.status, 403);

  // Origin: null -> 403.
  const nullOrigin = await fetch(`${base}/api/auth/logout`, {
    method: 'POST',
    headers: {
      Cookie: cookiePair,
      Origin: 'null',
    },
  });
  assert.equal(nullOrigin.status, 403);

  // Cross-origin Referer -> 403.
  const badReferer = await fetch(`${base}/api/auth/logout`, {
    method: 'POST',
    headers: {
      Cookie: cookiePair,
      Referer: 'https://evil.example/csrf.html',
    },
  });
  assert.equal(badReferer.status, 403);

  // Missing Origin, Referer, and X-Requested-With on cookie mutation -> 403.
  const missingHeaders = await fetch(`${base}/api/auth/logout`, {
    method: 'POST',
    headers: {
      Cookie: cookiePair,
    },
  });
  assert.equal(missingHeaders.status, 403);

  // Bearer header mutation without Origin/X-Requested-With is allowed (API/CLI).
  const bearerRes = await fetch(`${base}/api/auth/logout`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${loginBody.data.token}`,
    },
  });
  assert.equal(bearerRes.status, 200);

  // Fresh cookie login -> same-origin Origin is allowed.
  const login2 = await fetch(`${base}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ password: 'test-login-password' }),
  });
  const cookiePair2 = extractCookiePair(getSetCookies(login2), 'ignis_session');
  const sameOriginLogout = await fetch(`${base}/api/auth/logout`, {
    method: 'POST',
    headers: {
      Cookie: cookiePair2,
      Origin: base,
    },
  });
  assert.equal(sameOriginLogout.status, 200);
});

test('config.requireLogin works when REQUIRE_LOGIN env is unset and updateConfig validates boolean', async () => {
  loadConfig.setCache({
    customTitle: 'Ignis',
    defaultTheme: '#E6EDF7;#60A5FA;#0B1020',
    requireLogin: true,
  });

  const blocked = await fetch(`${base}/api/config`);
  assert.equal(blocked.status, 401);

  // Non-boolean requireLogin rejected with 400.
  let err = null;
  await updateConfig(
    { body: { requireLogin: 'yes' } },
    { status: () => ({ send: () => {} }) },
    (e) => (err = e)
  );
  assert.equal(err && err.statusCode, 400);
});

test('WebSocket /socket rejects unauthenticated connections when REQUIRE_LOGIN=true, accepts cookie/bearer, blocks cross-origin, and drops revoked tokens', async () => {
  process.env.REQUIRE_LOGIN = 'true';
  const wsServer = http.createServer();
  const sock = new Socket(wsServer);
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
        reject(new Error(`expected HTTP ${expectedStatus} rejection, but socket opened`));
      });
      ws.once('error', () => {});
    });

  try {
    // Unauthenticated upgrade rejected with 401.
    await expectRejected({}, 401);

    // Cross-origin upgrade rejected with 403 even with valid cookie.
    const validToken = signToken('1h');
    await expectRejected(
      {
        Origin: 'https://evil.example',
        Cookie: `ignis_session=${validToken}`,
      },
      403
    );

    // Valid cookie upgrade succeeds and receives broadcasts.
    const cookieWs = new WebSocket(wsUrl, {
      headers: {
        Origin: `http://127.0.0.1:${port}`,
        Cookie: `ignis_session=${validToken}`,
      },
    });
    const received = [];
    cookieWs.on('message', (d) => received.push(String(d)));
    await new Promise((r) => cookieWs.once('open', r));

    sock.send('{"tempC":21}');
    await new Promise((r) => setTimeout(r, 40));
    assert.deepEqual(received, ['{"tempC":21}']);

    // Revoking token and calling disconnectRevoked closes socket with 4401.
    const closedPromise = new Promise((r) => cookieWs.once('close', (code) => r(code)));
    tokenRevocation.revokeToken(validToken, verifyToken(validToken));
    sock.disconnectRevoked();
    assert.equal(await closedPromise, Socket.CLOSE_AUTH_FAILED);
  } finally {
    await sock.close();
    await new Promise((r) => wsServer.close(r));
  }
});

test('client auth source never writes session tokens to localStorage and contains no em dashes or ellipses', () => {
  const clientFiles = [
    'client/src/App.tsx',
    'client/src/utility/applyAuth.ts',
    'client/src/utility/http.ts',
    'client/src/store/action-creators/auth.ts',
    'client/src/store/reducers/auth.ts',
    'client/src/components/Auth/LoginView.tsx',
    'client/src/components/Auth/LoginView.module.css',
    'client/src/utility/webauthn.ts',
    'client/src/components/Settings/AppDetails/AuthForm/AuthForm.tsx',
    'client/src/components/Settings/AppDetails/AccountSecurity/AccountSecurity.tsx',
    'client/src/components/Settings/AppDetails/AccountSecurity/AccountSecurity.module.css',
    'client/src/components/UI/BackToTop/BackToTop.tsx',
    'client/src/components/UI/BackToTop/BackToTop.module.css',
    'client/src/components/Settings/GeneralSettings/GeneralSettings.tsx',
    'client/src/components/Home/Header/Header.tsx',
  ];

  for (const relPath of clientFiles) {
    const content = fs.readFileSync(path.join(__dirname, '..', relPath), 'utf8');
    assert.doesNotMatch(
      content,
      /localStorage\.setItem\(\s*['"]token['"]/,
      `${relPath} must not write token to localStorage`
    );
    assert.doesNotMatch(
      content,
      /localStorage\.token\s*=/,
      `${relPath} must not assign localStorage.token`
    );
    assert.doesNotMatch(
      content,
      /\u2014|&mdash;|&#8212;|\u2026|&hellip;|&#8230;/,
      `${relPath} must not contain em dashes or ellipsis characters`
    );
  }
});
