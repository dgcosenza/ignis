'use strict';

const { DataTypes } = require('sequelize');
const { INTEGER, TEXT } = DataTypes;

// Persistent SQLite WAL tables for optional email login alias, optional RFC 6238
// TOTP 2FA (encrypted at rest with atomic replay protection), WebAuthn Passkeys,
// single-use WebAuthn challenges, and pending MFA session lockout tracking.
// Written idempotently so upgrades and rollbacks are safe.
const getTableNames = async (query) => {
  const tables = await query.showAllTables();
  return tables.map((t) => (typeof t === 'string' ? t : t.tableName || ''));
};

const up = async (query) => {
  const tableNames = await getTableNames(query);

  if (!tableNames.includes('auth_profile')) {
    await query.createTable('auth_profile', {
      id: {
        type: INTEGER,
        allowNull: false,
        primaryKey: true,
        defaultValue: 1,
      },
      email: {
        type: TEXT,
        allowNull: true,
      },
      passkey_user_id: {
        type: TEXT,
        allowNull: false,
      },
      totp_enabled: {
        type: INTEGER,
        allowNull: false,
        defaultValue: 0,
      },
      totp_secret_enc: {
        type: TEXT,
        allowNull: true,
      },
      totp_pending_secret_enc: {
        type: TEXT,
        allowNull: true,
      },
      totp_last_step: {
        type: INTEGER,
        allowNull: true,
      },
      recovery_codes_json: {
        type: TEXT,
        allowNull: false,
        defaultValue: '[]',
      },
      updated_at: {
        type: INTEGER,
        allowNull: false,
      },
    });
  }

  if (!tableNames.includes('webauthn_credentials')) {
    await query.createTable('webauthn_credentials', {
      id: {
        type: TEXT,
        allowNull: false,
        primaryKey: true,
      },
      name: {
        type: TEXT,
        allowNull: false,
      },
      public_key: {
        type: TEXT,
        allowNull: false,
      },
      counter: {
        type: INTEGER,
        allowNull: false,
        defaultValue: 0,
      },
      device_type: {
        type: TEXT,
        allowNull: false,
        defaultValue: 'singleDevice',
      },
      backed_up: {
        type: INTEGER,
        allowNull: false,
        defaultValue: 0,
      },
      transports: {
        type: TEXT,
        allowNull: false,
        defaultValue: '[]',
      },
      aaguid: {
        type: TEXT,
        allowNull: false,
        defaultValue: '00000000-0000-0000-0000-000000000000',
      },
      created_at: {
        type: INTEGER,
        allowNull: false,
      },
      last_used_at: {
        type: INTEGER,
        allowNull: true,
      },
    });
  }

  if (!tableNames.includes('webauthn_challenges')) {
    await query.createTable('webauthn_challenges', {
      id: {
        type: TEXT,
        allowNull: false,
        primaryKey: true,
      },
      kind: {
        type: TEXT,
        allowNull: false,
      },
      challenge: {
        type: TEXT,
        allowNull: false,
      },
      rp_id: {
        type: TEXT,
        allowNull: false,
      },
      origin: {
        type: TEXT,
        allowNull: false,
      },
      expected_uv: {
        type: TEXT,
        allowNull: false,
        defaultValue: 'preferred',
      },
      duration: {
        type: TEXT,
        allowNull: true,
      },
      expires_at: {
        type: INTEGER,
        allowNull: false,
      },
    });
  }

  const challengeIndexes = await query.showIndex('webauthn_challenges');
  if (
    !challengeIndexes.some(
      (idx) => idx.name === 'webauthn_challenges_expires_at'
    )
  ) {
    await query.addIndex('webauthn_challenges', ['expires_at'], {
      name: 'webauthn_challenges_expires_at',
    });
  }

  if (!tableNames.includes('auth_mfa_pending')) {
    await query.createTable('auth_mfa_pending', {
      jti: {
        type: TEXT,
        allowNull: false,
        primaryKey: true,
      },
      attempts: {
        type: INTEGER,
        allowNull: false,
        defaultValue: 0,
      },
      duration: {
        type: TEXT,
        allowNull: false,
        defaultValue: '7d',
      },
      expires_at: {
        type: INTEGER,
        allowNull: false,
      },
    });
  }

  const mfaIndexes = await query.showIndex('auth_mfa_pending');
  if (!mfaIndexes.some((idx) => idx.name === 'auth_mfa_pending_expires_at')) {
    await query.addIndex('auth_mfa_pending', ['expires_at'], {
      name: 'auth_mfa_pending_expires_at',
    });
  }
};

const down = async (query) => {
  const tableNames = await getTableNames(query);

  if (tableNames.includes('auth_mfa_pending')) {
    const mfaIndexes = await query.showIndex('auth_mfa_pending');
    if (mfaIndexes.some((idx) => idx.name === 'auth_mfa_pending_expires_at')) {
      await query.removeIndex(
        'auth_mfa_pending',
        'auth_mfa_pending_expires_at'
      );
    }
    await query.dropTable('auth_mfa_pending');
  }

  if (tableNames.includes('webauthn_challenges')) {
    const challengeIndexes = await query.showIndex('webauthn_challenges');
    if (
      challengeIndexes.some(
        (idx) => idx.name === 'webauthn_challenges_expires_at'
      )
    ) {
      await query.removeIndex(
        'webauthn_challenges',
        'webauthn_challenges_expires_at'
      );
    }
    await query.dropTable('webauthn_challenges');
  }

  if (tableNames.includes('webauthn_credentials')) {
    await query.dropTable('webauthn_credentials');
  }

  if (tableNames.includes('auth_profile')) {
    await query.dropTable('auth_profile');
  }
};

module.exports = { up, down };
