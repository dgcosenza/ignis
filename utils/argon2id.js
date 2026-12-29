'use strict';

const crypto = require('crypto');
const { promisify } = require('util');

const argon2Async = promisify(crypto.argon2);

// RFC 9106 Argon2id defaults: 64 MiB memory, 4 passes, 1 lane, 32-byte tag, 16-byte CSPRNG salt.
const DEFAULT_MEMORY = 65536;
const DEFAULT_PASSES = 4;
const DEFAULT_PARALLELISM = 1;
const DEFAULT_TAG_LENGTH = 32;
const DEFAULT_SALT_LENGTH = 16;

// Strict safety bounds enforced when parsing or generating PHC hashes to prevent
// weak parameters or memory-exhaustion DoS via maliciously crafted hashes.
const MIN_MEMORY = 8192;
const MAX_MEMORY = 262144;
const MIN_PASSES = 1;
const MAX_PASSES = 16;
const MIN_PARALLELISM = 1;
const MAX_PARALLELISM = 4;
const MIN_SALT_LENGTH = 8;
const MAX_SALT_LENGTH = 64;
const MIN_TAG_LENGTH = 16;
const MAX_TAG_LENGTH = 64;
const MAX_INPUT_BYTES = 256;
const MAX_PASSWORD_BYTES = MAX_INPUT_BYTES;
const MAX_PHC_LENGTH = 512;

// Concurrency semaphore defaults tuned for 256 MiB containers (2 * 64 MiB = 128 MiB peak).
const DEFAULT_MAX_CONCURRENCY = 2;
const MIN_CONCURRENCY = 1;
const MAX_CONCURRENCY = 8;
const DEFAULT_MAX_WAITERS = 16;
const DEFAULT_RETRY_AFTER_SEC = 2;

// Pre-computed valid PHC hash (m=65536,t=4,p=1 over a non-secret placeholder)
// used to equalize response latency on unknown usernames or invalid inputs so
// attackers cannot enumerate usernames via timing side-channels.
const DUMMY_ARGON2ID_HASH =
  '$argon2id$v=19$m=65536,t=4,p=1$aWduaXMtZHVtbXktc2FsdA$gMRED7CsHeP3pQ1E6wuewjtXnW1XCjREneg6haHysig';
const DUMMY_CANDIDATE = 'ignis-constant-time-dummy-input';

const PHC_B64_RE = /^[A-Za-z0-9+/]+$/;
const PHC_PARAMS_RE = /^m=(\d+),t=(\d+),p=(\d+)$/;

const assertNativeArgon2 = () => {
  if (
    typeof crypto.argon2 !== 'function' ||
    typeof crypto.argon2Sync !== 'function'
  ) {
    throw new Error(
      'Native crypto.argon2 is not available in this Node.js runtime'
    );
  }
};

const encodePhcBase64 = (buf) => buf.toString('base64').replace(/=+$/, '');

const decodePhcBase64 = (str) => {
  if (typeof str !== 'string' || str.length === 0 || str.length % 4 === 1) {
    return null;
  }
  if (!PHC_B64_RE.test(str)) {
    return null;
  }
  const buf = Buffer.from(str, 'base64');
  // Reject non-canonical trailing bits by verifying round-trip encoding.
  if (encodePhcBase64(buf) !== str) {
    return null;
  }
  return buf;
};

const assertIntInRange = (name, value, min, max) => {
  if (!Number.isSafeInteger(value) || value < min || value > max) {
    throw new RangeError(
      `Invalid Argon2id ${name}: expected integer in ${min}..${max}`
    );
  }
};

const parseArgon2idHash = (phcHash) => {
  if (
    typeof phcHash !== 'string' ||
    phcHash.length === 0 ||
    phcHash.length > MAX_PHC_LENGTH
  ) {
    throw new Error('Invalid Argon2id PHC hash: must be a non-empty string');
  }
  if (/[\s\x00-\x1f\x7f]/.test(phcHash)) {
    throw new Error(
      'Invalid Argon2id PHC hash: contains whitespace or control characters'
    );
  }

  const parts = phcHash.split('$');
  if (parts.length !== 6 || parts[0] !== '') {
    throw new Error('Invalid Argon2id PHC hash format');
  }

  const [, algorithm, versionPart, paramsPart, saltB64, hashB64] = parts;
  if (algorithm !== 'argon2id') {
    throw new Error(`Unsupported Argon2 algorithm: ${algorithm}`);
  }
  if (versionPart !== 'v=19') {
    throw new Error(`Unsupported Argon2 version: ${versionPart}`);
  }

  const paramMatch = PHC_PARAMS_RE.exec(paramsPart);
  if (!paramMatch) {
    throw new Error('Invalid Argon2id parameter segment');
  }

  const memory = Number(paramMatch[1]);
  const passes = Number(paramMatch[2]);
  const parallelism = Number(paramMatch[3]);

  assertIntInRange('memory', memory, MIN_MEMORY, MAX_MEMORY);
  assertIntInRange('passes', passes, MIN_PASSES, MAX_PASSES);
  assertIntInRange('parallelism', parallelism, MIN_PARALLELISM, MAX_PARALLELISM);

  const salt = decodePhcBase64(saltB64);
  if (!salt || salt.length < MIN_SALT_LENGTH || salt.length > MAX_SALT_LENGTH) {
    throw new Error(
      `Invalid Argon2id salt: expected ${MIN_SALT_LENGTH}..${MAX_SALT_LENGTH} bytes`
    );
  }

  const hash = decodePhcBase64(hashB64);
  if (!hash || hash.length < MIN_TAG_LENGTH || hash.length > MAX_TAG_LENGTH) {
    throw new Error(
      `Invalid Argon2id hash: expected ${MIN_TAG_LENGTH}..${MAX_TAG_LENGTH} bytes`
    );
  }

  return {
    algorithm: 'argon2id',
    version: 19,
    memory,
    passes,
    parallelism,
    salt,
    hash,
    tagLength: hash.length,
  };
};

const isValidArgon2idHash = (phcHash) => {
  try {
    parseArgon2idHash(phcHash);
    return true;
  } catch {
    return false;
  }
};

const normalizeHashOptions = (password, options = {}) => {
  assertNativeArgon2();

  if (typeof password !== 'string' || password.length === 0) {
    throw new Error('Password must be a non-empty string');
  }
  const message = Buffer.from(password, 'utf8');
  if (message.length > MAX_PASSWORD_BYTES) {
    throw new Error(
      `Password exceeds maximum supported length (${MAX_PASSWORD_BYTES} bytes)`
    );
  }

  const memory =
    options.memory !== undefined ? options.memory : DEFAULT_MEMORY;
  const passes =
    options.passes !== undefined ? options.passes : DEFAULT_PASSES;
  const parallelism =
    options.parallelism !== undefined
      ? options.parallelism
      : DEFAULT_PARALLELISM;
  const tagLength =
    options.tagLength !== undefined ? options.tagLength : DEFAULT_TAG_LENGTH;

  assertIntInRange('memory', memory, MIN_MEMORY, MAX_MEMORY);
  assertIntInRange('passes', passes, MIN_PASSES, MAX_PASSES);
  assertIntInRange('parallelism', parallelism, MIN_PARALLELISM, MAX_PARALLELISM);
  assertIntInRange('tagLength', tagLength, MIN_TAG_LENGTH, MAX_TAG_LENGTH);

  let salt;
  if (options.salt !== undefined) {
    salt = Buffer.isBuffer(options.salt)
      ? options.salt
      : Buffer.from(options.salt);
    if (salt.length < MIN_SALT_LENGTH || salt.length > MAX_SALT_LENGTH) {
      throw new RangeError(
        `Invalid Argon2id salt length: expected ${MIN_SALT_LENGTH}..${MAX_SALT_LENGTH} bytes`
      );
    }
  } else {
    salt = crypto.randomBytes(DEFAULT_SALT_LENGTH);
  }

  return { message, nonce: salt, memory, passes, parallelism, tagLength };
};

const formatPhcString = ({ memory, passes, parallelism, nonce }, derived) =>
  `$argon2id$v=19$m=${memory},t=${passes},p=${parallelism}$${encodePhcBase64(
    nonce
  )}$${encodePhcBase64(derived)}`;

const hashArgon2id = async (password, options = {}) => {
  const params = normalizeHashOptions(password, options);
  const derived = await argon2Async('argon2id', params);
  return formatPhcString(params, derived);
};

const hashArgon2idSync = (password, options = {}) => {
  const params = normalizeHashOptions(password, options);
  const derived = crypto.argon2Sync('argon2id', params);
  return formatPhcString(params, derived);
};

const verifyArgon2id = async (password, phcHash) => {
  assertNativeArgon2();

  if (typeof password !== 'string' || password.length === 0) {
    return false;
  }
  const message = Buffer.from(password, 'utf8');
  if (message.length > MAX_PASSWORD_BYTES) {
    return false;
  }

  let parsed;
  try {
    parsed = parseArgon2idHash(phcHash);
  } catch {
    return false;
  }

  const derived = await argon2Async('argon2id', {
    message,
    nonce: parsed.salt,
    parallelism: parsed.parallelism,
    tagLength: parsed.tagLength,
    memory: parsed.memory,
    passes: parsed.passes,
  });

  return (
    derived.length === parsed.hash.length &&
    crypto.timingSafeEqual(derived, parsed.hash)
  );
};

class Argon2BusyError extends Error {
  constructor(
    message = 'Authentication service temporarily busy. Please try again shortly.',
    retryAfter = DEFAULT_RETRY_AFTER_SEC
  ) {
    super(message);
    this.name = 'Argon2BusyError';
    this.code = 'ARGON2_BUSY';
    this.statusCode = 503;
    this.retryAfter = retryAfter;
  }
}

const getArgon2MaxConcurrency = (env = process.env) => {
  if (!env || env.ARGON2_MAX_CONCURRENCY === undefined) {
    return DEFAULT_MAX_CONCURRENCY;
  }
  const raw = String(env.ARGON2_MAX_CONCURRENCY).trim();
  if (!raw || !/^-?\d+$/.test(raw)) {
    return DEFAULT_MAX_CONCURRENCY;
  }
  const parsed = Number(raw);
  if (!Number.isSafeInteger(parsed)) {
    return DEFAULT_MAX_CONCURRENCY;
  }
  return Math.min(MAX_CONCURRENCY, Math.max(MIN_CONCURRENCY, parsed));
};

const createArgon2Semaphore = ({
  maxConcurrency = () => getArgon2MaxConcurrency(),
  maxWaiters = DEFAULT_MAX_WAITERS,
  retryAfterSec = DEFAULT_RETRY_AFTER_SEC,
} = {}) => {
  let active = 0;
  const waiters = [];

  const resolveLimit = () => {
    const raw =
      typeof maxConcurrency === 'function' ? maxConcurrency() : maxConcurrency;
    if (!Number.isSafeInteger(raw)) return DEFAULT_MAX_CONCURRENCY;
    return Math.min(MAX_CONCURRENCY, Math.max(MIN_CONCURRENCY, raw));
  };

  const release = () => {
    const limit = resolveLimit();
    if (active > limit) {
      active = Math.max(0, active - 1);
      return;
    }
    if (waiters.length > 0 && active <= limit) {
      const next = waiters.shift();
      next();
      return;
    }
    active = Math.max(0, active - 1);
  };

  const acquire = async () => {
    const limit = resolveLimit();
    if (active < limit) {
      active += 1;
      let released = false;
      return () => {
        if (released) return;
        released = true;
        release();
      };
    }

    if (waiters.length >= maxWaiters) {
      throw new Argon2BusyError(
        'Authentication service temporarily busy. Please try again shortly.',
        retryAfterSec
      );
    }

    await new Promise((resolve) => {
      waiters.push(resolve);
    });

    let released = false;
    return () => {
      if (released) return;
      released = true;
      release();
    };
  };

  const run = async (fn) => {
    const done = await acquire();
    try {
      return await fn();
    } finally {
      done();
    }
  };

  const getState = () => ({
    active,
    queued: waiters.length,
    maxConcurrency: resolveLimit(),
    maxWaiters,
  });

  return { acquire, run, getState };
};

const defaultSemaphore = createArgon2Semaphore();

// Constant-time login verifier: always executes Argon2id inside the bounded
// concurrency semaphore (falling back to DUMMY_ARGON2ID_HASH when username
// fails, hash is absent, or password is empty / oversized > 256 bytes).
const verifyPasswordConstantTime = async (
  candidatePassword,
  targetHash,
  { runDummy = false, semaphore = defaultSemaphore } = {}
) => {
  const usableCandidate =
    typeof candidatePassword === 'string' &&
    candidatePassword.length > 0 &&
    Buffer.byteLength(candidatePassword, 'utf8') <= MAX_PASSWORD_BYTES;

  const usableTarget = !runDummy && isValidArgon2idHash(targetHash);

  return semaphore.run(async () => {
    if (usableCandidate && usableTarget) {
      return verifyArgon2id(candidatePassword, targetHash);
    }
    await verifyArgon2id(DUMMY_CANDIDATE, DUMMY_ARGON2ID_HASH);
    return false;
  });
};

module.exports = {
  DEFAULT_MEMORY,
  DEFAULT_PASSES,
  DEFAULT_PARALLELISM,
  DEFAULT_TAG_LENGTH,
  DEFAULT_SALT_LENGTH,
  MIN_MEMORY,
  MAX_MEMORY,
  MIN_PASSES,
  MAX_PASSES,
  MIN_PARALLELISM,
  MAX_PARALLELISM,
  MIN_SALT_LENGTH,
  MAX_SALT_LENGTH,
  MIN_TAG_LENGTH,
  MAX_TAG_LENGTH,
  MAX_INPUT_BYTES,
  MAX_PASSWORD_BYTES,
  DEFAULT_MAX_CONCURRENCY,
  MIN_CONCURRENCY,
  MAX_CONCURRENCY,
  DEFAULT_MAX_WAITERS,
  DEFAULT_RETRY_AFTER_SEC,
  DUMMY_ARGON2ID_HASH,
  Argon2BusyError,
  encodePhcBase64,
  decodePhcBase64,
  parseArgon2idHash,
  isValidArgon2idHash,
  hashArgon2id,
  hashArgon2idSync,
  verifyArgon2id,
  getArgon2MaxConcurrency,
  createArgon2Semaphore,
  defaultSemaphore,
  verifyPasswordConstantTime,
};
