'use strict';

const crypto = require('crypto');
const Logger = require('./Logger');
const {
  MAX_INPUT_BYTES,
  parseArgon2idHash,
  hashArgon2id,
} = require('./argon2id');

const defaultLogger = new Logger();

const DEFAULT_PASSWORDS = new Set(['flame_password', 'ignis_password']);

// Startup-prepared credential state:
// - `phcHash`: RFC 9106 Argon2id PHC hash used for every login verification.
// - `bindingMaterial`: non-plaintext deterministic material mixed into JWT `pwf`
//   so changing PASSWORD_HASH or PASSWORD invalidates previously issued tokens.
let initializedState = null;

// Runtime fallback cache used only when a caller sets process.env.PASSWORD
// directly without running server startup initialization (e.g. unit tests).
let runtimeLegacyCache = {
  digestHex: null,
  phcHash: null,
};

const LEGACY_BINDING_SALT = Buffer.from('ignis-legacy-binding-v1', 'utf8');
const RUNTIME_CACHE_SALT = crypto.randomBytes(16);
const SCRYPT_OPTIONS = { N: 16384, r: 8, p: 1 };

const legacyBindingDigest = (plaintext) =>
  crypto
    .scryptSync(String(plaintext), LEGACY_BINDING_SALT, 32, SCRYPT_OPTIONS)
    .toString('base64url');

const initializePasswordAuth = async (
  env = process.env,
  logger = defaultLogger
) => {
  const rawHash =
    env && typeof env.PASSWORD_HASH === 'string'
      ? env.PASSWORD_HASH.trim()
      : '';

  if (rawHash) {
    try {
      parseArgon2idHash(rawHash);
    } catch (err) {
      throw new Error(
        `FATAL: PASSWORD_HASH is not a valid Argon2id PHC hash (${err.message}). Refusing to start.`
      );
    }

    initializedState = {
      mode: 'hash',
      phcHash: rawHash,
      bindingMaterial: `hash:${rawHash}`,
    };
    runtimeLegacyCache = { digestHex: null, phcHash: null };

    // Remove credential env vars from process.env after loading into memory so
    // PASSWORD_HASH takes precedence and no plaintext PASSWORD remains in env.
    if (env && 'PASSWORD' in env) {
      delete env.PASSWORD;
    }
    if (env && 'PASSWORD_HASH' in env) {
      delete env.PASSWORD_HASH;
    }

    logger.log(
      'Authentication initialized from Argon2id PASSWORD_HASH (zero plaintext password in memory).'
    );
    return { mode: 'hash' };
  }

  let rawPlain =
    env && typeof env.PASSWORD === 'string' ? env.PASSWORD : '';

  if (!rawPlain) {
    throw new Error(
      'FATAL: Neither PASSWORD_HASH nor PASSWORD is set. Refusing to start.'
    );
  }

  if (Buffer.byteLength(rawPlain, 'utf8') > MAX_INPUT_BYTES) {
    throw new Error(
      `FATAL: PASSWORD exceeds maximum supported length (${MAX_INPUT_BYTES} bytes). Refusing to start.`
    );
  }

  const isDefault = DEFAULT_PASSWORDS.has(rawPlain);
  if (isDefault) {
    logger.log(
      '============================================================',
      'WARNING'
    );
    logger.log(
      'SECURITY WARNING: Ignis is using a default password.',
      'WARNING'
    );
    logger.log(
      'Set a strong, unique PASSWORD_HASH_FILE or PASSWORD before exposing Ignis to any network.',
      'WARNING'
    );
    logger.log(
      '============================================================',
      'WARNING'
    );
  }

  // Hash legacy plaintext once at startup with Argon2id + CSPRNG salt and
  // immediately discard the plaintext reference from env and local scope.
  const phcHash = await hashArgon2id(rawPlain);
  const bindingMaterial = `scrypt:${legacyBindingDigest(rawPlain)}`;
  rawPlain = '';

  initializedState = {
    mode: 'legacy',
    phcHash,
    bindingMaterial,
  };
  runtimeLegacyCache = { digestHex: null, phcHash: null };

  if (env && 'PASSWORD' in env) {
    delete env.PASSWORD;
  }

  logger.log(
    'Legacy PASSWORD hashed into memory with Argon2id and cleared from process.env. Consider switching to PASSWORD_HASH_FILE.'
  );
  return { mode: 'legacy', isDefault };
};

const resolveActivePasswordHash = async (env = process.env) => {
  const envHash =
    env && typeof env.PASSWORD_HASH === 'string'
      ? env.PASSWORD_HASH.trim()
      : '';

  if (envHash) {
    try {
      parseArgon2idHash(envHash);
      return envHash;
    } catch {
      return null;
    }
  }

  const envPlain =
    env && typeof env.PASSWORD === 'string' ? env.PASSWORD : '';

  if (envPlain) {
    if (Buffer.byteLength(envPlain, 'utf8') > MAX_INPUT_BYTES) {
      return null;
    }
    const digestHex = crypto
      .scryptSync(envPlain, RUNTIME_CACHE_SALT, 32, SCRYPT_OPTIONS)
      .toString('hex');

    if (runtimeLegacyCache.digestHex !== digestHex) {
      const phcHash = await hashArgon2id(envPlain);
      runtimeLegacyCache = { digestHex, phcHash };
    }
    return runtimeLegacyCache.phcHash;
  }

  if (initializedState && initializedState.phcHash) {
    return initializedState.phcHash;
  }

  return null;
};

const getCredentialBindingMaterial = (env = process.env) => {
  const envHash =
    env && typeof env.PASSWORD_HASH === 'string'
      ? env.PASSWORD_HASH.trim()
      : '';
  if (envHash) {
    return `hash:${envHash}`;
  }

  const envPlain =
    env && typeof env.PASSWORD === 'string' ? env.PASSWORD : '';
  if (envPlain) {
    return `scrypt:${legacyBindingDigest(envPlain)}`;
  }

  if (initializedState && initializedState.bindingMaterial) {
    return initializedState.bindingMaterial;
  }

  return '';
};

const getAuthMode = () => (initializedState ? initializedState.mode : null);

const resetPasswordAuthState = () => {
  initializedState = null;
  runtimeLegacyCache = { digestHex: null, phcHash: null };
};

module.exports = {
  initializePasswordAuth,
  resolveActivePasswordHash,
  getCredentialBindingMaterial,
  getAuthMode,
  resetPasswordAuthState,
};
