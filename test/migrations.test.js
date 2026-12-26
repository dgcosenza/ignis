const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { Sequelize } = require('sequelize');

// The full migration set can't run against a scratch DB: earlier migrations use
// the global models (./data/db.sqlite) and cwd-relative data/ files. The real
// full-set run is covered by connectDB; here 08 is exercised in isolation on a
// temp SQLite file with a minimal apps table.
const migration = require('../db/migrations/08_app-source');

test('08_app-source adds and removes apps.source', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'flame-mig-'));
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
    await sequelize.query("INSERT INTO apps (name) VALUES ('legacy')");
    await migration.up(qi);

    const cols = await qi.describeTable('apps');
    assert.ok('source' in cols);
    assert.strictEqual(cols.source.allowNull, true);
    assert.ok(
      (await qi.showIndex('apps')).some((i) => i.name === 'apps_source')
    );

    // existing rows get source NULL (= manual)
    const [rows] = await sequelize.query('SELECT source FROM apps');
    assert.strictEqual(rows[0].source, null);

    await migration.down(qi);
    assert.ok(!('source' in (await qi.describeTable('apps'))));
  } finally {
    await sequelize.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

const queryIndexesMigration = require('../db/migrations/11_query-indexes');

test('11_query-indexes creates and removes dashboard query indexes idempotently', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ignis-idx-mig-'));
  const sequelize = new Sequelize({
    dialect: 'sqlite',
    storage: path.join(dir, 'db.sqlite'),
    logging: false,
  });
  try {
    const qi = sequelize.getQueryInterface();
    await sequelize.query(
      'CREATE TABLE apps (id INTEGER PRIMARY KEY, isPublic INTEGER, orderId INTEGER, statusCheckEnabled INTEGER)'
    );
    await sequelize.query(
      'CREATE TABLE app_categories (id INTEGER PRIMARY KEY, isPublic INTEGER, orderId INTEGER)'
    );
    await sequelize.query(
      'CREATE TABLE categories (id INTEGER PRIMARY KEY, isPublic INTEGER, orderId INTEGER)'
    );

    await queryIndexesMigration.up(qi);
    // Re-running up must be idempotent.
    await queryIndexesMigration.up(qi);

    const appIdx = (await qi.showIndex('apps')).map((i) => i.name);
    const appCatIdx = (await qi.showIndex('app_categories')).map((i) => i.name);
    const catIdx = (await qi.showIndex('categories')).map((i) => i.name);

    assert.ok(appIdx.includes('apps_public_order'));
    assert.ok(appIdx.includes('apps_status_check'));
    assert.ok(appCatIdx.includes('app_categories_public_order'));
    assert.ok(catIdx.includes('categories_public_order'));

    await queryIndexesMigration.down(qi);
    // Re-running down must be idempotent.
    await queryIndexesMigration.down(qi);

    assert.ok(
      !(await qi.showIndex('apps')).some(
        (i) => i.name === 'apps_public_order' || i.name === 'apps_status_check'
      )
    );
    assert.ok(
      !(await qi.showIndex('app_categories')).some(
        (i) => i.name === 'app_categories_public_order'
      )
    );
    assert.ok(
      !(await qi.showIndex('categories')).some(
        (i) => i.name === 'categories_public_order'
      )
    );
  } finally {
    await sequelize.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
