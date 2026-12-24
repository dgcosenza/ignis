const { test } = require('node:test');
const assert = require('node:assert');
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');

// Verifies /robots.txt is served as valid plain text (never SPA HTML) even
// before the client bundle is built, and client/public/robots.txt matches when
// the client source tree is present.

test('GET /robots.txt returns valid text/plain directives', async () => {
  const api = require('../api');
  const server = http.createServer(api);

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  try {
    const { port } = server.address();
    const res = await fetch(`http://127.0.0.1:${port}/robots.txt`);
    const body = await res.text();

    assert.strictEqual(res.status, 200);
    assert.match(res.headers.get('content-type') || '', /^text\/plain/i);
    assert.ok(body.includes('User-agent: *'));
    assert.ok(body.includes('Allow: /'));
    assert.ok(!body.includes('<!DOCTYPE html>'));
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test('client/public/robots.txt exists with valid directives when client tree is present', () => {
  const clientDir = path.resolve(__dirname, '../client');
  if (!fs.existsSync(clientDir)) return;
  const robotsPath = path.join(clientDir, 'public', 'robots.txt');
  const content = fs.readFileSync(robotsPath, 'utf8');
  assert.ok(content.includes('User-agent: *'));
  assert.ok(content.includes('Allow: /'));
});
