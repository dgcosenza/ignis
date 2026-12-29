'use strict';

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');

process.env.SECRET = 'test-codeql-secret';
process.env.PASSWORD = 'test-codeql-password';
process.env.ACCESS_LOG = 'off';

const api = require('../api');
const { cleanupUploadedFile } = require('../utils/uploadCleanup');
const useDocker = require('../controllers/apps/docker/useDocker');
const updateConfig = require('../controllers/config/updateConfig');
const loadConfig = require('../utils/loadConfig');
const { validateBackup } = require('../utils/backup/validate');
const passwordAuth = require('../utils/passwordAuth');
const argon2id = require('../utils/argon2id');

let server;
let base;

before(async () => {
  server = http.createServer(api);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  passwordAuth.resetPasswordAuthState();
  loadConfig.clearCache();
  await api.closeAccessLog();
  await new Promise((resolve) => server.close(resolve));
});

test('cleanupUploadedFile removes files inside uploadsDir and blocks traversal or external paths', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ignis-upload-sec-'));
  const uploadsDir = path.join(root, 'uploads');
  fs.mkdirSync(uploadsDir, { recursive: true });

  const insideFile = path.join(uploadsDir, 'valid-icon.png');
  const outsideFile = path.join(root, 'secret.txt');
  fs.writeFileSync(insideFile, 'png-bytes');
  fs.writeFileSync(outsideFile, 'do-not-delete');

  try {
    // Reject traversal attempts and external files
    assert.equal(
      cleanupUploadedFile(
        { filename: '../secret.txt', path: outsideFile },
        uploadsDir
      ),
      false
    );
    assert.equal(
      cleanupUploadedFile({ path: outsideFile }, uploadsDir),
      false
    );
    assert.equal(
      cleanupUploadedFile(
        { filename: 'valid-icon.png', path: outsideFile },
        uploadsDir
      ),
      false
    );
    assert.equal(
      cleanupUploadedFile({ filename: 'sub/icon.png' }, uploadsDir),
      false
    );
    assert.equal(
      cleanupUploadedFile({ filename: 'bad\0.png' }, uploadsDir),
      false
    );
    assert.equal(fs.existsSync(outsideFile), true);
    assert.equal(fs.existsSync(insideFile), true);

    // Allow valid uploaded file strictly inside uploadsDir
    assert.equal(
      cleanupUploadedFile(
        { filename: 'valid-icon.png', path: insideFile },
        uploadsDir
      ),
      true
    );
    await new Promise((r) => setTimeout(r, 30));
    assert.equal(fs.existsSync(insideFile), false);
    assert.equal(fs.existsSync(outsideFile), true);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('useDocker stripTrailingSlashes runs in linear time on pathological slash strings', () => {
  const evil = 'http://docker.lan:2375' + '/'.repeat(100000);
  const start = performance.now();
  const stripped = useDocker.stripTrailingSlashes(evil);
  const elapsed = performance.now() - start;
  assert.equal(stripped, 'http://docker.lan:2375');
  assert.ok(elapsed < 100, `expected <100ms, got ${elapsed.toFixed(1)}ms`);
});

test('useDocker buildDockerRequest validates host strictly and blocks SSRF/metadata/credentials/paths', () => {
  // Valid targets
  assert.equal(useDocker.isValidDockerHost('localhost'), true);
  assert.equal(useDocker.isValidDockerHost('localhost:2375'), true);
  assert.equal(useDocker.isValidDockerHost('10.0.0.5:2375'), true);
  assert.equal(useDocker.isValidDockerHost('https://docker.lan:2376/'), true);

  // Substring "localhost" in another domain must NOT bind the unix socket
  const remoteLocalhostLike = useDocker.buildDockerRequest(
    'evil-localhost.example:2375'
  );
  assert.equal(remoteLocalhostLike.socketPath, undefined);
  assert.ok(
    remoteLocalhostLike.url.startsWith(
      'http://evil-localhost.example:2375/containers/json?'
    )
  );

  // Reject unsafe targets
  const invalidHosts = [
    '',
    '   ',
    'file:///var/run/docker.sock',
    'ftp://docker.lan:2375',
    'http://user:pass@docker.lan:2375',
    'http://docker.lan:2375/custom/path',
    'http://docker.lan:2375?foo=bar',
    'http://169.254.169.254/latest/meta-data/#',
    '169.254.169.254',
    'http://169.254.169.254',
    'http://169.254.170.2',
    'http://metadata.google.internal',
    'http://[fd00:ec2::254]',
    'http://[::ffff:169.254.169.254]',
    'docker.lan\n2375',
  ];

  for (const host of invalidHosts) {
    assert.equal(
      useDocker.isValidDockerHost(host),
      false,
      `expected dockerHost=${JSON.stringify(host)} to be rejected`
    );
    assert.throws(() => useDocker.buildDockerRequest(host));
  }
});

test('useDocker dockerGet disables redirects on TCP fetch requests', async (t) => {
  let capturedOpts = null;
  t.mock.method(globalThis, 'fetch', async (_url, opts) => {
    capturedOpts = opts;
    return {
      ok: true,
      body: (async function* () {
        yield Buffer.from('[]');
      })(),
    };
  });

  const data = await useDocker.dockerGet({
    url: 'http://10.0.0.5:2375/containers/json',
  });
  assert.deepEqual(data, []);
  assert.equal(capturedOpts.redirect, 'error');
});

test('updateConfig and validateBackup reject unsafe dockerHost values', async () => {
  loadConfig.setCache({ dockerHost: 'localhost' });
  try {
    let err = null;
    await updateConfig(
      { body: { dockerHost: 'http://169.254.169.254' } },
      { status: () => ({ send: () => {} }) },
      (e) => {
        err = e;
      }
    );
    assert.equal(err && err.statusCode, 400);
  } finally {
    loadConfig.clearCache();
  }

  const badBackup = validateBackup({
    ignisBackup: true,
    schemaVersion: 1,
    data: { config: { dockerHost: 'http://169.254.169.254' } },
  });
  assert.equal(badBackup.ok, false);

  const okBackup = validateBackup({
    ignisBackup: true,
    schemaVersion: 1,
    data: { config: { dockerHost: 'https://docker.lan:2376' } },
  });
  assert.equal(okBackup.ok, true);
});

test('API endpoints enforce Helmet CSP and express-rate-limit headers by default', async () => {
  const res = await fetch(`${base}/api/version`);
  assert.equal(res.status, 200);
  assert.ok(
    res.headers.get('content-security-policy'),
    'expected Content-Security-Policy header'
  );
  assert.ok(
    res.headers.get('ratelimit') || res.headers.get('ratelimit-policy'),
    'expected RateLimit header on /api routes'
  );

  const cl = await fetch(`${base}/app/changelog`);
  assert.equal(cl.status, 200);
  assert.ok(
    cl.headers.get('ratelimit') || cl.headers.get('ratelimit-policy'),
    'expected RateLimit header on /app/changelog route'
  );
});

test('passwordAuth uses scrypt binding material and never logs default plaintext password', async () => {
  const logs = [];
  const mockLogger = {
    log: (msg, level) => logs.push({ msg, level }),
  };

  const env = { PASSWORD: 'ignis_password' };
  const result = await passwordAuth.initializePasswordAuth(env, mockLogger);
  assert.equal(result.mode, 'legacy');
  assert.equal(result.isDefault, true);
  assert.equal(env.PASSWORD, undefined);

  const binding = passwordAuth.getCredentialBindingMaterial({});
  assert.ok(
    binding.startsWith('scrypt:'),
    `expected scrypt binding prefix, got ${binding}`
  );
  assert.equal(
    logs.some((entry) => entry.msg.includes('ignis_password')),
    false,
    'default password literal must never be written to logs'
  );

  // Oversized password error matches MAX_INPUT_BYTES (256)
  await assert.rejects(
    passwordAuth.initializePasswordAuth(
      { PASSWORD: 'a'.repeat(argon2id.MAX_INPUT_BYTES + 1) },
      mockLogger
    ),
    /256 bytes/
  );
});
