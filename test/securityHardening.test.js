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

const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const WebSocket = require('ws');
const errorHandler = require('../middleware/errorHandler');
const uploadMiddleware = require('../middleware/multer');
const updateConfig = require('../controllers/config/updateConfig');
const loadConfig = require('../utils/loadConfig');
const themesStore = require('../utils/themesStore');
const queriesStore = require('../utils/queriesStore');
const updateTheme = require('../controllers/themes/updateTheme');
const updateQuery = require('../controllers/queries/updateQuery');
const deleteQuery = require('../controllers/queries/deleteQuery');
const createApp = require('../controllers/apps/createApp');
const updateApp = require('../controllers/apps/updateApp');
const createBookmark = require('../controllers/bookmarks/createBookmark');
const updateBookmark = require('../controllers/bookmarks/updateBookmark');
const createCategory = require('../controllers/categories/createCategory');
const updateCategory = require('../controllers/categories/updateCategory');
const getAllAppCategories = require('../controllers/appCategories/getAllAppCategories');
const getAllCategories = require('../controllers/categories/getAllCategories');
const getWeather = require('../controllers/weather/getWather');
const App = require('../models/App');
const AppCategory = require('../models/AppCategory');
const Bookmark = require('../models/Bookmark');
const Category = require('../models/Category');
const Weather = require('../models/Weather');
const fetchText = require('../utils/fetchText');
const { shouldSkipGetRetry } = require('../utils/checkAppStatus');
const Socket = require('../Socket');
const { createRotatingAccessLog } = require('../utils/accessLog');

test('errorHandler maps MulterError and Sequelize validation errors to 4xx', () => {
  const invoke = (err) => {
    let status = null;
    let payload = null;
    const res = {
      status(code) {
        status = code;
        return {
          json(body) {
            payload = body;
          },
        };
      },
    };
    errorHandler(err, {}, res, () => {});
    return { status, payload };
  };

  const tooLarge = invoke({
    name: 'MulterError',
    code: 'LIMIT_FILE_SIZE',
    message: 'File too large',
  });
  assert.equal(tooLarge.status, 413);
  assert.equal(tooLarge.payload.success, false);

  const badField = invoke({
    name: 'MulterError',
    code: 'LIMIT_UNEXPECTED_FILE',
    message: 'Unexpected field',
  });
  assert.equal(badField.status, 400);

  const seqVal = invoke({
    name: 'SequelizeValidationError',
    message: 'Validation error',
    errors: [{ message: 'name cannot be null' }],
  });
  assert.equal(seqVal.status, 400);
  assert.equal(seqVal.payload.error, 'name cannot be null');

  const seqUnique = invoke({
    name: 'SequelizeUniqueConstraintError',
    message: 'Unique constraint',
    errors: [{ message: 'must be unique' }],
  });
  assert.equal(seqUnique.status, 400);
});

test('multer fileFilter enforces exact MIME and extension allowlist with 400 ErrorResponse', () => {
  const runFilter = (mimetype, originalname) =>
    new Promise((resolve) => {
      uploadMiddleware.fileFilter({}, { mimetype, originalname }, (err, ok) =>
        resolve({ err, ok })
      );
    });

  return (async () => {
    const okWebp = await runFilter('image/webp', 'logo.webp');
    assert.equal(okWebp.err, null);
    assert.equal(okWebp.ok, true);

    const okIco = await runFilter('image/vnd.microsoft.icon', 'fav.ico');
    assert.equal(okIco.err, null);
    assert.equal(okIco.ok, true);

    const badMime = await runFilter('text/png', 'fake.png');
    assert.ok(badMime.err);
    assert.equal(badMime.err.statusCode, 400);

    const badExt = await runFilter('image/png', 'evil.html');
    assert.ok(badExt.err);
    assert.equal(badExt.err.statusCode, 400);
  })();
});

test('updateConfig blocks appliedConfigMigrations and validates defaultTheme and numeric bounds', async () => {
  const existing = {
    appliedConfigMigrations: ['calendar-hidden-from-guests-by-default'],
    defaultTheme: '#E6EDF7;#60A5FA;#0B1020',
    dashboardWidth: 75,
    appsColumns: 4,
    bookmarksColumns: 4,
    statusCheckInterval: 60,
    piholeDisableSeconds: 300,
    calendarDays: 4,
    useOrdering: 'orderId',
    updateUrl: '',
  };

  // pickKnownKeys must drop appliedConfigMigrations.
  const picked = updateConfig.pickKnownKeys(existing, {
    appliedConfigMigrations: [],
    dashboardWidth: 80,
  });
  assert.equal('appliedConfigMigrations' in picked, false);
  assert.equal(picked.dashboardWidth, 80);

  loadConfig.setCache(existing);
  const runUpdate = async (body) => {
    let err = null;
    await updateConfig({ body }, { status: () => ({ send: () => {} }) }, (e) => {
      err = e;
    });
    return err;
  };

  try {
    // Bad defaultTheme payloads
    for (const badTheme of [
      '',
      123,
      '#fff;background:url(evil);#000',
      'a;b',
      '../evil',
    ]) {
      const err = await runUpdate({ defaultTheme: badTheme });
      assert.equal(
        err && err.statusCode,
        400,
        `expected 400 for defaultTheme=${JSON.stringify(badTheme)}`
      );
    }

    // Out-of-bounds or invalid numeric config fields
    const badNumerics = [
      { dashboardWidth: 39 },
      { dashboardWidth: 101 },
      { dashboardWidth: '' },
      { dashboardWidth: null },
      { appsColumns: 0 },
      { appsColumns: 13 },
      { bookmarksColumns: 0 },
      { bookmarksColumns: 13 },
      { statusCheckInterval: 14 },
      { statusCheckInterval: 86401 },
      { piholeDisableSeconds: -1 },
      { piholeDisableSeconds: 86401 },
      { calendarDays: 0 },
      { calendarDays: 15 },
      { calendarDays: true },
    ];
    for (const payload of badNumerics) {
      const err = await runUpdate(payload);
      assert.equal(
        err && err.statusCode,
        400,
        `expected 400 for ${JSON.stringify(payload)}`
      );
    }
  } finally {
    loadConfig.clearCache();
  }
});

test('validateBackup rejects dangerous config.updateUrl and invalid data.themes', () => {
  const mk = (data) => ({ ignisBackup: true, schemaVersion: 1, data });

  assert.equal(
    validateBackup(mk({ config: { updateUrl: 'javascript:alert(1)' } })).ok,
    false
  );
  assert.equal(
    validateBackup(mk({ config: { updateUrl: 'https://example.com/pkg.json' } }))
      .ok,
    true
  );
  assert.equal(validateBackup(mk({ themes: 'not-array' })).ok, false);
  assert.equal(
    validateBackup(
      mk({
        themes: [
          {
            name: 'bad/name',
            colors: { primary: '#fff', accent: '#00f', background: '#000' },
          },
        ],
      })
    ).ok,
    false
  );
  assert.equal(
    validateBackup(
      mk({
        themes: [
          {
            name: 'good',
            colors: { primary: '#fff', accent: '#00f', background: '#000' },
            isCustom: true,
          },
        ],
      })
    ).ok,
    true
  );
});

test('sanitizeTheme enforces max 64 chars and rejects slashes and control chars', () => {
  const colors = { primary: '#fff', accent: '#60A5FA', background: '#0B1020' };
  assert.ok(sanitizeTheme({ name: 'a'.repeat(64), colors }));
  assert.equal(sanitizeTheme({ name: 'a'.repeat(65), colors }), null);
  assert.equal(sanitizeTheme({ name: 'foo/bar', colors }), null);
  assert.equal(sanitizeTheme({ name: 'foo\\bar', colors }), null);
  assert.equal(sanitizeTheme({ name: 'foo\nbar', colors }), null);
  assert.equal(sanitizeTheme({ name: 'foo\x00bar', colors }), null);
});

test('updateTheme and updateQuery return 404 when item does not exist; deleteQuery uses strict inequality', async (t) => {
  themesStore.setCache([
    {
      name: 'existing',
      colors: { primary: '#fff', accent: '#0ff', background: '#000' },
      isCustom: true,
    },
  ]);
  queriesStore.setCache([
    { name: 'Docs', prefix: 'd', template: 'https://example.com/?q=' },
    { name: 'Numeric', prefix: 1, template: 'https://example.com/?n=' },
  ]);
  const writeQueriesMock = t.mock.method(queriesStore, 'writeQueries', async () => {});

  try {
    let themeErr = null;
    await updateTheme(
      {
        params: { name: 'missing' },
        body: {
          name: 'renamed',
          colors: { primary: '#fff', accent: '#0ff', background: '#000' },
        },
      },
      {},
      (e) => (themeErr = e)
    );
    assert.equal(themeErr && themeErr.statusCode, 404);

    let queryErr = null;
    await updateQuery(
      {
        params: { prefix: 'missing' },
        body: { name: 'X', prefix: 'x', template: 'https://example.com/?q=' },
      },
      {},
      (e) => (queryErr = e)
    );
    assert.equal(queryErr && queryErr.statusCode, 404);

    // deleteQuery with string '1' must NOT remove numeric 1 (strict !==).
    let deletedResp = null;
    await deleteQuery(
      { params: { prefix: '1' } },
      { status: () => ({ json: (b) => (deletedResp = b) }) },
      assert.ifError
    );
    assert.equal(writeQueriesMock.mock.callCount(), 1);
    assert.equal(deletedResp.data.length, 2);
  } finally {
    themesStore.clearCache();
    queriesStore.clearCache();
  }
});

test('create/update app, bookmark, and category validate inputs, verify category, and clean uploaded files', async (t) => {
  loadConfig.setCache({ pinAppsByDefault: true, pinCategoriesByDefault: true });
  const { UPLOADS_DIR } = require('../utils/uploadCleanup');
  fs.mkdirSync(UPLOADS_DIR, { recursive: true });
  const createdFiles = [];

  const makeTempUpload = (name) => {
    const uniqueName = `test-cleanup-${process.pid}-${Date.now()}-${name}`;
    const p = path.join(UPLOADS_DIR, uniqueName);
    fs.writeFileSync(p, 'icon-bytes');
    createdFiles.push(p);
    return { path: p, filename: uniqueName };
  };

  try {
    // createApp missing name/url or non-string icon
    let err = null;
    const f1 = makeTempUpload('a.png');
    await createApp({ body: { name: '', url: 'https://a' }, file: f1 }, {}, (e) => (err = e));
    assert.equal(err && err.statusCode, 400);

    err = null;
    await createApp(
      { body: { name: 'App', url: 'https://a', icon: ['bad'] } },
      {},
      (e) => (err = e)
    );
    assert.equal(err && err.statusCode, 400);

    // createApp cleans uploaded file when App.create throws
    const f2 = makeTempUpload('db-fail.png');
    t.mock.method(App, 'create', async () => {
      throw new Error('DB fail');
    });
    err = null;
    await createApp(
      { body: { name: 'App', url: 'https://a' }, file: f2 },
      {},
      (e) => (err = e)
    );
    assert.ok(err);
    await new Promise((r) => setTimeout(r, 20));
    assert.equal(fs.existsSync(f2.path), false);

    // updateApp rejects non-string icon
    t.mock.method(App, 'findOne', async () => ({ id: 1, update: async () => ({}) }));
    err = null;
    await updateApp(
      { params: { id: '1' }, body: { icon: 999 } },
      {},
      (e) => (err = e)
    );
    assert.equal(err && err.statusCode, 400);

    // createBookmark rejects missing category via Category.findByPk
    t.mock.method(Category, 'findByPk', async () => null);
    err = null;
    await createBookmark(
      { body: { name: 'BM', url: 'https://b', categoryId: 999 } },
      {},
      (e) => (err = e)
    );
    assert.equal(err && err.statusCode, 400);

    // updateBookmark rejects missing category via Category.findByPk
    t.mock.method(Bookmark, 'findOne', async () => ({ id: 1, update: async () => ({}) }));
    err = null;
    await updateBookmark(
      { params: { id: '1' }, body: { categoryId: 999 } },
      {},
      (e) => (err = e)
    );
    assert.equal(err && err.statusCode, 400);

    // createCategory / updateCategory validate non-empty string name
    err = null;
    await createCategory({ body: { name: '   ' } }, {}, (e) => (err = e));
    assert.equal(err && err.statusCode, 400);

    t.mock.method(Category, 'findOne', async () => ({ id: 1, update: async () => ({}) }));
    err = null;
    await updateCategory({ params: { id: '1' }, body: { name: '' } }, {}, (e) => (err = e));
    assert.equal(err && err.statusCode, 400);
  } finally {
    loadConfig.clearCache();
    for (const f of createdFiles) {
      fs.rmSync(f, { force: true });
    }
  }
});

test('fetchText rejects HTTP when allowHttp is false', async () => {
  await assert.rejects(
    fetchText('http://127.0.0.1:1/version.json', { allowHttp: false }),
    /Disallowed URL scheme/
  );
});

test('fetchText rejects HTTPS to HTTP redirect downgrade when allowHttp is false', async (t) => {
  const seen = [];
  t.mock.method(globalThis, 'fetch', async (url) => {
    seen.push(url);
    return {
      status: 302,
      ok: false,
      headers: { get: (k) => (k.toLowerCase() === 'location' ? 'http://169.254.169.254/latest' : null) },
      body: { cancel: async () => {} },
    };
  });
  await assert.rejects(
    fetchText('https://example.com/version.json', { allowHttp: false }),
    /Disallowed URL scheme/
  );
  assert.deepEqual(seen, ['https://example.com/version.json']);
});

test('getCSS returns empty string instead of error text when flame.css is missing', async (t) => {
  const fsp = require('fs/promises');
  const getCSS = require('../controllers/config/getCSS');
  const err = new Error('ENOENT: no such file');
  err.code = 'ENOENT';
  t.mock.method(fsp, 'readFile', async () => {
    throw err;
  });
  let body = null;
  let status = null;
  const res = {
    status(c) {
      status = c;
      return { json: (b) => (body = b) };
    },
  };
  await getCSS({}, res, assert.ifError);
  assert.equal(status, 200);
  assert.deepEqual(body, { success: true, data: '' });
});

test('restoreConfig preserves appliedConfigMigrations even when backup tries to reset it', async (t) => {
  const File = require('../utils/File');
  const { restoreConfig } = require('../utils/backup/restore');
  loadConfig.setCache({
    customTitle: 'Ignis',
    appliedConfigMigrations: ['calendar-hidden-from-guests-by-default'],
  });
  const write = t.mock.method(File.prototype, 'write', () => {});
  try {
    await restoreConfig({
      customTitle: 'Restored',
      appliedConfigMigrations: [],
    });
    const [written] = write.mock.calls[0].arguments;
    assert.equal(written.customTitle, 'Restored');
    assert.deepEqual(written.appliedConfigMigrations, [
      'calendar-hidden-from-guests-by-default',
    ]);
  } finally {
    loadConfig.clearCache();
  }
});

test('shouldSkipGetRetry skips timeout/abort/network-unreachable errors but retries socket resets', () => {
  assert.equal(shouldSkipGetRetry({ name: 'TimeoutError' }), true);
  assert.equal(shouldSkipGetRetry({ name: 'AbortError' }), true);
  assert.equal(shouldSkipGetRetry({ cause: { code: 'ECONNREFUSED' } }), true);
  assert.equal(shouldSkipGetRetry({ cause: { code: 'ENOTFOUND' } }), true);
  assert.equal(shouldSkipGetRetry({ cause: { code: 'EHOSTUNREACH' } }), true);
  assert.equal(shouldSkipGetRetry({ cause: { code: 'ENETUNREACH' } }), true);
  assert.equal(shouldSkipGetRetry({ code: 'ERR_UNSUPPORTED_PROTOCOL' }), true);
  assert.equal(shouldSkipGetRetry({ cause: { code: 'ECONNRESET' } }), false);
  assert.equal(shouldSkipGetRetry({ cause: { code: 'UND_ERR_SOCKET' } }), false);
});

test('Socket enforces maxClients with close code 1013 and close() shuts down cleanly', async () => {
  const srv = http.createServer();
  const sock = new Socket(srv, { maxClients: 1 });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const url = `ws://127.0.0.1:${srv.address().port}/socket`;
  try {
    const first = new WebSocket(url);
    await new Promise((r) => first.once('open', r));

    const second = new WebSocket(url);
    const secondClose = await new Promise((r) => second.once('close', r));
    assert.equal(secondClose, 1013);
  } finally {
    await sock.close();
    await new Promise((r) => srv.close(r));
  }
});

test('createRotatingAccessLog rotates file when exceeding maxBytes and closes cleanly', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ignis-acclog-'));
  const logFile = path.join(dir, 'access.log');
  try {
    const writer = createRotatingAccessLog({ filePath: logFile, maxBytes: 50 });
    writer.write('a'.repeat(40) + '\n');
    writer.write('b'.repeat(40) + '\n');
    await new Promise((r) => setTimeout(r, 80));
    await writer.close();
    assert.equal(fs.existsSync(logFile), true);
    assert.equal(fs.existsSync(`${logFile}.1`), true);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('getAllAppCategories, getAllCategories, and getWeather use optimized SQLite queries', async (t) => {
  loadConfig.setCache({ useOrdering: 'orderId' });
  const appCatFind = t.mock.method(AppCategory, 'findAll', async () => []);
  const catFind = t.mock.method(Category, 'findAll', async () => []);
  const weatherFind = t.mock.method(Weather, 'findAll', async () => []);
  const res = { status: () => ({ json: () => {} }) };

  try {
    await getAllAppCategories({ isAuthenticated: false }, res, assert.ifError);
    const acOpts = appCatFind.mock.calls[0].arguments[0];
    assert.deepEqual(acOpts.include[0].where, { isPublic: true });
    assert.equal(acOpts.include[0].required, false);

    await getAllCategories({ isAuthenticated: false }, res, assert.ifError);
    const cOpts = catFind.mock.calls[0].arguments[0];
    assert.deepEqual(cOpts.include[0].where, { isPublic: true });
    assert.equal(cOpts.include[0].required, false);
    assert.deepEqual(cOpts.order[1], ['id', 'ASC']);

    await getWeather({ isAuthenticated: true }, res, assert.ifError);
    const wOpts = weatherFind.mock.calls[0].arguments[0];
    assert.deepEqual(wOpts.order, [['id', 'DESC']]);
  } finally {
    loadConfig.clearCache();
  }
});
