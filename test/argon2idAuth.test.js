'use strict';

const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { PassThrough } = require('node:stream');
const { execFileSync } = require('node:child_process');
const { Sequelize } = require('sequelize');

process.env.SECRET = 'test-argon2-secret-key';
process.env.ACCESS_LOG = 'off';
process.env.TRUST_PROXY = '1';
delete process.env.PASSWORD;
delete process.env.PASSWORD_HASH;
delete process.env.SESSION_SECRET;
delete process.env.USERNAME;
delete process.env.REQUIRE_LOGIN;

const api = require('../api');
const authRoutes = require('../routes/auth');
const argon2id = require('../utils/argon2id');
const passwordAuth = require('../utils/passwordAuth');
const authRateLimit = require('../utils/authRateLimit');
const tokenRevocation = require('../utils/tokenRevocation');
const initDockerSecrets = require('../utils/init/initDockerSecrets');
const { initializeSecret, getSigningSecret } = require('../utils/secret');
const signToken = require('../utils/signToken');
const verifyToken = require('../utils/verifyToken');
const authMigration = require('../db/migrations/12_auth-hardening');
const { parseCliArgs, readPasswordFromStream } = require('../utils/hashPassword');

let server;
let base;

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
  server = http.createServer(api);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  delete process.env.PASSWORD;
  delete process.env.PASSWORD_HASH;
  delete process.env.SESSION_SECRET;
  delete process.env.USERNAME;
  delete process.env.REQUIRE_LOGIN;
  delete process.env.ARGON2_MAX_CONCURRENCY;
  passwordAuth.resetPasswordAuthState();
  tokenRevocation.detachRevocationStore();
  tokenRevocation.clearRevocations();
  authRateLimit.detachRateLimitStore();
  authRateLimit.clearRateLimits();
  await api.closeAccessLog();
  await new Promise((resolve) => server.close(resolve));
});

beforeEach(() => {
  process.env.SECRET = 'test-argon2-secret-key';
  delete process.env.PASSWORD;
  delete process.env.PASSWORD_HASH;
  delete process.env.SESSION_SECRET;
  delete process.env.USERNAME;
  delete process.env.REQUIRE_LOGIN;
  delete process.env.ARGON2_MAX_CONCURRENCY;
  passwordAuth.resetPasswordAuthState();
  tokenRevocation.detachRevocationStore();
  tokenRevocation.clearRevocations();
  authRateLimit.detachRateLimitStore();
  authRateLimit.clearRateLimits();
});

// --- 1. Native OpenSSL RFC 9106 Argon2id PHC encoding, parsing & verification ---

test('Argon2id PHC encode/verify roundtrip and unique CSPRNG salt per hash', async () => {
  const hash1 = await argon2id.hashArgon2id('correct-horse-battery-staple');
  const hash2 = await argon2id.hashArgon2id('correct-horse-battery-staple');

  assert.match(
    hash1,
    /^\$argon2id\$v=19\$m=65536,t=4,p=1\$[A-Za-z0-9+/]+\$[A-Za-z0-9+/]+$/
  );
  assert.notEqual(hash1, hash2, 'fresh 16-byte CSPRNG salt must make every hash unique');

  const parsed = argon2id.parseArgon2idHash(hash1);
  assert.equal(parsed.algorithm, 'argon2id');
  assert.equal(parsed.version, 19);
  assert.equal(parsed.memory, 65536);
  assert.equal(parsed.passes, 4);
  assert.equal(parsed.parallelism, 1);
  assert.equal(parsed.salt.length, 16);
  assert.equal(parsed.hash.length, 32);

  assert.equal(await argon2id.verifyArgon2id('correct-horse-battery-staple', hash1), true);
  assert.equal(await argon2id.verifyArgon2id('wrong-password', hash1), false);
  assert.equal(await argon2id.verifyArgon2id('', hash1), false);
  assert.equal(await argon2id.verifyArgon2id('x'.repeat(257), hash1), false);

  // Sync helper produces compatible PHC hash verifiable asynchronously.
  const syncHash = argon2id.hashArgon2idSync('sync-test-secret', {
    memory: 8192,
    passes: 1,
    parallelism: 1,
  });
  assert.equal(await argon2id.verifyArgon2id('sync-test-secret', syncHash), true);
  assert.equal(await argon2id.verifyArgon2id('other', syncHash), false);
});

test('Argon2id strict parser rejects tampered, malformed, unsupported, and out-of-bounds PHC hashes', async () => {
  const valid = await argon2id.hashArgon2id('tamper-check', {
    memory: 8192,
    passes: 1,
    parallelism: 1,
  });
  const parts = valid.split('$');
  const validSalt = parts[4];
  const validTag = parts[5];

  // Tampered hash tag fails verification.
  const flippedChar = validTag[0] === 'A' ? 'B' : 'A';
  const tamperedTag = `$argon2id$v=19$m=8192,t=1,p=1$${validSalt}$${flippedChar}${validTag.slice(1)}`;
  assert.equal(await argon2id.verifyArgon2id('tamper-check', tamperedTag), false);

  // Tampered salt fails verification.
  const flippedSaltChar = validSalt[0] === 'A' ? 'B' : 'A';
  const tamperedSalt = `$argon2id$v=19$m=8192,t=1,p=1$${flippedSaltChar}${validSalt.slice(1)}$${validTag}`;
  assert.equal(await argon2id.verifyArgon2id('tamper-check', tamperedSalt), false);

  // Strict parser rejections.
  const badHashes = [
    '',
    null,
    123,
    'not-a-hash',
    // Wrong algorithm (argon2i / argon2d)
    `$argon2i$v=19$m=65536,t=4,p=1$${validSalt}$${validTag}`,
    `$argon2d$v=19$m=65536,t=4,p=1$${validSalt}$${validTag}`,
    // Wrong version
    `$argon2id$v=16$m=65536,t=4,p=1$${validSalt}$${validTag}`,
    // Memory below MIN_MEMORY (8192) or above MAX_MEMORY (262144)
    `$argon2id$v=19$m=4096,t=4,p=1$${validSalt}$${validTag}`,
    `$argon2id$v=19$m=524288,t=4,p=1$${validSalt}$${validTag}`,
    // Passes out of 1..16
    `$argon2id$v=19$m=65536,t=0,p=1$${validSalt}$${validTag}`,
    `$argon2id$v=19$m=65536,t=17,p=1$${validSalt}$${validTag}`,
    // Parallelism out of 1..4
    `$argon2id$v=19$m=65536,t=4,p=0$${validSalt}$${validTag}`,
    `$argon2id$v=19$m=65536,t=4,p=5$${validSalt}$${validTag}`,
    // Padded base64 (PHC requires unpadded)
    `$argon2id$v=19$m=65536,t=4,p=1$${validSalt}==$${validTag}`,
    // Salt too short (<8 bytes) or too long (>64 bytes)
    `$argon2id$v=19$m=65536,t=4,p=1$${argon2id.encodePhcBase64(Buffer.alloc(4, 1))}$${validTag}`,
    `$argon2id$v=19$m=65536,t=4,p=1$${argon2id.encodePhcBase64(Buffer.alloc(65, 1))}$${validTag}`,
    // Tag too short (<16 bytes) or too long (>64 bytes)
    `$argon2id$v=19$m=65536,t=4,p=1$${validSalt}$${argon2id.encodePhcBase64(Buffer.alloc(8, 2))}`,
    `$argon2id$v=19$m=65536,t=4,p=1$${validSalt}$${argon2id.encodePhcBase64(Buffer.alloc(65, 2))}`,
    // Whitespace / extra segment
    `$argon2id$v=19$m=65536,t=4,p=1$${validSalt}$${validTag}$extra`,
    `$argon2id$v=19$m=65536,t=4,p=1$${validSalt}$${validTag}\n`,
  ];

  for (const h of badHashes) {
    assert.equal(argon2id.isValidArgon2idHash(h), false, `should reject ${JSON.stringify(h)}`);
    assert.equal(await argon2id.verifyArgon2id('tamper-check', h), false);
  }

  // Native RFC 9106 Section 5.3 Argon2id known-answer vector check.
  const vec = crypto.argon2Sync('argon2id', {
    message: Buffer.alloc(32, 0x01),
    nonce: Buffer.alloc(16, 0x02),
    secret: Buffer.alloc(8, 0x03),
    associatedData: Buffer.alloc(12, 0x04),
    parallelism: 4,
    tagLength: 32,
    memory: 32,
    passes: 3,
  });
  assert.equal(
    vec.toString('hex'),
    '0d640df58d78766c08c037a34a8b53c9d01ef0452d75b65eb52520e96b01e659'
  );
});

// --- 2. Constant-Time Anti-Timing Oracle (DUMMY_ARGON2ID_HASH) ---

test('verifyPasswordConstantTime runs full Argon2id work on wrong username, empty, and oversized passwords', async () => {
  assert.equal(argon2id.isValidArgon2idHash(argon2id.DUMMY_ARGON2ID_HASH), true);
  const dummyParsed = argon2id.parseArgon2idHash(argon2id.DUMMY_ARGON2ID_HASH);
  assert.equal(dummyParsed.memory, 65536);
  assert.equal(dummyParsed.passes, 4);
  assert.equal(dummyParsed.parallelism, 1);

  const realHash = await argon2id.hashArgon2id('real-admin-pass');

  // Measure real verification vs dummy paths (wrong username, empty, >256 bytes).
  // All must execute full m=65536,t=4,p=1 Argon2id rather than short-circuiting in <1ms.
  const tDummyStart = performance.now();
  const wrongUserOk = await argon2id.verifyPasswordConstantTime('real-admin-pass', realHash, {
    runDummy: true,
  });
  const dummyElapsed = performance.now() - tDummyStart;
  assert.equal(wrongUserOk, false);
  assert.ok(
    dummyElapsed >= 10,
    `expected dummy Argon2id execution to take >=10ms, got ${dummyElapsed.toFixed(1)}ms`
  );

  const tEmptyStart = performance.now();
  const emptyOk = await argon2id.verifyPasswordConstantTime('', realHash);
  const emptyElapsed = performance.now() - tEmptyStart;
  assert.equal(emptyOk, false);
  assert.ok(emptyElapsed >= 10, `expected empty password to run dummy Argon2id, got ${emptyElapsed.toFixed(1)}ms`);

  const tLongStart = performance.now();
  const longOk = await argon2id.verifyPasswordConstantTime('a'.repeat(512), realHash);
  const longElapsed = performance.now() - tLongStart;
  assert.equal(longOk, false);
  assert.ok(longElapsed >= 10, `expected >256 byte password to run dummy Argon2id, got ${longElapsed.toFixed(1)}ms`);

  const validOk = await argon2id.verifyPasswordConstantTime('real-admin-pass', realHash);
  assert.equal(validOk, true);
});

// --- 3. Argon2id Anti-DoS Semaphore & 503 Backpressure ---

test('Argon2id semaphore enforces maxConcurrency, clamps ARGON2_MAX_CONCURRENCY, and returns 503 on queue saturation', async () => {
  assert.equal(argon2id.getArgon2MaxConcurrency({}), 2);
  assert.equal(argon2id.getArgon2MaxConcurrency({ ARGON2_MAX_CONCURRENCY: '0' }), 1);
  assert.equal(argon2id.getArgon2MaxConcurrency({ ARGON2_MAX_CONCURRENCY: '-5' }), 1);
  assert.equal(argon2id.getArgon2MaxConcurrency({ ARGON2_MAX_CONCURRENCY: '4' }), 4);
  assert.equal(argon2id.getArgon2MaxConcurrency({ ARGON2_MAX_CONCURRENCY: '99' }), 8);
  assert.equal(argon2id.getArgon2MaxConcurrency({ ARGON2_MAX_CONCURRENCY: 'invalid' }), 2);

  // Semaphore concurrency cap = 2, maxWaiters = 2:
  // 2 active + 2 queued succeed, 5th fails immediately with Argon2BusyError (503).
  const sem = argon2id.createArgon2Semaphore({ maxConcurrency: 2, maxWaiters: 2, retryAfterSec: 2 });
  let inFlight = 0;
  let peakInFlight = 0;
  const gates = [];

  const task = () =>
    sem.run(async () => {
      inFlight += 1;
      peakInFlight = Math.max(peakInFlight, inFlight);
      await new Promise((resolve) => gates.push(resolve));
      inFlight -= 1;
      return 'done';
    });

  const p1 = task();
  const p2 = task();
  const p3 = task();
  const p4 = task();

  // Wait one tick so p1/p2 enter active and p3/p4 enter queue.
  await new Promise((r) => setImmediate(r));
  assert.deepEqual(sem.getState(), { active: 2, queued: 2, maxConcurrency: 2, maxWaiters: 2 });

  // 5th caller overflows maxWaiters and must immediately reject with Argon2BusyError.
  await assert.rejects(task(), (err) => {
    assert.ok(err instanceof argon2id.Argon2BusyError);
    assert.equal(err.statusCode, 503);
    assert.equal(err.retryAfter, 2);
    return true;
  });

  // Release tasks one by one.
  while (gates.length > 0 || sem.getState().active > 0 || sem.getState().queued > 0) {
    const release = gates.shift();
    if (release) release();
    await new Promise((r) => setImmediate(r));
  }

  assert.deepEqual(await Promise.all([p1, p2, p3, p4]), ['done', 'done', 'done', 'done']);
  assert.equal(peakInFlight, 2);
  assert.deepEqual(sem.getState(), { active: 0, queued: 0, maxConcurrency: 2, maxWaiters: 2 });
});

test('POST /api/auth/login returns HTTP 503 + Retry-After: 2 when Argon2id semaphore is saturated', async () => {
  process.env.ARGON2_MAX_CONCURRENCY = '1';
  process.env.PASSWORD_HASH = await argon2id.hashArgon2id('sem-http-pass');

  // Saturate the default semaphore (1 active + 16 waiters) directly so HTTP login hits backpressure.
  const holdResolvers = [];
  const holdPromises = [];
  for (let i = 0; i < 1 + argon2id.DEFAULT_MAX_WAITERS; i += 1) {
    holdPromises.push(
      argon2id.defaultSemaphore.run(
        () =>
          new Promise((resolve) => {
            holdResolvers.push(resolve);
          })
      )
    );
  }
  await new Promise((r) => setImmediate(r));

  try {
    const busyRes = await fetch(`${base}/api/auth/login`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Forwarded-For': '198.51.100.77',
      },
      body: JSON.stringify({ password: 'sem-http-pass' }),
    });
    assert.equal(busyRes.status, 503);
    assert.equal(busyRes.headers.get('retry-after'), '2');
    assert.equal(busyRes.headers.get('cache-control'), 'no-store');
    const busyBody = await busyRes.json();
    assert.equal(busyBody.success, false);
    assert.equal(busyBody.retryAfter, 2);
  } finally {
    // Drain every held semaphore slot.
    while (
      holdResolvers.length > 0 ||
      argon2id.defaultSemaphore.getState().active > 0 ||
      argon2id.defaultSemaphore.getState().queued > 0
    ) {
      const r = holdResolvers.shift();
      if (r) r();
      await new Promise((res) => setImmediate(res));
    }
    await Promise.all(holdPromises);
  }
});

// --- 4. PASSWORD_HASH / PASSWORD_HASH_FILE, Legacy Startup, SESSION_SECRET & CLI Helper ---

test('PASSWORD_HASH_FILE and SESSION_SECRET_FILE load via initDockerSecrets and drive end-to-end login', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ignis-pwhash-'));
  const prevHashFile = process.env.PASSWORD_HASH_FILE;
  const prevSessionFile = process.env.SESSION_SECRET_FILE;
  try {
    const phcHash = await argon2id.hashArgon2id('ultra-secure-pass');
    const hashFile = path.join(dir, 'password_hash');
    const sessionFile = path.join(dir, 'session_secret');
    fs.writeFileSync(hashFile, `${phcHash}\n`, { mode: 0o600 });
    fs.writeFileSync(sessionFile, 'dedicated-session-signing-secret-123456\n', { mode: 0o600 });

    process.env.PASSWORD_HASH_FILE = hashFile;
    process.env.SESSION_SECRET_FILE = sessionFile;
    process.env.PASSWORD = 'legacy-plaintext-must-be-ignored';
    process.env.USERNAME = 'ops-root';

    initDockerSecrets.loadEnvFileSecrets();
    assert.equal(process.env.PASSWORD_HASH, phcHash);
    assert.equal(process.env.SESSION_SECRET, 'dedicated-session-signing-secret-123456');
    assert.equal(getSigningSecret(), 'dedicated-session-signing-secret-123456');

    const initResult = await passwordAuth.initializePasswordAuth();
    assert.equal(initResult.mode, 'hash');
    assert.equal(process.env.PASSWORD, undefined, 'plaintext PASSWORD must be deleted from env');
    assert.equal(process.env.PASSWORD_HASH, undefined, 'PASSWORD_HASH removed from env after loading');

    // Legacy plaintext password must fail because PASSWORD_HASH took precedence.
    const badRes = await fetch(`${base}/api/auth/login`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Forwarded-For': '198.51.100.20',
      },
      body: JSON.stringify({
        username: 'ops-root',
        password: 'legacy-plaintext-must-be-ignored',
      }),
    });
    assert.equal(badRes.status, 401);

    // Matching password for PASSWORD_HASH succeeds and signs JWT with SESSION_SECRET.
    const okRes = await fetch(`${base}/api/auth/login`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Forwarded-For': '198.51.100.21',
      },
      body: JSON.stringify({
        username: 'ops-root',
        password: 'ultra-secure-pass',
      }),
    });
    assert.equal(okRes.status, 200);
    const body = await okRes.json();
    assert.ok(verifyToken(body.data.token));

    // Rotating SESSION_SECRET invalidates existing token even though SECRET did not change.
    process.env.SESSION_SECRET = 'rotated-session-secret-999';
    assert.throws(() => verifyToken(body.data.token));
  } finally {
    if (prevHashFile === undefined) delete process.env.PASSWORD_HASH_FILE;
    else process.env.PASSWORD_HASH_FILE = prevHashFile;
    if (prevSessionFile === undefined) delete process.env.SESSION_SECRET_FILE;
    else process.env.SESSION_SECRET_FILE = prevSessionFile;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('initializePasswordAuth hashes legacy PASSWORD once with Argon2id, discards plaintext, and rejects invalid PASSWORD_HASH', async () => {
  // Invalid PASSWORD_HASH refuses startup.
  const badEnv = { PASSWORD_HASH: '$argon2i$v=19$m=65536,t=4,p=1$abc$def' };
  await assert.rejects(passwordAuth.initializePasswordAuth(badEnv), /FATAL: PASSWORD_HASH/);

  // Empty env refuses startup.
  await assert.rejects(passwordAuth.initializePasswordAuth({}), /FATAL: Neither PASSWORD_HASH nor PASSWORD/);

  // Legacy PASSWORD is hashed once with Argon2id and deleted from env.
  process.env.PASSWORD = 'legacy-mode-secret';
  const res = await passwordAuth.initializePasswordAuth();
  assert.equal(res.mode, 'legacy');
  assert.equal(process.env.PASSWORD, undefined, 'legacy plaintext must be cleared from process.env');

  const activeHash = await passwordAuth.resolveActivePasswordHash();
  assert.ok(argon2id.isValidArgon2idHash(activeHash));
  assert.equal(await argon2id.verifyArgon2id('legacy-mode-secret', activeHash), true);

  const loginRes = await fetch(`${base}/api/auth/login`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Forwarded-For': '198.51.100.22',
    },
    body: JSON.stringify({ password: 'legacy-mode-secret' }),
  });
  assert.equal(loginRes.status, 200);
});

test('initializeSecret honors SESSION_SECRET without touching data/.secret', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ignis-sesssec-'));
  try {
    delete process.env.SECRET;
    process.env.SESSION_SECRET = 'explicit-session-secret';
    initializeSecret(dir);
    assert.equal(fs.existsSync(path.join(dir, '.secret')), false);
    assert.equal(getSigningSecret(), 'explicit-session-secret');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('utils/hashPassword.js reads password from stdin, outputs valid Argon2id PHC hash, and rejects CLI args', async () => {
  assert.throws(() => parseCliArgs(['my-secret-password']), /never as a CLI argument/i);

  const stream = new PassThrough();
  const pwPromise = readPasswordFromStream(stream);
  stream.end('piped-password\n');
  assert.equal(await pwPromise, 'piped-password');

  const scriptPath = path.join(__dirname, '..', 'utils', 'hashPassword.js');
  const stdout = execFileSync(process.execPath, [scriptPath, '--memory', '8192', '--passes', '1'], {
    input: 'cli-helper-pass\n',
    encoding: 'utf8',
  }).trim();

  assert.ok(argon2id.isValidArgon2idHash(stdout));
  assert.equal(await argon2id.verifyArgon2id('cli-helper-pass', stdout), true);
  assert.equal(await argon2id.verifyArgon2id('wrong', stdout), false);
});

// --- 5. IPv4 + IPv6 /64 Rate-Limit Bucketing & SQLite Persistence Across Restarts ---

test('normalizeRateLimitIp unwraps IPv4-mapped IPv6 and buckets IPv6 addresses to /64 prefix', () => {
  assert.equal(authRateLimit.normalizeRateLimitIp('198.51.100.42'), '198.51.100.42');
  assert.equal(authRateLimit.normalizeRateLimitIp('::ffff:198.51.100.42'), '198.51.100.42');
  assert.equal(authRateLimit.normalizeRateLimitIp('::ffff:c633:642a'), '198.51.100.42');
  assert.equal(authRateLimit.normalizeRateLimitIp('2001:db8:abcd:12::1'), '2001:db8:abcd:12::/64');
  assert.equal(authRateLimit.normalizeRateLimitIp('2001:db8:abcd:12::/64'), '2001:db8:abcd:12::/64');
  assert.equal(
    authRateLimit.normalizeRateLimitIp('2001:0db8:abcd:0012:dead:beef:cafe:1234'),
    '2001:db8:abcd:12::/64'
  );
  assert.equal(
    authRateLimit.normalizeRateLimitIp('2001:db8:abcd:12:ffff::9999'),
    '2001:db8:abcd:12::/64'
  );
  assert.equal(authRateLimit.normalizeRateLimitIp('2001:db8:abcd:13::1'), '2001:db8:abcd:13::/64');
  assert.equal(authRateLimit.normalizeRateLimitIp('fe80::1%eth0'), 'fe80::/64');
  assert.equal(authRateLimit.normalizeRateLimitIp('::1'), '::/64');
  assert.equal(authRateLimit.normalizeRateLimitIp('not-an-ip'), 'unknown');
});

test('12_auth-hardening migration, restart-persistent SQLite rate-limiting (incl. IPv6 /64), and restart-persistent jti revocation', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ignis-auth-sqlite-'));
  const dbPath = path.join(dir, 'db.sqlite');
  let seq1 = new Sequelize({ dialect: 'sqlite', storage: dbPath, logging: false });
  let seq2 = null;

  try {
    await seq1.query('PRAGMA journal_mode = WAL;');
    const qi = seq1.getQueryInterface();

    // Run migration twice to confirm idempotency.
    await authMigration.up(qi);
    await authMigration.up(qi);

    const rateIdx = (await qi.showIndex('auth_rate_limits')).map((i) => i.name);
    const revIdx = (await qi.showIndex('auth_revoked_sessions')).map((i) => i.name);
    assert.ok(rateIdx.includes('auth_rate_limits_ip_ts'));
    assert.ok(revIdx.includes('auth_revoked_sessions_exp'));

    // Attach persistent SQLite stores.
    await tokenRevocation.initRevocationStore(seq1);
    await authRateLimit.initRateLimitStore(seq1);

    process.env.REQUIRE_LOGIN = 'true';
    process.env.PASSWORD_HASH = await argon2id.hashArgon2id('sqlite-persist-pass');

    // A. IPv6 /64 rotation: 5 failed logins from 5 DIFFERENT interface IDs inside the same /64.
    for (let i = 1; i <= 5; i += 1) {
      const res = await fetch(`${base}/api/auth/login`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Forwarded-For': `2001:db8:cafe:1234::${i}`,
        },
        body: JSON.stringify({ password: 'wrong' }),
      });
      assert.equal(res.status, 401, `IPv6 attempt ${i} should be 401`);
    }

    // 6th attempt from yet another host ID in the SAME /64 must be 429!
    const blockedBeforeRestart = await fetch(`${base}/api/auth/login`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Forwarded-For': '2001:db8:cafe:1234:aaaa:bbbb:cccc:dddd',
      },
      body: JSON.stringify({ password: 'sqlite-persist-pass' }),
    });
    assert.equal(blockedBeforeRestart.status, 429);
    assert.ok(Number(blockedBeforeRestart.headers.get('retry-after')) > 0);

    // Different /64 prefix can still log in cleanly!
    const loginOk = await fetch(`${base}/api/auth/login`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Forwarded-For': '2001:db8:cafe:9999::1',
      },
      body: JSON.stringify({ password: 'sqlite-persist-pass', duration: '1d' }),
    });
    assert.equal(loginOk.status, 200);
    const loginBody = await loginOk.json();
    const cookiePair = extractCookiePair(getSetCookies(loginOk), 'ignis_session');
    assert.ok(cookiePair);

    // Confirm cookie works before logout.
    const preLogout = await fetch(`${base}/api/config`, {
      headers: { Cookie: cookiePair },
    });
    assert.equal(preLogout.status, 200);

    // Logout -> persists jti into SQLite auth_revoked_sessions.
    const logoutRes = await fetch(`${base}/api/auth/logout`, {
      method: 'POST',
      headers: {
        Cookie: cookiePair,
        'X-Requested-With': 'ignis',
      },
    });
    assert.equal(logoutRes.status, 200);

    // Verify row exists in SQLite auth_revoked_sessions and auth_rate_limits.
    const [revRows] = await seq1.query('SELECT jti, exp FROM auth_revoked_sessions');
    assert.equal(revRows.length, 1);
    const [rlRows] = await seq1.query('SELECT ip, ts FROM auth_rate_limits');
    assert.equal(rlRows.length, 5);
    assert.ok(rlRows.every((r) => r.ip === '2001:db8:cafe:1234::/64'));

    // --- SIMULATE FULL CONTAINER RESTART ---
    // Close SQLite connection, wipe ALL in-memory caches, and re-open DB fresh!
    await seq1.close();
    seq1 = null;
    tokenRevocation.detachRevocationStore();
    tokenRevocation.clearRevocations();
    authRateLimit.detachRateLimitStore();
    authRateLimit.clearRateLimits();

    seq2 = new Sequelize({ dialect: 'sqlite', storage: dbPath, logging: false });
    await seq2.query('PRAGMA journal_mode = WAL;');
    const hydrated = await tokenRevocation.initRevocationStore(seq2);
    assert.equal(hydrated, 1, 'revoked jti must hydrate from SQLite after restart');
    await authRateLimit.initRateLimitStore(seq2);

    // 1. Replaying logged-out cookie AND bearer token MUST STILL RETURN 401 AFTER RESTART!
    const replayCookieAfterRestart = await fetch(`${base}/api/config`, {
      headers: { Cookie: cookiePair },
    });
    assert.equal(replayCookieAfterRestart.status, 401);

    const replayBearerAfterRestart = await fetch(`${base}/api/config`, {
      headers: { Authorization: `Bearer ${loginBody.data.token}` },
    });
    assert.equal(replayBearerAfterRestart.status, 401);

    // 2. Rate-limited IPv6 /64 MUST STILL BE 429 AFTER RESTART!
    const blockedAfterRestart = await fetch(`${base}/api/auth/login`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Forwarded-For': '2001:db8:cafe:1234::beef',
      },
      body: JSON.stringify({ password: 'sqlite-persist-pass' }),
    });
    assert.equal(blockedAfterRestart.status, 429);

    // 3. Expired revocations are auto-pruned on startup.
    await seq2.query('INSERT INTO auth_revoked_sessions (jti, exp) VALUES (?, ?)', {
      replacements: ['expired-jti-test', Math.floor(Date.now() / 1000) - 60],
    });
    tokenRevocation.clearRevocations();
    const rehydrated = await tokenRevocation.initRevocationStore(seq2);
    assert.equal(rehydrated, 1);
    const [afterPrune] = await seq2.query(
      "SELECT jti FROM auth_revoked_sessions WHERE jti = 'expired-jti-test'"
    );
    assert.equal(afterPrune.length, 0);

    // 4. Migration down is idempotent and cleans up both tables.
    const qi2 = seq2.getQueryInterface();
    await authMigration.down(qi2);
    await authMigration.down(qi2);
    const tablesAfterDown = (await qi2.showAllTables()).map((t) =>
      typeof t === 'string' ? t : t.tableName
    );
    assert.equal(tablesAfterDown.includes('auth_rate_limits'), false);
    assert.equal(tablesAfterDown.includes('auth_revoked_sessions'), false);
  } finally {
    tokenRevocation.detachRevocationStore();
    tokenRevocation.clearRevocations();
    authRateLimit.detachRateLimitStore();
    authRateLimit.clearRateLimits();
    if (seq1) await seq1.close();
    if (seq2) await seq2.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

// --- 6. Strict Sec-Fetch-Site + Origin/Referer CSRF Checks ---

test('CSRF protection rejects Sec-Fetch-Site: cross-site and same-site with 403 on login, logout, and mutations while preserving Bearer API clients', async () => {
  process.env.REQUIRE_LOGIN = 'true';
  process.env.PASSWORD_HASH = await argon2id.hashArgon2id('csrf-sfs-pass');

  // Cross-site login attempt -> 403 (even without Origin header!).
  const crossSiteLogin = await fetch(`${base}/api/auth/login`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Sec-Fetch-Site': 'cross-site',
    },
    body: JSON.stringify({ password: 'csrf-sfs-pass' }),
  });
  assert.equal(crossSiteLogin.status, 403);

  // Sibling-subdomain same-site login attempt -> 403.
  const sameSiteLogin = await fetch(`${base}/api/auth/login`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Sec-Fetch-Site': 'same-site',
    },
    body: JSON.stringify({ password: 'csrf-sfs-pass' }),
  });
  assert.equal(sameSiteLogin.status, 403);

  // Cross-origin Referer on login without Origin -> 403.
  const badRefLogin = await fetch(`${base}/api/auth/login`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Referer: 'https://evil.example/phish',
    },
    body: JSON.stringify({ password: 'csrf-sfs-pass' }),
  });
  assert.equal(badRefLogin.status, 403);

  // Valid same-origin login -> 200.
  const okLogin = await fetch(`${base}/api/auth/login`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Origin: base,
      'Sec-Fetch-Site': 'same-origin',
    },
    body: JSON.stringify({ password: 'csrf-sfs-pass' }),
  });
  assert.equal(okLogin.status, 200);
  const loginBody = await okLogin.json();
  const cookiePair = extractCookiePair(getSetCookies(okLogin), 'ignis_session');

  // Cross-site logout with valid cookie -> 403 (even with X-Requested-With!).
  const crossSiteLogout = await fetch(`${base}/api/auth/logout`, {
    method: 'POST',
    headers: {
      Cookie: cookiePair,
      'Sec-Fetch-Site': 'cross-site',
      'X-Requested-With': 'ignis',
    },
  });
  assert.equal(crossSiteLogout.status, 403);

  // Cross-site cookie-authenticated PUT mutation -> 403.
  const crossSitePut = await fetch(`${base}/api/config`, {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/json',
      Cookie: cookiePair,
      'Sec-Fetch-Site': 'cross-site',
      Origin: base,
    },
    body: JSON.stringify({ customTitle: 'Hacked' }),
  });
  assert.equal(crossSitePut.status, 403);

  // Explicit Authorization: Bearer API client (no browser Sec-Fetch-Site/Origin) works cleanly.
  const bearerLogout = await fetch(`${base}/api/auth/logout`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${loginBody.data.token}`,
    },
  });
  assert.equal(bearerLogout.status, 200);
});

test('authRoutes.resetRateLimiters and TRUST_PROXY=false ignore spoofed X-Forwarded-For', async () => {
  process.env.PASSWORD_HASH = await argon2id.hashArgon2id('proxy-check-pass');
  const prevTrust = api.get('trust proxy');
  api.set('trust proxy', false);
  try {
    // 5 failures with different spoofed X-Forwarded-For headers all land on 127.0.0.1.
    for (let i = 1; i <= 5; i += 1) {
      const res = await fetch(`${base}/api/auth/login`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Forwarded-For': `198.51.100.${i}`,
        },
        body: JSON.stringify({ password: 'wrong' }),
      });
      assert.equal(res.status, 401);
    }

    // 6th attempt with yet another spoofed X-Forwarded-For must be 429 because TRUST_PROXY is off.
    const blocked = await fetch(`${base}/api/auth/login`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Forwarded-For': '198.51.100.250',
      },
      body: JSON.stringify({ password: 'proxy-check-pass' }),
    });
    assert.equal(blocked.status, 429);

    authRoutes.resetRateLimiters();
    const afterReset = await fetch(`${base}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ password: 'proxy-check-pass' }),
    });
    assert.equal(afterReset.status, 200);
  } finally {
    api.set('trust proxy', prevTrust);
  }
});
