'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');

const { safeOrderField, isAllowedOrdering } = require('../utils/ordering');
const requireBody = require('../middleware/requireBody');
const { maskConfigForViewer } = require('../controllers/config/getConfig');
const { sanitizeQuery } = require('../controllers/queries/addQuery');
const { sanitizeTheme } = require('../controllers/themes/addTheme');
const { validateBackup } = require('../utils/backup/validate');
const { probe } = require('../utils/checkAppStatus');
const useDocker = require('../controllers/apps/docker/useDocker');
const reorderApps = require('../controllers/apps/reorderApps');
const reorderAppCategories = require('../controllers/appCategories/reorderAppCategories');
const reorderCategories = require('../controllers/categories/reorderCategories');
const reorderBookmarks = require('../controllers/bookmarks/reorderBookmarks');
const updateCSS = require('../controllers/config/updateCSS');

test('safeOrderField enforces ordering column allowlist', () => {
  assert.equal(isAllowedOrdering('orderId'), true);
  assert.equal(isAllowedOrdering('name'), true);
  assert.equal(isAllowedOrdering('createdAt'), true);
  assert.equal(isAllowedOrdering('id; DROP TABLE apps'), false);
  assert.equal(isAllowedOrdering(null), false);
  assert.equal(safeOrderField('name'), 'name');
  assert.equal(safeOrderField('evil_col'), 'orderId');
  assert.equal(safeOrderField({}), 'orderId');
});

test('requireBody handles missing or non-object req.body with 400 instead of TypeError', () => {
  const mw = requireBody(['password']);
  for (const body of [undefined, null, 'raw', ['password'], {}]) {
    let err = null;
    mw({ body }, {}, (e) => {
      err = e;
    });
    assert.ok(err, `expected 400 error for body=${JSON.stringify(body)}`);
    assert.equal(err.statusCode, 400);
  }
});

test('maskConfigForViewer hides dockerHost and updateUrl from guests', () => {
  const cfg = {
    WEATHER_API_KEY: 'k',
    dockerHost: '192.168.1.50:2375',
    updateUrl: 'https://internal.example/version.json',
    customTitle: 'Ignis',
  };
  const guest = maskConfigForViewer(cfg, false);
  assert.equal(guest.dockerHost, '');
  assert.equal(guest.updateUrl, '');
  assert.equal(guest.customTitle, 'Ignis');

  const admin = maskConfigForViewer(cfg, true);
  assert.equal(admin.dockerHost, '192.168.1.50:2375');
  assert.equal(admin.updateUrl, 'https://internal.example/version.json');
});

test('sanitizeQuery strips extra properties and rejects missing strings', () => {
  const clean = sanitizeQuery({
    name: ' Docs ',
    prefix: ' doc ',
    template: ' https://example.com/?q= ',
    injected: true,
  });
  assert.deepEqual(clean, {
    name: 'Docs',
    prefix: 'doc',
    template: 'https://example.com/?q=',
  });
  assert.equal(sanitizeQuery({ name: '', prefix: 'x', template: 'https://x' }), null);
  assert.equal(sanitizeQuery(null), null);
});

test('sanitizeTheme validates CSS colors, strips extra fields, and forces isCustom', () => {
  const clean = sanitizeTheme({
    name: ' Custom ',
    colors: { primary: '#e6edf7', accent: 'rgb(96, 165, 250)', background: '#0b1020' },
    isCustom: false,
    extra: 'drop-me',
  });
  assert.deepEqual(clean, {
    name: 'Custom',
    colors: { primary: '#e6edf7', accent: 'rgb(96, 165, 250)', background: '#0b1020' },
    isCustom: true,
  });
  assert.equal(
    sanitizeTheme({
      name: 'Bad',
      colors: { primary: 'red; background:url(x)', accent: '#fff', background: '#000' },
    }),
    null
  );
});

test('validateBackup rejects dangerous icon URLs and custom query templates', () => {
  const mk = (data) => ({ ignisBackup: true, schemaVersion: 1, data });
  assert.equal(
    validateBackup(mk({ apps: [{ name: 'a', url: 'https://ok', icon: 'javascript:alert(1)' }] })).ok,
    false
  );
  assert.equal(
    validateBackup(mk({ bookmarks: [{ name: 'b', url: 'https://ok', icon: 'data:text/html,x' }] })).ok,
    false
  );
  assert.equal(
    validateBackup(mk({ queries: [{ name: 'q', prefix: 'x', template: 'javascript:alert(1)' }] })).ok,
    false
  );
  assert.equal(
    validateBackup(mk({ queries: [{ name: 'q', prefix: 'x', template: 'https://example.com/?q=' }] })).ok,
    true
  );
});

test('status check probe rejects non-http(s) schemes safely', async () => {
  for (const url of ['file:///etc/passwd', 'steam://rungameid/1', 'ssh://127.0.0.1']) {
    const res = await probe(url);
    assert.deepEqual(res, { ok: false });
  }
});

test('buildDockerRequest rejects empty host and non-http schemes', () => {
  assert.throws(() => useDocker.buildDockerRequest(''), /empty/i);
  assert.throws(() => useDocker.buildDockerRequest('file:///var/run/docker.sock'), /scheme/i);
});

test('reorder handlers reject malformed array elements with 400', async () => {
  for (const [handler, key] of [
    [reorderApps, 'apps'],
    [reorderAppCategories, 'categories'],
    [reorderCategories, 'categories'],
    [reorderBookmarks, 'bookmarks'],
  ]) {
    let err = null;
    await handler({ body: { [key]: [null] } }, {}, (e) => {
      err = e;
    });
    assert.ok(err);
    assert.equal(err.statusCode, 400);

    err = null;
    await handler({ body: { [key]: [{ id: 'bad', orderId: 1 }] } }, {}, (e) => {
      err = e;
    });
    assert.ok(err);
    assert.equal(err.statusCode, 400);
  }
});

test('updateCSS rejects non-string styles with 400', async () => {
  let err = null;
  await updateCSS({ body: { styles: 123 } }, {}, (e) => {
    err = e;
  });
  assert.ok(err);
  assert.equal(err.statusCode, 400);
});
