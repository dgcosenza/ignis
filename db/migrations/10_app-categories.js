const { DataTypes } = require('sequelize');
const { INTEGER, STRING, BOOLEAN, DATE } = DataTypes;

// Native Application Categories:
// - Creates `app_categories` table (mirroring `categories`)
// - Adds nullable `categoryId` column and index to `apps`
// Written idempotently so upgrades on existing SQLite databases are safe.
const up = async (query) => {
  const existingTables = await query.showAllTables();
  const tableNames = existingTables.map((t) =>
    typeof t === 'string' ? t : t.tableName || ''
  );

  if (!tableNames.includes('app_categories')) {
    await query.createTable('app_categories', {
      id: {
        type: INTEGER,
        allowNull: false,
        primaryKey: true,
        autoIncrement: true,
      },
      name: {
        type: STRING,
        allowNull: false,
      },
      isPinned: {
        type: BOOLEAN,
        defaultValue: false,
      },
      orderId: {
        type: INTEGER,
        allowNull: true,
        defaultValue: null,
      },
      isPublic: {
        type: INTEGER,
        allowNull: true,
        defaultValue: 1,
      },
      createdAt: {
        type: DATE,
        allowNull: false,
      },
      updatedAt: {
        type: DATE,
        allowNull: false,
      },
    });
  }

  const appColumns = await query.describeTable('apps');
  if (!('categoryId' in appColumns)) {
    await query.addColumn('apps', 'categoryId', {
      type: INTEGER,
      allowNull: true,
      defaultValue: null,
    });
  }

  const appIndexes = await query.showIndex('apps');
  if (!appIndexes.some((idx) => idx.name === 'apps_category_id')) {
    await query.addIndex('apps', ['categoryId'], {
      name: 'apps_category_id',
    });
  }
};

const down = async (query) => {
  const appIndexes = await query.showIndex('apps');
  if (appIndexes.some((idx) => idx.name === 'apps_category_id')) {
    await query.removeIndex('apps', 'apps_category_id');
  }

  const appColumns = await query.describeTable('apps');
  if ('categoryId' in appColumns) {
    await query.removeColumn('apps', 'categoryId');
  }

  const existingTables = await query.showAllTables();
  const tableNames = existingTables.map((t) =>
    typeof t === 'string' ? t : t.tableName || ''
  );
  if (tableNames.includes('app_categories')) {
    await query.dropTable('app_categories');
  }
};

module.exports = { up, down };
