'use strict';

const crypto = require('crypto');
const { QueryTypes } = require('sequelize');
const OTPAuth = require('otpauth');
const QRCode = require('qrcode');
const { getSigningSecret } = require('./secret');
const { getConfiguredEmailEnv, normalizeEmail } = require('./authConfig');

const CHALLENGE_TTL_MS = 5 * 60 * 1000;
const MFA_PENDING_MAX_ATTEMPTS = 5;
const RECOVERY_CODE_COUNT = 8;
const BASE64URL_RE = /^[A-Za-z0-9_-]+$/;

let dbSequelize = null;

// In-memory fallback used when no SQLite store is attached (e.g. unit tests).
const memoryState = {
  profile: null,
  credentials: new Map(),
  challenges: new Map(),
  mfaPending: new Map(),
};

const isValidBase64Url = (value) =>
  typeof value === 'string' &&
  value.length > 0 &&
  value.length % 4 !== 1 &&
  BASE64URL_RE.test(value);

const generatePasskeyUserId = () => crypto.randomBytes(32).toString('base64url');

const deriveKey = (info) => {
  const secret = getSigningSecret();
  if (!secret) {
    throw new Error('Signing secret is not initialized');
  }
  return Buffer.from(
    crypto.hkdfSync(
      'sha256',
      Buffer.from(secret, 'utf8'),
      Buffer.from('ignis-auth-security-v1', 'utf8'),
      Buffer.from(info, 'utf8'),
      32
    )
  );
};

const encryptSecret = (plaintext) => {
  const key = deriveKey('totp-aes-256-gcm');
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([
    cipher.update(String(plaintext), 'utf8'),
    cipher.final(),
  ]);
  const tag = cipher.getAuthTag();
  return `v1:${iv.toString('base64url')}:${tag.toString('base64url')}:${encrypted.toString('base64url')}`;
};

const decryptSecret = (payload) => {
  if (typeof payload !== 'string' || !payload.startsWith('v1:')) {
    throw new Error('Invalid encrypted secret format');
  }
  const parts = payload.split(':');
  if (parts.length !== 4) {
    throw new Error('Malformed encrypted secret payload');
  }
  const [, ivB64, tagB64, ctB64] = parts;
  const key = deriveKey('totp-aes-256-gcm');
  const decipher = crypto.createDecipheriv(
    'aes-256-gcm',
    key,
    Buffer.from(ivB64, 'base64url')
  );
  decipher.setAuthTag(Buffer.from(tagB64, 'base64url'));
  const decrypted = Buffer.concat([
    decipher.update(Buffer.from(ctB64, 'base64url')),
    decipher.final(),
  ]);
  return decrypted.toString('utf8');
};

const normalizeCodeInput = (raw) =>
  typeof raw === 'string' ? raw.replace(/[\s-]+/g, '').trim() : '';

const hashRecoveryCode = (normalizedUpperCode) => {
  const key = deriveKey('totp-recovery-hmac');
  return crypto
    .createHmac('sha256', key)
    .update(normalizedUpperCode)
    .digest('base64url');
};

const generateRecoveryCodes = () => {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const codes = [];
  const hashes = [];
  for (let i = 0; i < RECOVERY_CODE_COUNT; i += 1) {
    const bytes = crypto.randomBytes(8);
    let raw = '';
    for (let j = 0; j < 8; j += 1) {
      raw += alphabet[bytes[j] % alphabet.length];
    }
    const formatted = `${raw.slice(0, 4)}-${raw.slice(4, 8)}`;
    codes.push(formatted);
    hashes.push(hashRecoveryCode(raw));
  }
  return { codes, hashes };
};

const parseJsonArray = (raw) => {
  if (Array.isArray(raw)) return raw;
  if (typeof raw !== 'string' || !raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
};

const buildProfileView = (row) => {
  const recoveryHashes = parseJsonArray(row.recovery_codes_json);
  return {
    email: typeof row.email === 'string' && row.email ? row.email : null,
    passkeyUserId: row.passkey_user_id,
    totpEnabled: Number(row.totp_enabled) === 1,
    totpSecretEnc: row.totp_secret_enc || null,
    totpPendingSecretEnc: row.totp_pending_secret_enc || null,
    totpLastStep:
      row.totp_last_step !== null && row.totp_last_step !== undefined
        ? Number(row.totp_last_step)
        : null,
    recoveryCodeHashes: recoveryHashes,
    recoveryCodesRemaining: recoveryHashes.length,
    updatedAt: Number(row.updated_at) || Date.now(),
  };
};

const buildCredentialView = (row) => ({
  id: row.id,
  name: row.name,
  publicKey: row.public_key,
  counter: Number(row.counter) || 0,
  deviceType: row.device_type || 'singleDevice',
  backedUp: Number(row.backed_up) === 1,
  transports: parseJsonArray(row.transports),
  aaguid: row.aaguid || '00000000-0000-0000-0000-000000000000',
  createdAt: Number(row.created_at) || Date.now(),
  lastUsedAt:
    row.last_used_at !== null && row.last_used_at !== undefined
      ? Number(row.last_used_at)
      : null,
});

const serializePublicPasskey = (cred) => ({
  id: cred.id,
  name: cred.name,
  deviceType: cred.deviceType,
  backedUp: cred.backedUp,
  transports: cred.transports,
  aaguid: cred.aaguid,
  createdAt: cred.createdAt,
  lastUsedAt: cred.lastUsedAt,
});

const ensureMemoryProfile = () => {
  if (!memoryState.profile) {
    memoryState.profile = {
      id: 1,
      email: null,
      passkey_user_id: generatePasskeyUserId(),
      totp_enabled: 0,
      totp_secret_enc: null,
      totp_pending_secret_enc: null,
      totp_last_step: null,
      recovery_codes_json: '[]',
      updated_at: Date.now(),
    };
  }
  return memoryState.profile;
};

const ensureProfileRow = async () => {
  if (!dbSequelize) {
    return buildProfileView(ensureMemoryProfile());
  }

  const rows = await dbSequelize.query(
    'SELECT * FROM auth_profile WHERE id = 1',
    { type: QueryTypes.SELECT }
  );
  if (rows && rows.length > 0) {
    const row = rows[0];
    if (!isValidBase64Url(row.passkey_user_id)) {
      const fixedId = generatePasskeyUserId();
      await dbSequelize.query(
        'UPDATE auth_profile SET passkey_user_id = ?, updated_at = ? WHERE id = 1',
        { replacements: [fixedId, Date.now()] }
      );
      row.passkey_user_id = fixedId;
    }
    return buildProfileView(row);
  }

  const now = Date.now();
  const userId = generatePasskeyUserId();
  await dbSequelize.query(
    `INSERT OR IGNORE INTO auth_profile
      (id, email, passkey_user_id, totp_enabled, totp_secret_enc, totp_pending_secret_enc, totp_last_step, recovery_codes_json, updated_at)
     VALUES (1, NULL, ?, 0, NULL, NULL, NULL, '[]', ?)`,
    { replacements: [userId, now] }
  );

  const created = await dbSequelize.query(
    'SELECT * FROM auth_profile WHERE id = 1',
    { type: QueryTypes.SELECT }
  );
  return buildProfileView(created[0]);
};

const initSecurityStore = async (sequelize) => {
  dbSequelize = sequelize || null;
  if (!dbSequelize) return;
  const nowMs = Date.now();
  const nowSec = Math.floor(nowMs / 1000);
  await ensureProfileRow();
  await dbSequelize.query(
    'DELETE FROM webauthn_challenges WHERE expires_at <= ?',
    { replacements: [nowMs] }
  );
  await dbSequelize.query('DELETE FROM auth_mfa_pending WHERE expires_at <= ?', {
    replacements: [nowSec],
  });
};

const detachSecurityStore = () => {
  dbSequelize = null;
};

const resetMemorySecurityStore = () => {
  memoryState.profile = null;
  memoryState.credentials.clear();
  memoryState.challenges.clear();
  memoryState.mfaPending.clear();
};

const getEffectiveEmail = async (env = process.env) => {
  const profile = await ensureProfileRow();
  if (profile.email) {
    return normalizeEmail(profile.email);
  }
  return getConfiguredEmailEnv(env);
};

const setProfileEmail = async (emailOrNull) => {
  const normalized = emailOrNull ? normalizeEmail(emailOrNull) : null;
  const now = Date.now();

  if (!dbSequelize) {
    const row = ensureMemoryProfile();
    row.email = normalized;
    row.updated_at = now;
    return buildProfileView(row);
  }

  await ensureProfileRow();
  await dbSequelize.query(
    'UPDATE auth_profile SET email = ?, updated_at = ? WHERE id = 1',
    { replacements: [normalized, now] }
  );
  return ensureProfileRow();
};

const createTotpInstance = ({ base32Secret, issuer, label }) =>
  new OTPAuth.TOTP({
    issuer: issuer || 'Ignis',
    label: label || 'admin',
    algorithm: 'SHA1',
    digits: 6,
    period: 30,
    secret: OTPAuth.Secret.fromBase32(base32Secret),
  });

const startTotpSetup = async ({ issuer = 'Ignis', label = 'admin' } = {}) => {
  const secretObj = new OTPAuth.Secret({ size: 20 });
  const base32 = secretObj.base32;
  const encrypted = encryptSecret(base32);
  const now = Date.now();

  if (!dbSequelize) {
    const row = ensureMemoryProfile();
    row.totp_pending_secret_enc = encrypted;
    row.updated_at = now;
  } else {
    await ensureProfileRow();
    await dbSequelize.query(
      'UPDATE auth_profile SET totp_pending_secret_enc = ?, updated_at = ? WHERE id = 1',
      { replacements: [encrypted, now] }
    );
  }

  const totp = createTotpInstance({ base32Secret: base32, issuer, label });
  const otpauthUri = totp.toString();
  const qrSvg = await QRCode.toString(otpauthUri, {
    type: 'svg',
    margin: 2,
    width: 192,
    color: { dark: '#0f172a', light: '#ffffff' },
  });
  const qrDataUri = `data:image/svg+xml;base64,${Buffer.from(qrSvg, 'utf8').toString('base64')}`;

  return {
    secret: base32,
    otpauthUri,
    qrSvg,
    qrDataUri,
  };
};

const confirmTotpSetup = async (rawCode, nowMs = Date.now()) => {
  const code = normalizeCodeInput(rawCode);
  if (!/^\d{6}$/.test(code)) {
    return { ok: false, error: 'Enter a valid 6-digit verification code' };
  }

  const profile = await ensureProfileRow();
  if (!profile.totpPendingSecretEnc) {
    return { ok: false, error: 'No pending two-factor setup found' };
  }

  let base32;
  try {
    base32 = decryptSecret(profile.totpPendingSecretEnc);
  } catch {
    return { ok: false, error: 'Pending two-factor setup could not be verified' };
  }

  const totp = createTotpInstance({ base32Secret: base32 });
  const delta = totp.validate({ token: code, window: 1, timestamp: nowMs });
  if (delta === null) {
    return { ok: false, error: 'Invalid verification code' };
  }

  const matchedStep = Math.floor(nowMs / 30000) + delta;
  const { codes, hashes } = generateRecoveryCodes();
  const recoveryJson = JSON.stringify(hashes);
  const now = Date.now();

  if (!dbSequelize) {
    const row = ensureMemoryProfile();
    row.totp_enabled = 1;
    row.totp_secret_enc = row.totp_pending_secret_enc;
    row.totp_pending_secret_enc = null;
    row.totp_last_step = matchedStep;
    row.recovery_codes_json = recoveryJson;
    row.updated_at = now;
  } else {
    await dbSequelize.query(
      `UPDATE auth_profile
       SET totp_enabled = 1,
           totp_secret_enc = totp_pending_secret_enc,
           totp_pending_secret_enc = NULL,
           totp_last_step = ?,
           recovery_codes_json = ?,
           updated_at = ?
       WHERE id = 1`,
      { replacements: [matchedStep, recoveryJson, now] }
    );
  }

  return {
    ok: true,
    recoveryCodes: codes,
    recoveryCodesRemaining: codes.length,
  };
};

const verifyTotpOrRecovery = async (rawCode, nowMs = Date.now()) => {
  const normalized = normalizeCodeInput(rawCode);
  if (!normalized) {
    return { ok: false, method: null };
  }

  const profile = await ensureProfileRow();
  if (!profile.totpEnabled || !profile.totpSecretEnc) {
    return { ok: false, method: null };
  }

  // 1. Check 6-digit RFC 6238 TOTP code with atomic totp_last_step replay guard.
  if (/^\d{6}$/.test(normalized)) {
    let base32;
    try {
      base32 = decryptSecret(profile.totpSecretEnc);
    } catch {
      return { ok: false, method: null };
    }

    const totp = createTotpInstance({ base32Secret: base32 });
    const delta = totp.validate({
      token: normalized,
      window: 1,
      timestamp: nowMs,
    });
    if (delta !== null) {
      const matchedStep = Math.floor(nowMs / 30000) + delta;
      if (profile.totpLastStep !== null && matchedStep <= profile.totpLastStep) {
        return { ok: false, method: 'totp', replayed: true };
      }

      if (!dbSequelize) {
        const row = ensureMemoryProfile();
        if (row.totp_last_step !== null && matchedStep <= row.totp_last_step) {
          return { ok: false, method: 'totp', replayed: true };
        }
        row.totp_last_step = matchedStep;
        row.updated_at = Date.now();
        return { ok: true, method: 'totp' };
      }

      const updated = await dbSequelize.query(
        `UPDATE auth_profile
         SET totp_last_step = ?, updated_at = ?
         WHERE id = 1 AND (totp_last_step IS NULL OR totp_last_step < ?)
         RETURNING id`,
        {
          replacements: [matchedStep, Date.now(), matchedStep],
          type: QueryTypes.SELECT,
        }
      );
      if (updated && updated.length === 1) {
        return { ok: true, method: 'totp' };
      }
      return { ok: false, method: 'totp', replayed: true };
    }
  }

  // 2. Check single-use recovery codes (8 uppercase alphanumeric chars, hyphen optional).
  const upper = normalized.toUpperCase();
  if (/^[A-Z0-9]{8}$/.test(upper)) {
    const candidateHash = hashRecoveryCode(upper);
    const candidateBuf = Buffer.from(candidateHash, 'utf8');
    const existingHashes = profile.recoveryCodeHashes;

    let matchIdx = -1;
    for (let i = 0; i < existingHashes.length; i += 1) {
      const stored = Buffer.from(String(existingHashes[i]), 'utf8');
      if (
        stored.length === candidateBuf.length &&
        crypto.timingSafeEqual(stored, candidateBuf)
      ) {
        matchIdx = i;
      }
    }

    if (matchIdx !== -1) {
      const remaining = existingHashes.filter((_, idx) => idx !== matchIdx);
      const nextJson = JSON.stringify(remaining);
      const prevJson = JSON.stringify(existingHashes);

      if (!dbSequelize) {
        const row = ensureMemoryProfile();
        if (row.recovery_codes_json !== prevJson) {
          return { ok: false, method: 'recovery' };
        }
        row.recovery_codes_json = nextJson;
        row.updated_at = Date.now();
        return {
          ok: true,
          method: 'recovery',
          recoveryCodesRemaining: remaining.length,
        };
      }

      const updated = await dbSequelize.query(
        `UPDATE auth_profile
         SET recovery_codes_json = ?, updated_at = ?
         WHERE id = 1 AND recovery_codes_json = ?
         RETURNING id`,
        {
          replacements: [nextJson, Date.now(), prevJson],
          type: QueryTypes.SELECT,
        }
      );
      if (updated && updated.length === 1) {
        return {
          ok: true,
          method: 'recovery',
          recoveryCodesRemaining: remaining.length,
        };
      }
    }
  }

  return { ok: false, method: null };
};

const disableTotp = async () => {
  const now = Date.now();
  if (!dbSequelize) {
    const row = ensureMemoryProfile();
    row.totp_enabled = 0;
    row.totp_secret_enc = null;
    row.totp_pending_secret_enc = null;
    row.totp_last_step = null;
    row.recovery_codes_json = '[]';
    row.updated_at = now;
    return;
  }

  await ensureProfileRow();
  await dbSequelize.query(
    `UPDATE auth_profile
     SET totp_enabled = 0,
         totp_secret_enc = NULL,
         totp_pending_secret_enc = NULL,
         totp_last_step = NULL,
         recovery_codes_json = '[]',
         updated_at = ?
     WHERE id = 1`,
    { replacements: [now] }
  );
};

// --- Pending MFA session lockout store -------------------------------------

const createMfaPending = async ({ jti, duration, expiresAt }) => {
  const nowSec = Math.floor(Date.now() / 1000);
  if (!dbSequelize) {
    for (const [k, v] of memoryState.mfaPending.entries()) {
      if (v.expiresAt <= nowSec) memoryState.mfaPending.delete(k);
    }
    memoryState.mfaPending.set(jti, {
      jti,
      attempts: 0,
      duration,
      expiresAt,
    });
    return;
  }

  await dbSequelize.query('DELETE FROM auth_mfa_pending WHERE expires_at <= ?', {
    replacements: [nowSec],
  });
  await dbSequelize.query(
    'INSERT OR REPLACE INTO auth_mfa_pending (jti, attempts, duration, expires_at) VALUES (?, 0, ?, ?)',
    { replacements: [jti, duration, expiresAt] }
  );
};

const getMfaPending = async (jti) => {
  if (!jti) return null;
  const nowSec = Math.floor(Date.now() / 1000);
  if (!dbSequelize) {
    const rec = memoryState.mfaPending.get(jti);
    if (!rec || rec.expiresAt <= nowSec) {
      memoryState.mfaPending.delete(jti);
      return null;
    }
    return { ...rec };
  }

  const rows = await dbSequelize.query(
    'SELECT jti, attempts, duration, expires_at FROM auth_mfa_pending WHERE jti = ? AND expires_at > ?',
    { replacements: [jti, nowSec], type: QueryTypes.SELECT }
  );
  if (!rows || rows.length === 0) return null;
  const row = rows[0];
  return {
    jti: row.jti,
    attempts: Number(row.attempts) || 0,
    duration: row.duration,
    expiresAt: Number(row.expires_at),
  };
};

const incrementMfaPendingAttempts = async (jti) => {
  if (!jti) return null;
  const nowSec = Math.floor(Date.now() / 1000);
  if (!dbSequelize) {
    const rec = memoryState.mfaPending.get(jti);
    if (!rec || rec.expiresAt <= nowSec) return null;
    rec.attempts += 1;
    return { ...rec };
  }

  const rows = await dbSequelize.query(
    `UPDATE auth_mfa_pending
     SET attempts = attempts + 1
     WHERE jti = ? AND expires_at > ?
     RETURNING jti, attempts, duration, expires_at`,
    { replacements: [jti, nowSec], type: QueryTypes.SELECT }
  );
  if (!rows || rows.length === 0) return null;
  const row = rows[0];
  return {
    jti: row.jti,
    attempts: Number(row.attempts) || 0,
    duration: row.duration,
    expiresAt: Number(row.expires_at),
  };
};

const consumeMfaPending = async (jti) => {
  if (!jti) return null;
  const nowSec = Math.floor(Date.now() / 1000);
  if (!dbSequelize) {
    const rec = memoryState.mfaPending.get(jti);
    memoryState.mfaPending.delete(jti);
    if (!rec || rec.expiresAt <= nowSec) return null;
    return { ...rec };
  }

  const rows = await dbSequelize.query(
    `DELETE FROM auth_mfa_pending
     WHERE jti = ? AND expires_at > ?
     RETURNING jti, attempts, duration, expires_at`,
    { replacements: [jti, nowSec], type: QueryTypes.SELECT }
  );
  if (!rows || rows.length === 0) return null;
  const row = rows[0];
  return {
    jti: row.jti,
    attempts: Number(row.attempts) || 0,
    duration: row.duration,
    expiresAt: Number(row.expires_at),
  };
};

const deleteMfaPending = async (jti) => {
  if (!jti) return;
  if (!dbSequelize) {
    memoryState.mfaPending.delete(jti);
    return;
  }
  await dbSequelize.query('DELETE FROM auth_mfa_pending WHERE jti = ?', {
    replacements: [jti],
  });
};

// --- Passkey credentials store ---------------------------------------------

const listPasskeys = async () => {
  if (!dbSequelize) {
    return Array.from(memoryState.credentials.values())
      .map(buildCredentialView)
      .sort((a, b) => b.createdAt - a.createdAt);
  }

  const rows = await dbSequelize.query(
    'SELECT * FROM webauthn_credentials ORDER BY created_at DESC',
    { type: QueryTypes.SELECT }
  );
  return (rows || []).map(buildCredentialView);
};

const getPasskeyById = async (id) => {
  if (typeof id !== 'string' || !id) return null;
  if (!dbSequelize) {
    const row = memoryState.credentials.get(id);
    return row ? buildCredentialView(row) : null;
  }

  const rows = await dbSequelize.query(
    'SELECT * FROM webauthn_credentials WHERE id = ?',
    { replacements: [id], type: QueryTypes.SELECT }
  );
  return rows && rows.length > 0 ? buildCredentialView(rows[0]) : null;
};

const createPasskey = async ({
  id,
  name,
  publicKey,
  counter = 0,
  deviceType = 'singleDevice',
  backedUp = false,
  transports = [],
  aaguid = '00000000-0000-0000-0000-000000000000',
}) => {
  const now = Date.now();
  const row = {
    id,
    name,
    public_key: publicKey,
    counter: Number(counter) || 0,
    device_type: deviceType || 'singleDevice',
    backed_up: backedUp ? 1 : 0,
    transports: JSON.stringify(Array.isArray(transports) ? transports : []),
    aaguid: aaguid || '00000000-0000-0000-0000-000000000000',
    created_at: now,
    last_used_at: null,
  };

  if (!dbSequelize) {
    memoryState.credentials.set(id, row);
    return buildCredentialView(row);
  }

  await dbSequelize.query(
    `INSERT INTO webauthn_credentials
      (id, name, public_key, counter, device_type, backed_up, transports, aaguid, created_at, last_used_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, NULL)`,
    {
      replacements: [
        row.id,
        row.name,
        row.public_key,
        row.counter,
        row.device_type,
        row.backed_up,
        row.transports,
        row.aaguid,
        row.created_at,
      ],
    }
  );
  return buildCredentialView(row);
};

const updatePasskeyUsage = async (
  id,
  { counter, deviceType, backedUp, lastUsedAt = Date.now() }
) => {
  if (!dbSequelize) {
    const row = memoryState.credentials.get(id);
    if (!row) return;
    row.counter = Number(counter) || 0;
    if (deviceType) row.device_type = deviceType;
    if (typeof backedUp === 'boolean') row.backed_up = backedUp ? 1 : 0;
    row.last_used_at = lastUsedAt;
    return;
  }

  await dbSequelize.query(
    `UPDATE webauthn_credentials
     SET counter = ?, device_type = ?, backed_up = ?, last_used_at = ?
     WHERE id = ?`,
    {
      replacements: [
        Number(counter) || 0,
        deviceType || 'singleDevice',
        backedUp ? 1 : 0,
        lastUsedAt,
        id,
      ],
    }
  );
};

const renamePasskey = async (id, name) => {
  if (!dbSequelize) {
    const row = memoryState.credentials.get(id);
    if (!row) return null;
    row.name = name;
    return buildCredentialView(row);
  }

  const rows = await dbSequelize.query(
    'UPDATE webauthn_credentials SET name = ? WHERE id = ? RETURNING *',
    { replacements: [name, id], type: QueryTypes.SELECT }
  );
  return rows && rows.length > 0 ? buildCredentialView(rows[0]) : null;
};

const deletePasskey = async (id) => {
  if (!dbSequelize) {
    return memoryState.credentials.delete(id);
  }

  const rows = await dbSequelize.query(
    'DELETE FROM webauthn_credentials WHERE id = ? RETURNING id',
    { replacements: [id], type: QueryTypes.SELECT }
  );
  return Boolean(rows && rows.length > 0);
};

// --- WebAuthn challenge store ----------------------------------------------

const createChallenge = async ({
  kind,
  challenge,
  rpId,
  origin,
  expectedUv = 'preferred',
  duration = null,
}) => {
  const id = crypto.randomBytes(24).toString('base64url');
  const now = Date.now();
  const expiresAt = now + CHALLENGE_TTL_MS;

  if (!dbSequelize) {
    for (const [k, v] of memoryState.challenges.entries()) {
      if (v.expiresAt <= now) memoryState.challenges.delete(k);
    }
    memoryState.challenges.set(id, {
      id,
      kind,
      challenge,
      rpId,
      origin,
      expectedUv,
      duration,
      expiresAt,
    });
    return id;
  }

  await dbSequelize.query(
    'DELETE FROM webauthn_challenges WHERE expires_at <= ?',
    { replacements: [now] }
  );
  await dbSequelize.query(
    `INSERT INTO webauthn_challenges
      (id, kind, challenge, rp_id, origin, expected_uv, duration, expires_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    {
      replacements: [
        id,
        kind,
        challenge,
        rpId,
        origin,
        expectedUv,
        duration,
        expiresAt,
      ],
    }
  );
  return id;
};

const consumeChallenge = async (id, expectedKind) => {
  if (typeof id !== 'string' || !id) return null;
  const now = Date.now();

  if (!dbSequelize) {
    const rec = memoryState.challenges.get(id);
    if (!rec || rec.kind !== expectedKind) return null;
    memoryState.challenges.delete(id);
    if (rec.expiresAt <= now) return null;
    return rec;
  }

  const rows = await dbSequelize.query(
    `DELETE FROM webauthn_challenges
     WHERE id = ? AND kind = ? AND expires_at > ?
     RETURNING id, kind, challenge, rp_id, origin, expected_uv, duration, expires_at`,
    { replacements: [id, expectedKind, now], type: QueryTypes.SELECT }
  );
  if (!rows || rows.length === 0) return null;
  const row = rows[0];
  return {
    id: row.id,
    kind: row.kind,
    challenge: row.challenge,
    rpId: row.rp_id,
    origin: row.origin,
    expectedUv: row.expected_uv || 'preferred',
    duration: row.duration || null,
    expiresAt: Number(row.expires_at),
  };
};

module.exports = {
  MFA_PENDING_MAX_ATTEMPTS,
  CHALLENGE_TTL_MS,
  isValidBase64Url,
  encryptSecret,
  decryptSecret,
  initSecurityStore,
  detachSecurityStore,
  resetMemorySecurityStore,
  ensureProfileRow,
  getEffectiveEmail,
  setProfileEmail,
  startTotpSetup,
  confirmTotpSetup,
  verifyTotpOrRecovery,
  disableTotp,
  createMfaPending,
  getMfaPending,
  incrementMfaPendingAttempts,
  consumeMfaPending,
  deleteMfaPending,
  listPasskeys,
  getPasskeyById,
  createPasskey,
  updatePasskeyUsage,
  renamePasskey,
  deletePasskey,
  serializePublicPasskey,
  createChallenge,
  consumeChallenge,
};
