'use strict';

const { DataTypes } = require('sequelize');
const { INTEGER, TEXT } = DataTypes;

// Persistent SQLite WAL authentication hardening tables:
// - `auth_rate_limits`: sliding-window failed login/validation timestamps per normalized IP / IPv6 /64 prefix
// - `auth_revoked_sessions`: restart-persistent revoked session JTIs until expiry
// Written idempotently so upgrades and rollbacks are safe.
const getTableNames = async (query) => {
  const tables = await query.showAllTables();
  return tables.map((t) => (typeof t === 'string' ? t : t.tableName || ''));
};

const up = async (query) => {
  const tableNames = await getTableNames(query);

  if (!tableNames.includes('auth_rate_limits')) {
    await query.createTable('auth_rate_limits', {
      id: {
        type: INTEGER,
        allowNull: false,
        primaryKey: true,
        autoIncrement: true,
      },
      ip: {
        type: TEXT,
        allowNull: false,
      },
      ts: {
        type: INTEGER,
        allowNull: false,
      },
    });
  }

  const rateIndexes = await query.showIndex('auth_rate_limits');
  if (!rateIndexes.some((idx) => idx.name === 'auth_rate_limits_ip_ts')) {
    await query.addIndex('auth_rate_limits', ['ip', 'ts'], {
      name: 'auth_rate_limits_ip_ts',
    });
  }

  if (!tableNames.includes('auth_revoked_sessions')) {
    await query.createTable('auth_revoked_sessions', {
      jti: {
        type: TEXT,
        allowNull: false,
        primaryKey: true,
      },
      exp: {
        type: INTEGER,
        allowNull: false,
      },
    });
  }

  const revokedIndexes = await query.showIndex('auth_revoked_sessions');
  if (!revokedIndexes.some((idx) => idx.name === 'auth_revoked_sessions_exp')) {
    await query.addIndex('auth_revoked_sessions', ['exp'], {
      name: 'auth_revoked_sessions_exp',
    });
  }
};

const down = async (query) => {
  const tableNames = await getTableNames(query);

  if (tableNames.includes('auth_revoked_sessions')) {
    const revokedIndexes = await query.showIndex('auth_revoked_sessions');
    if (
      revokedIndexes.some((idx) => idx.name === 'auth_revoked_sessions_exp')
    ) {
      await query.removeIndex(
        'auth_revoked_sessions',
        'auth_revoked_sessions_exp'
      );
    }
    await query.dropTable('auth_revoked_sessions');
  }

  if (tableNames.includes('auth_rate_limits')) {
    const rateIndexes = await query.showIndex('auth_rate_limits');
    if (rateIndexes.some((idx) => idx.name === 'auth_rate_limits_ip_ts')) {
      await query.removeIndex('auth_rate_limits', 'auth_rate_limits_ip_ts');
    }
    await query.dropTable('auth_rate_limits');
  }
};

module.exports = { up, down };
