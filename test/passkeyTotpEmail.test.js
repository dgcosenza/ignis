'use strict';

const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { Sequelize } = require('sequelize');
const OTPAuth = require('otpauth');
const { encodeCBOR: cborEncode } = require('@levischuck/tiny-cbor');

process.env.SECRET = 'test-passkey-totp-secret-key';
process.env.PASSWORD = 'test-passkey-totp-password';
process.env.ACCESS_LOG = 'off';
process.env.TRUST_PROXY = '1';
delete process.env.REQUIRE_LOGIN;
delete process.env.USERNAME;
delete process.env.LOGIN_EMAIL;
delete process.env.IGNIS_EMAIL;
delete process.env.IGNIS_WEBAUTHN_RP_ID;
delete process.env.IGNIS_WEBAUTHN_ORIGIN;

const api = require('../api');
const authRoutes = require('../routes/auth');
const migration13 = require('../db/migrations/13_passkey_totp_email');
const webauthnOrigin = require('../utils/webauthnOrigin');
const securityStore = require('../utils/authSecurityStore');
const tokenRevocation = require('../utils/tokenRevocation');
const passwordAuth = require('../utils/passwordAuth');
const argon2id = require('../utils/argon2id');
const loadConfig = require('../utils/loadConfig');

let server;
let base;
let tmpDir;
let sequelize;
let testPasswordHash;

const getSetCookies = (res) => {
  if (typeof res.headers.getSetCookie === 'function') {
    return res.headers.getSetCookie();
  }
  const single = res.headers.get('set-cookie');
  return single ? [single] : [];
};

const extractCookieHeader = (res) => {
  const cookies = getSetCookies(res);
  for (const c of cookies) {
    const first = c.split(';')[0];
    if (
      first.startsWith('__Host-ignis_session=') ||
      first.startsWith('ignis_session=')
    ) {
      return first;
    }
  }
  return '';
};

const buildEs256CoseKey = (publicKeyObject) => {
  const jwk = publicKeyObject.export({ format: 'jwk' });
  const x = Buffer.from(jwk.x, 'base64url');
  const y = Buffer.from(jwk.y, 'base64url');
  const coseMap = new Map([
    [1, 2], // kty: EC2
    [3, -7], // alg: ES256
    [-1, 1], // crv: P-256
    [-2, new Uint8Array(x)],
    [-3, new Uint8Array(y)],
  ]);
  return Buffer.from(cborEncode(coseMap));
};

const createSignedAssertion = ({
  privateKey,
  credentialId,
  challenge,
  rpId,
  origin,
  signCount = 1,
  flags = 0x01, // UP=1, UV=0 (tests userVerification: preferred -> requireUserVerification: false)
}) => {
  const clientDataObj = {
    type: 'webauthn.get',
    challenge,
    origin,
    crossOrigin: false,
  };
  const clientDataJSON = Buffer.from(JSON.stringify(clientDataObj), 'utf8');
  const clientDataHash = crypto.createHash('sha256').update(clientDataJSON).digest();

  const rpIdHash = crypto.createHash('sha256').update(rpId).digest();
  const flagsBuf = Buffer.from([flags]);
  const counterBuf = Buffer.alloc(4);
  counterBuf.writeUInt32BE(signCount, 0);
  const authenticatorData = Buffer.concat([rpIdHash, flagsBuf, counterBuf]);

  const signedBytes = Buffer.concat([authenticatorData, clientDataHash]);
  const signature = crypto.sign('sha256', signedBytes, privateKey);

  return {
    id: credentialId,
    rawId: credentialId,
    type: 'public-key',
    response: {
      clientDataJSON: clientDataJSON.toString('base64url'),
      authenticatorData: authenticatorData.toString('base64url'),
      signature: signature.toString('base64url'),
    },
    clientExtensionResults: {},
  };
};

before(async () => {
  testPasswordHash = await argon2id.hashArgon2id('test-passkey-totp-password', {
    memory: argon2id.MIN_MEMORY,
    passes: argon2id.MIN_PASSES,
    parallelism: argon2id.MIN_PARALLELISM,
  });

  tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ignis-sec-test-'));
  sequelize = new Sequelize({
    dialect: 'sqlite',
    storage: path.join(tmpDir, 'db.sqlite'),
    logging: false,
  });
  await migration13.up(sequelize.getQueryInterface());
  await securityStore.initSecurityStore(sequelize);

  server = http.createServer(api);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  delete process.env.REQUIRE_LOGIN;
  delete process.env.USERNAME;
  delete process.env.LOGIN_EMAIL;
  delete process.env.IGNIS_EMAIL;
  delete process.env.IGNIS_WEBAUTHN_RP_ID;
  delete process.env.IGNIS_WEBAUTHN_ORIGIN;
  delete process.env.AUTH_TITLE;
  delete process.env.LOGIN_TITLE;
  delete process.env.AUTH_SUBTITLE;
  delete process.env.LOGIN_SUBTITLE;

  securityStore.detachSecurityStore();
  securityStore.resetMemorySecurityStore();
  tokenRevocation.clearRevocations();
  authRoutes.resetRateLimiters();
  passwordAuth.resetPasswordAuthState();
  loadConfig.clearCache();

  if (sequelize) {
    await sequelize.close();
  }
  if (tmpDir && fs.existsSync(tmpDir)) {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
  await api.closeAccessLog();
  await new Promise((resolve) => server.close(resolve));
});

beforeEach(async () => {
  process.env.SECRET = 'test-passkey-totp-secret-key';
  process.env.PASSWORD_HASH = testPasswordHash;
  delete process.env.PASSWORD;
  delete process.env.SESSION_SECRET;
  delete process.env.REQUIRE_LOGIN;
  delete process.env.USERNAME;
  delete process.env.LOGIN_EMAIL;
  delete process.env.IGNIS_EMAIL;
  delete process.env.IGNIS_WEBAUTHN_RP_ID;
  delete process.env.IGNIS_WEBAUTHN_ORIGIN;
  delete process.env.AUTH_TITLE;
  delete process.env.LOGIN_TITLE;
  delete process.env.AUTH_SUBTITLE;
  delete process.env.LOGIN_SUBTITLE;

  passwordAuth.resetPasswordAuthState();
  tokenRevocation.clearRevocations();
  authRoutes.resetRateLimiters();
  loadConfig.setCache({
    customTitle: 'Ignis',
    defaultTheme: 'ignis-midnight',
    requireLogin: false,
  });

  await sequelize.query('DELETE FROM webauthn_challenges');
  await sequelize.query('DELETE FROM webauthn_credentials');
  await sequelize.query('DELETE FROM auth_mfa_pending');
  await sequelize.query('DELETE FROM auth_profile');
  await securityStore.initSecurityStore(sequelize);
});

const loginWithPassword = async ({
  identifier,
  password = 'test-passkey-totp-password',
  duration = '7d',
  headers = {},
} = {}) => {
  return fetch(`${base}/api/auth/login`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Requested-With': 'ignis',
      ...headers,
    },
    body: JSON.stringify({
      ...(identifier !== undefined ? { identifier } : {}),
      password,
      duration,
    }),
  });
};

test('migration 13_passkey_totp_email up and down are fully idempotent', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ignis-mig13-'));
  const seq = new Sequelize({
    dialect: 'sqlite',
    storage: path.join(dir, 'mig13.sqlite'),
    logging: false,
  });
  try {
    const qi = seq.getQueryInterface();
    await migration13.up(qi);
    await migration13.up(qi);

    const tables = (await qi.showAllTables()).map((t) =>
      typeof t === 'string' ? t : t.tableName
    );
    assert.ok(tables.includes('auth_profile'));
    assert.ok(tables.includes('webauthn_credentials'));
    assert.ok(tables.includes('webauthn_challenges'));
    assert.ok(tables.includes('auth_mfa_pending'));

    await migration13.down(qi);
    await migration13.down(qi);

    const afterTables = (await qi.showAllTables()).map((t) =>
      typeof t === 'string' ? t : t.tableName
    );
    assert.equal(afterTables.includes('auth_profile'), false);
    assert.equal(afterTables.includes('webauthn_credentials'), false);
    assert.equal(afterTables.includes('webauthn_challenges'), false);
    assert.equal(afterTables.includes('auth_mfa_pending'), false);
  } finally {
    await seq.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('webauthnOrigin derives RP ID and origin safely from Host, trusted X-Forwarded-Host, and optional env', () => {
  // Direct HTTPS domain via Host
  const ctx1 = webauthnOrigin.resolveWebAuthnContext(
    { headers: { host: 'dash.example.com' }, app: { get: () => false } },
    {}
  );
  assert.equal(ctx1.rpId, 'dash.example.com');
  assert.equal(ctx1.origin, 'https://dash.example.com');

  // Spoofed X-Forwarded-Host is ignored when trust proxy is off
  const ctxSpoof = webauthnOrigin.resolveWebAuthnContext(
    {
      headers: {
        host: 'dash.example.com',
        'x-forwarded-host': 'evil.example.org',
      },
      app: { get: () => false },
    },
    {}
  );
  assert.equal(ctxSpoof.rpId, 'dash.example.com');

  // X-Forwarded-Host is honored when trust proxy is enabled
  const ctxTrusted = webauthnOrigin.resolveWebAuthnContext(
    {
      headers: {
        host: '127.0.0.1:5005',
        'x-forwarded-host': 'portal.example.org',
        'x-forwarded-proto': 'https',
      },
      app: { get: () => 1 },
    },
    {}
  );
  assert.equal(ctxTrusted.rpId, 'portal.example.org');
  assert.equal(ctxTrusted.origin, 'https://portal.example.org');

  // Env override IGNIS_WEBAUTHN_RP_ID validates suffix match
  const ctxEnv = webauthnOrigin.resolveWebAuthnContext(
    {
      headers: { host: 'ignis.example.org' },
      app: { get: () => false },
    },
    { IGNIS_WEBAUTHN_RP_ID: 'example.org' }
  );
  assert.equal(ctxEnv.rpId, 'example.org');
  assert.equal(ctxEnv.origin, 'https://ignis.example.org');

  assert.throws(
    () =>
      webauthnOrigin.resolveWebAuthnContext(
        {
          headers: { host: 'other.invalid' },
          app: { get: () => false },
        },
        { IGNIS_WEBAUTHN_RP_ID: 'example.org' }
      ),
    /does not match/i
  );

  // Localhost HTTP development context
  const ctxLocal = webauthnOrigin.resolveWebAuthnContext(
    {
      headers: { host: 'localhost:5005' },
      secure: false,
      app: { get: () => false },
    },
    {}
  );
  assert.equal(ctxLocal.rpId, 'localhost');
  assert.equal(ctxLocal.origin, 'http://localhost:5005');
});

test('username OR email login works with LOGIN_EMAIL env and editable DB email alias', async () => {
  process.env.USERNAME = 'ops-admin';
  process.env.LOGIN_EMAIL = 'Ops.Admin@Example.com';

  // Username works
  const byUser = await loginWithPassword({ identifier: 'ops-admin', duration: '1d' });
  assert.equal(byUser.status, 200);
  const cookie = extractCookieHeader(byUser);
  assert.ok(cookie);

  // Case-insensitive env email works
  const byEmail = await loginWithPassword({
    identifier: 'OPS.ADMIN@example.com',
    duration: '14d',
  });
  assert.equal(byEmail.status, 200);

  // Wrong identifier rejected
  const bad = await loginWithPassword({ identifier: 'wrong@example.com' });
  assert.equal(bad.status, 401);

  // Update DB email alias via authenticated security endpoint
  const putRes = await fetch(`${base}/api/auth/security/email`, {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/json',
      'X-Requested-With': 'ignis',
      Cookie: cookie,
    },
    body: JSON.stringify({ email: 'NewAlias@Example.net' }),
  });
  assert.equal(putRes.status, 200);
  const putBody = await putRes.json();
  assert.equal(putBody.data.email, 'newalias@example.net');

  // New DB email works (case-insensitive) and username still works
  const byNewEmail = await loginWithPassword({
    identifier: 'newalias@EXAMPLE.net',
  });
  assert.equal(byNewEmail.status, 200);

  const byUserStill = await loginWithPassword({ identifier: 'ops-admin' });
  assert.equal(byUserStill.status, 200);

  // Invalid email rejected with 400
  const invalidEmail = await fetch(`${base}/api/auth/security/email`, {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/json',
      'X-Requested-With': 'ignis',
      Cookie: cookie,
    },
    body: JSON.stringify({ email: 'not-an-email' }),
  });
  assert.equal(invalidEmail.status, 400);
});

test('optional 2FA TOTP full lifecycle: encrypted staging, confirmation, pending_mfa rejection, replay guard, recovery code, 5-attempt lockout, and password-required disable', async () => {
  process.env.REQUIRE_LOGIN = 'true';

  // 1. Default: TOTP disabled -> password login succeeds immediately with 7d default
  const initialLogin = await loginWithPassword({ duration: undefined });
  assert.equal(initialLogin.status, 200);
  const initialCookies = getSetCookies(initialLogin);
  assert.ok(
    initialCookies.some((c) => /Max-Age=604800/i.test(c)),
    'expected default 7d (604800s) Max-Age'
  );
  const adminCookie = extractCookieHeader(initialLogin);

  // 2. Start TOTP setup (staged only; TOTP remains disabled until confirmed)
  const startRes = await fetch(`${base}/api/auth/security/totp/start`, {
    method: 'POST',
    headers: { 'X-Requested-With': 'ignis', Cookie: adminCookie },
  });
  assert.equal(startRes.status, 200);
  const startBody = await startRes.json();
  assert.ok(startBody.data.secret);
  assert.ok(startBody.data.otpauthUri.startsWith('otpauth://totp/'));
  assert.ok(startBody.data.qrSvg.startsWith('<svg'));
  assert.ok(startBody.data.qrDataUri.startsWith('data:image/svg+xml;base64,'));

  // Verify TOTP secret is encrypted at rest in SQLite (no plaintext Base32 stored)
  const [rows] = await sequelize.query('SELECT * FROM auth_profile WHERE id = 1');
  assert.equal(rows[0].totp_enabled, 0);
  assert.equal(rows[0].totp_secret_enc, null);
  assert.ok(rows[0].totp_pending_secret_enc.startsWith('v1:'));
  assert.equal(rows[0].totp_pending_secret_enc.includes(startBody.data.secret), false);

  // Wrong code rejected on confirm
  const badConfirm = await fetch(`${base}/api/auth/security/totp/confirm`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Requested-With': 'ignis',
      Cookie: adminCookie,
    },
    body: JSON.stringify({ code: '000000' }),
  });
  assert.equal(badConfirm.status, 400);

  // Confirm with valid RFC 6238 code (using timestamp 60s in past? No, use current code then advance step for login!)
  const totp = new OTPAuth.TOTP({
    algorithm: 'SHA1',
    digits: 6,
    period: 30,
    secret: OTPAuth.Secret.fromBase32(startBody.data.secret),
  });
  const confirmCode = totp.generate();
  const confirmRes = await fetch(`${base}/api/auth/security/totp/confirm`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Requested-With': 'ignis',
      Cookie: adminCookie,
    },
    body: JSON.stringify({ code: confirmCode }),
  });
  assert.equal(confirmRes.status, 200);
  const confirmBody = await confirmRes.json();
  assert.equal(confirmBody.data.totpEnabled, true);
  assert.equal(confirmBody.data.recoveryCodes.length, 8);
  const recoveryCodes = confirmBody.data.recoveryCodes;

  // 3. Password login now creates pending_mfa session preserving 30d duration
  const mfaLoginRes = await loginWithPassword({ duration: '30d' });
  assert.equal(mfaLoginRes.status, 200);
  const mfaLoginBody = await mfaLoginRes.json();
  assert.equal(mfaLoginBody.data.authenticated, false);
  assert.equal(mfaLoginBody.data.mfaRequired, true);
  const pendingCookie = extractCookieHeader(mfaLoginRes);
  assert.ok(pendingCookie);

  // Pending MFA cookie MUST be rejected on protected & security routes!
  for (const endpoint of [
    '/api/apps',
    '/api/config',
    '/api/auth/security',
    '/api/auth/security/totp/start',
  ]) {
    const blocked = await fetch(`${base}${endpoint}`, {
      method: endpoint.endsWith('/start') ? 'POST' : 'GET',
      headers: {
        'X-Requested-With': 'ignis',
        Cookie: pendingCookie,
      },
    });
    assert.equal(
      blocked.status,
      401,
      `pending_mfa must be rejected on ${endpoint}`
    );
  }

  // Session endpoint reports mfaPending: true, authenticated: false
  const sessRes = await fetch(`${base}/api/auth/session`, {
    headers: { Cookie: pendingCookie },
  });
  const sessBody = await sessRes.json();
  assert.equal(sessBody.data.authenticated, false);
  assert.equal(sessBody.data.mfaPending, true);

  // Replaying the exact same confirmCode in the same 30s step MUST fail (replay guard)
  const replayRes = await fetch(`${base}/api/auth/mfa`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Requested-With': 'ignis',
      Cookie: pendingCookie,
    },
    body: JSON.stringify({ code: confirmCode }),
  });
  assert.equal(replayRes.status, 401);

  // Complete MFA using a single-use recovery code -> promotes with preserved 30d duration!
  const recoverRes = await fetch(`${base}/api/auth/mfa`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Requested-With': 'ignis',
      Cookie: pendingCookie,
    },
    body: JSON.stringify({ code: recoveryCodes[0].toLowerCase() }),
  });
  assert.equal(recoverRes.status, 200);
  const recoverBody = await recoverRes.json();
  assert.equal(recoverBody.data.authenticated, true);
  assert.ok(
    getSetCookies(recoverRes).some((c) => /Max-Age=2592000/i.test(c)),
    'expected preserved 30d (2592000s) Max-Age after MFA promotion'
  );
  const promotedCookie = extractCookieHeader(recoverRes);

  // Pending MFA cookie cannot be replayed after promotion
  const replayPending = await fetch(`${base}/api/auth/mfa`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Requested-With': 'ignis',
      Cookie: pendingCookie,
    },
    body: JSON.stringify({ code: recoveryCodes[1] }),
  });
  assert.equal(replayPending.status, 401);

  // 4. Test 5-attempt lockout on a fresh pending MFA session (and reuse of spent recoveryCodes[0])
  authRoutes.resetRateLimiters();
  const mfaLogin2 = await loginWithPassword({ duration: '1d' });
  const pending2 = extractCookieHeader(mfaLogin2);

  for (let i = 1; i <= 4; i += 1) {
    const attempt = await fetch(`${base}/api/auth/mfa`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Requested-With': 'ignis',
        Cookie: pending2,
      },
      // First attempt proves recoveryCodes[0] cannot be reused
      body: JSON.stringify({ code: i === 1 ? recoveryCodes[0] : '999999' }),
    });
    assert.equal(attempt.status, 401);
  }
  const fifth = await fetch(`${base}/api/auth/mfa`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Requested-With': 'ignis',
      Cookie: pending2,
    },
    body: JSON.stringify({ code: '999999' }),
  });
  assert.equal(fifth.status, 429);
  const fifthBody = await fifth.json();
  assert.equal(fifthBody.lockedOut, true);

  // 5. Disable TOTP requires valid current password
  authRoutes.resetRateLimiters();
  const wrongPwDisable = await fetch(`${base}/api/auth/security/totp/disable`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Requested-With': 'ignis',
      Cookie: promotedCookie,
    },
    body: JSON.stringify({ password: 'wrong-password' }),
  });
  assert.equal(wrongPwDisable.status, 401);

  const okDisable = await fetch(`${base}/api/auth/security/totp/disable`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Requested-With': 'ignis',
      Cookie: promotedCookie,
    },
    body: JSON.stringify({ password: 'test-passkey-totp-password' }),
  });
  assert.equal(okDisable.status, 200);
  const disableBody = await okDisable.json();
  assert.equal(disableBody.data.totpEnabled, false);

  // Password login now immediately returns authenticated: true
  const directLogin = await loginWithPassword({ duration: '7d' });
  assert.equal(directLogin.status, 200);
  const directBody = await directLogin.json();
  assert.equal(directBody.data.authenticated, true);
});

test('WebAuthn passkey login options, HTTP 404 on unknown credential (Signal API), ES256 assertion verification (UV preferred), and CRUD', async () => {
  const hostHeader = 'ignis.example.test';
  const expectedOrigin = `https://${hostHeader}`;

  // 1. Discoverable login options
  const optRes = await fetch(`${base}/api/auth/passkey/login/options`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Forwarded-Host': hostHeader,
      'X-Forwarded-Proto': 'https',
      'X-Requested-With': 'ignis',
    },
    body: JSON.stringify({ duration: '14d' }),
  });
  assert.equal(optRes.status, 200);
  const optBody = await optRes.json();
  assert.equal(optBody.data.rpId, hostHeader);
  assert.equal(optBody.data.options.rpId, hostHeader);
  assert.deepEqual(optBody.data.options.allowCredentials, []);
  assert.equal(optBody.data.options.userVerification, 'preferred');
  assert.ok(optBody.data.challengeId);

  // 2. Unknown credential returns HTTP 404 so browser can invoke signalUnknownCredential
  const unknownRes = await fetch(`${base}/api/auth/passkey/login/verify`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Forwarded-Host': hostHeader,
      'X-Forwarded-Proto': 'https',
      'X-Requested-With': 'ignis',
    },
    body: JSON.stringify({
      challengeId: optBody.data.challengeId,
      credential: {
        id: Buffer.from('unknown-cred-1').toString('base64url'),
        rawId: Buffer.from('unknown-cred-1').toString('base64url'),
        type: 'public-key',
        response: {},
      },
    }),
  });
  assert.equal(unknownRes.status, 404);
  const unknownBody = await unknownRes.json();
  assert.equal(unknownBody.code, 'CREDENTIAL_NOT_FOUND');

  // 3. Register a cryptographic ES256 credential in store & verify real assertion login
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ec', {
    namedCurve: 'P-256',
  });
  const credentialId = crypto.randomBytes(32).toString('base64url');
  const coseKey = buildEs256CoseKey(publicKey);

  await securityStore.createPasskey({
    id: credentialId,
    name: 'Test Security Key',
    publicKey: coseKey.toString('base64url'),
    counter: 0,
    deviceType: 'multiDevice',
    backedUp: true,
    transports: ['internal'],
  });

  // Request fresh challenge for login
  const opt2Res = await fetch(`${base}/api/auth/passkey/login/options`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Forwarded-Host': hostHeader,
      'X-Forwarded-Proto': 'https',
      'X-Requested-With': 'ignis',
    },
    body: JSON.stringify({ duration: '30d' }),
  });
  assert.equal(opt2Res.status, 200);
  const opt2Body = await opt2Res.json();

  // Sign WebAuthn assertion with UP=1, UV=0 to prove requireUserVerification: false honors "preferred"
  const assertion = createSignedAssertion({
    privateKey,
    credentialId,
    challenge: opt2Body.data.options.challenge,
    rpId: hostHeader,
    origin: expectedOrigin,
    signCount: 3,
    flags: 0x01,
  });

  const verifyRes = await fetch(`${base}/api/auth/passkey/login/verify`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Forwarded-Host': hostHeader,
      'X-Forwarded-Proto': 'https',
      'X-Requested-With': 'ignis',
    },
    body: JSON.stringify({
      challengeId: opt2Body.data.challengeId,
      credential: assertion,
      duration: '30d',
    }),
  });
  assert.equal(verifyRes.status, 200);
  const verifyBody = await verifyRes.json();
  assert.equal(verifyBody.data.authenticated, true);
  assert.ok(
    getSetCookies(verifyRes).some((c) => /Max-Age=2592000/i.test(c)),
    'expected 30d (2592000s) Max-Age on passkey login'
  );
  const passkeyCookie = extractCookieHeader(verifyRes);

  // Verify counter & lastUsedAt persisted
  const updatedCred = await securityStore.getPasskeyById(credentialId);
  assert.equal(updatedCred.counter, 3);
  assert.ok(typeof updatedCred.lastUsedAt === 'number');

  // 4. Authenticated security state + registration options + rename + delete
  const secRes = await fetch(`${base}/api/auth/security`, {
    headers: {
      'X-Forwarded-Host': hostHeader,
      'X-Forwarded-Proto': 'https',
      Cookie: passkeyCookie,
    },
  });
  assert.equal(secRes.status, 200);
  const secBody = await secRes.json();
  assert.equal(secBody.data.rpId, hostHeader);
  assert.ok(securityStore.isValidBase64Url(secBody.data.passkeyUserId));
  assert.equal(secBody.data.passkeys.length, 1);

  const regOptRes = await fetch(
    `${base}/api/auth/security/passkeys/register/options`,
    {
      method: 'POST',
      headers: {
        'X-Forwarded-Host': hostHeader,
        'X-Forwarded-Proto': 'https',
        'X-Requested-With': 'ignis',
        Cookie: passkeyCookie,
      },
    }
  );
  assert.equal(regOptRes.status, 200);
  const regOptBody = await regOptRes.json();
  assert.equal(regOptBody.data.rpId, hostHeader);
  assert.equal(regOptBody.data.options.authenticatorSelection.residentKey, 'required');
  assert.equal(regOptBody.data.options.authenticatorSelection.userVerification, 'preferred');
  assert.equal(regOptBody.data.options.excludeCredentials.length, 1);

  // Rename passkey
  const renameRes = await fetch(
    `${base}/api/auth/security/passkeys/${encodeURIComponent(credentialId)}`,
    {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        'X-Forwarded-Host': hostHeader,
        'X-Forwarded-Proto': 'https',
        'X-Requested-With': 'ignis',
        Cookie: passkeyCookie,
      },
      body: JSON.stringify({ name: 'MacBook Touch ID' }),
    }
  );
  assert.equal(renameRes.status, 200);
  const renameBody = await renameRes.json();
  assert.equal(renameBody.data.passkey.name, 'MacBook Touch ID');

  // Delete passkey
  const delRes = await fetch(
    `${base}/api/auth/security/passkeys/${encodeURIComponent(credentialId)}`,
    {
      method: 'DELETE',
      headers: {
        'X-Forwarded-Host': hostHeader,
        'X-Forwarded-Proto': 'https',
        'X-Requested-With': 'ignis',
        Cookie: passkeyCookie,
      },
    }
  );
  assert.equal(delRes.status, 200);
  const delBody = await delRes.json();
  assert.equal(delBody.data.deleted, true);
  assert.equal(delBody.data.passkeys.length, 0);
  assert.equal(delBody.data.rpId, hostHeader);
});

test('AUTH_TITLE, LOGIN_TITLE, and AUTH_SUBTITLE customize login branding with safe defaults', async () => {
  // 1. Safe fallback when unset
  loadConfig.setCache({ customTitle: '', defaultTheme: 'ignis-midnight' });
  const defaultRes = await fetch(`${base}/api/auth/session`);
  assert.equal(defaultRes.status, 200);
  const defaultBody = await defaultRes.json();
  assert.equal(defaultBody.data.authTitle, 'Ignis');
  assert.equal(defaultBody.data.customTitle, 'Ignis');
  assert.equal(defaultBody.data.authSubtitle, 'Self-Hosted Startpage');

  // 2. LOGIN_TITLE alias works when AUTH_TITLE is unset
  process.env.LOGIN_TITLE = '  Ops Portal\t ';
  process.env.LOGIN_SUBTITLE = 'Internal Workspace';
  const aliasRes = await fetch(`${base}/api/auth/session`);
  assert.equal(aliasRes.status, 200);
  const aliasBody = await aliasRes.json();
  assert.equal(aliasBody.data.authTitle, 'Ops Portal');
  assert.equal(aliasBody.data.customTitle, 'Ops Portal');
  assert.equal(aliasBody.data.authSubtitle, 'Internal Workspace');

  // 3. AUTH_TITLE and AUTH_SUBTITLE take precedence over LOGIN_* aliases and strip control chars
  process.env.AUTH_TITLE = 'Custom\nControl\rBrand';
  process.env.AUTH_SUBTITLE = 'Private Self-Hosted Dashboard';
  const customRes = await fetch(`${base}/api/auth/session`);
  assert.equal(customRes.status, 200);
  const customBody = await customRes.json();
  assert.equal(customBody.data.authTitle, 'Custom Control Brand');
  assert.equal(customBody.data.customTitle, 'Custom Control Brand');
  assert.equal(customBody.data.authSubtitle, 'Private Self-Hosted Dashboard');
});
