const { test, before, after } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { Sequelize, DataTypes } = require('sequelize');

const migration = require('../db/migrations/10_app-categories');
const { appVisibility } = require('../utils/appVisibility');
const { buildAppQuery } = require('../controllers/apps/getAllApps');
const { validateBackup, SCHEMA_VERSION } = require('../utils/backup/validate');
const reorderAppCategories = require('../controllers/appCategories/reorderAppCategories');

test('10_app-categories migration creates table/column idempotently and reverts cleanly', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'flame-appcat-mig-'));
  const sequelize = new Sequelize({
    dialect: 'sqlite',
    storage: path.join(dir, 'db.sqlite'),
    logging: false,
  });
  try {
    const qi = sequelize.getQueryInterface();
    await sequelize.query(
      'CREATE TABLE apps (id INTEGER PRIMARY KEY, name VARCHAR(255))'
    );
    await sequelize.query("INSERT INTO apps (name) VALUES ('ExistingApp')");

    await migration.up(qi);
    // Re-running up must be idempotent
    await migration.up(qi);

    const tables = await qi.showAllTables();
    assert.ok(tables.includes('app_categories'));

    const cols = await qi.describeTable('apps');
    assert.ok('categoryId' in cols);
    assert.strictEqual(cols.categoryId.allowNull, true);

    const indexes = await qi.showIndex('apps');
    assert.ok(indexes.some((i) => i.name === 'apps_category_id'));

    const [rows] = await sequelize.query('SELECT categoryId FROM apps');
    assert.strictEqual(rows[0].categoryId, null);

    await migration.down(qi);
    assert.ok(!('categoryId' in (await qi.describeTable('apps'))));
    assert.ok(!(await qi.showAllTables()).includes('app_categories'));
  } finally {
    await sequelize.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

let db, A, AC;

before(async () => {
  db = new Sequelize({ dialect: 'sqlite', storage: ':memory:', logging: false });
  AC = db.define(
    'AppCategory',
    {
      name: DataTypes.STRING,
      isPublic: { type: DataTypes.INTEGER, defaultValue: 1 },
      isPinned: { type: DataTypes.BOOLEAN, defaultValue: true },
      orderId: DataTypes.INTEGER,
    },
    { tableName: 'app_categories' }
  );
  A = db.define(
    'App',
    {
      name: DataTypes.STRING,
      categoryId: { type: DataTypes.INTEGER, allowNull: true, defaultValue: null },
      isPublic: { type: DataTypes.INTEGER, defaultValue: 1 },
      orderId: DataTypes.INTEGER,
    },
    { tableName: 'apps' }
  );
  AC.hasMany(A, { foreignKey: 'categoryId', as: 'apps' });
  A.belongsTo(AC, { foreignKey: 'categoryId', as: 'category' });
  await db.sync();

  const wan = await AC.create({ name: 'WAN', isPublic: 1, orderId: 1 });
  const priv = await AC.create({ name: 'Internal', isPublic: 0, orderId: 2 });
  await A.bulkCreate([
    { name: 'b-wan', categoryId: wan.id, isPublic: 1, orderId: 2 },
    { name: 'A-wan', categoryId: wan.id, isPublic: 1, orderId: 1 },
    { name: 'hidden-wan', categoryId: wan.id, isPublic: 0, orderId: 3 },
    { name: 'leaky-in-private', categoryId: priv.id, isPublic: 1, orderId: 4 },
    { name: 'uncategorized-public', categoryId: null, isPublic: 1, orderId: 5 },
    { name: 'uncategorized-private', categoryId: null, isPublic: 0, orderId: 6 },
  ]);
});

after(() => db.close());

const names = (rows) => rows.map((r) => r.name);

test('guest sees public uncategorized apps and public apps in public categories, name-ordered', async () => {
  const rows = await A.findAll(buildAppQuery(false, 'name', AC));
  assert.deepStrictEqual(names(rows), ['A-wan', 'b-wan', 'uncategorized-public']);
});

test('guest ordering by orderId works with app_categories join', async () => {
  const rows = await A.findAll(buildAppQuery(false, 'orderId', AC));
  assert.deepStrictEqual(names(rows), ['A-wan', 'b-wan', 'uncategorized-public']);
});

test('authenticated user sees all apps including private categories', async () => {
  const rows = await A.findAll(buildAppQuery(true, 'orderId', AC));
  assert.strictEqual(rows.length, 6);
  assert.ok(names(rows).includes('leaky-in-private'));
  assert.ok(names(rows).includes('uncategorized-private'));
});

test('single app guest visibility hides apps in private categories but allows uncategorized', async () => {
  const leaky = await A.findOne({ where: { name: 'leaky-in-private' } });
  const uncat = await A.findOne({ where: { name: 'uncategorized-public' } });
  const wanApp = await A.findOne({ where: { name: 'b-wan' } });
  const find = (id, isAuth) => {
    const { where, include } = appVisibility(isAuth, AC);
    return A.findOne({ where: { id, ...where }, include });
  };
  assert.strictEqual(await find(leaky.id, false), null);
  assert.ok(await find(uncat.id, false));
  assert.ok(await find(wanApp.id, false));
  assert.ok(await find(leaky.id, true));
});

test('validateBackup accepts valid appCategories and rejects non-array appCategories', () => {
  assert.deepStrictEqual(
    validateBackup({
      flameBackup: true,
      schemaVersion: SCHEMA_VERSION,
      data: { appCategories: [{ id: 1, name: 'WAN' }], apps: [] },
    }),
    { ok: true }
  );
  assert.strictEqual(
    validateBackup({
      flameBackup: true,
      schemaVersion: SCHEMA_VERSION,
      data: { appCategories: 'not-an-array' },
    }).ok,
    false
  );
});

test('reorderAppCategories rejects non-array payloads with 400', async () => {
  let err;
  await reorderAppCategories(
    { body: { categories: 'bad' } },
    { status: () => ({ json: () => {} }) },
    (e) => {
      err = e;
    }
  );
  assert.ok(err);
  assert.strictEqual(err.statusCode, 400);
});
