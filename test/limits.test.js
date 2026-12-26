const { test, before, after } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');

process.env.SECRET = 'test';
process.env.PASSWORD = 'test-password';
process.env.ACCESS_LOG = 'off';
const api = require('../api');
const signToken = require('../utils/signToken');
const {
  renderIndexHtml,
  invalidateFlameCssCache,
  clearAllCaches,
} = require('../utils/flameCssState');

let server;
let base;

before(async () => {
  server = http.createServer(api);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  await api.closeAccessLog();
  await new Promise((resolve) => server.close(resolve));
});

const post = (urlPath, body, extraHeaders = {}) =>
  fetch(`${base}${urlPath}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...extraHeaders },
    body,
  });

test('unauthenticated JSON body over 100 kb is rejected with 413', async () => {
  const big = JSON.stringify({ token: 'x'.repeat(200 * 1024) });
  const res = await post('/api/auth/validate', big);
  assert.strictEqual(res.status, 413);
});

test('small unauthenticated JSON body is parsed and reaches auth (401)', async () => {
  const res = await post('/api/auth/validate', JSON.stringify({ token: 'x' }));
  assert.strictEqual(res.status, 401);
});

test('backup import accepts a ~2 MB body and reaches auth (401, not 413)', async () => {
  const big = JSON.stringify({ data: 'x'.repeat(2 * 1024 * 1024) });
  const res = await post('/api/backup/import', big);
  assert.strictEqual(res.status, 401);
});

test('unauthenticated backup import over 10 MB returns 401 before buffering body', async () => {
  const huge = JSON.stringify({ data: 'x'.repeat(11 * 1024 * 1024) });
  const res = await post('/api/backup/import', huge);
  assert.strictEqual(res.status, 401);
});

test('authenticated backup import over 10 MB is rejected with 413', async () => {
  const token = signToken('1h');
  const huge = JSON.stringify({ data: 'x'.repeat(11 * 1024 * 1024) });
  const res = await post('/api/backup/import', huge, {
    'Authorization-Flame': `Bearer ${token}`,
  });
  assert.strictEqual(res.status, 413);
});

test('parseTrustProxy allows positive ints and loopback, rejects negative/invalid values', () => {
  assert.strictEqual(api.parseTrustProxy(undefined), false);
  assert.strictEqual(api.parseTrustProxy(''), false);
  assert.strictEqual(api.parseTrustProxy('0'), false);
  assert.strictEqual(api.parseTrustProxy('-1'), false);
  assert.strictEqual(api.parseTrustProxy('1.5'), false);
  assert.strictEqual(api.parseTrustProxy('true'), false);
  assert.strictEqual(api.parseTrustProxy('1'), 1);
  assert.strictEqual(api.parseTrustProxy('2'), 2);
  assert.strictEqual(api.parseTrustProxy('loopback'), 'loopback');
  assert.strictEqual(api.parseTrustProxy('LOOPBACK'), 'loopback');
});

test('API routes set Vary: Authorization-Flame and appropriate Cache-Control headers', async () => {
  const cfg = await fetch(`${base}/api/config`);
  assert.match(cfg.headers.get('vary') || '', /Authorization-Flame/i);
  assert.strictEqual(cfg.headers.get('cache-control'), 'no-store');

  const themes = await fetch(`${base}/api/themes`);
  assert.match(themes.headers.get('vary') || '', /Authorization-Flame/i);
  assert.strictEqual(themes.headers.get('cache-control'), 'no-cache');

  const queries = await fetch(`${base}/api/queries`);
  assert.strictEqual(queries.headers.get('cache-control'), 'no-cache');

  const changelog = await fetch(`${base}/api/changelog`);
  assert.strictEqual(changelog.headers.get('cache-control'), 'no-cache');
});

test('renderIndexHtml omits /flame.css link when flame.css is empty and includes it when non-empty', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ignis-html-'));
  const indexPath = path.join(dir, 'index.html');
  const cssPath = path.join(dir, 'flame.css');
  try {
    clearAllCaches();
    fs.writeFileSync(
      indexPath,
      '<html><head><link rel="stylesheet" href="/flame.css" /><title>Ignis</title></head></html>'
    );
    fs.writeFileSync(cssPath, '   \n\t  ');
    const emptyHtml = await renderIndexHtml({ indexPath, cssPath });
    assert.ok(!emptyHtml.includes('/flame.css'));
    assert.ok(emptyHtml.includes('<title>Ignis</title>'));

    fs.writeFileSync(cssPath, 'body { color: #fff; }');
    invalidateFlameCssCache();
    const styledHtml = await renderIndexHtml({ indexPath, cssPath });
    assert.ok(styledHtml.includes('/flame.css'));

    fs.rmSync(cssPath);
    invalidateFlameCssCache();
    const missingCssHtml = await renderIndexHtml({ indexPath, cssPath });
    assert.ok(!missingCssHtml.includes('/flame.css'));
  } finally {
    clearAllCaches();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
