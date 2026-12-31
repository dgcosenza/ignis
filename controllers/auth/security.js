'use strict';

const {
  getDefaultSupportedAlgorithmIDs,
  generateRegistrationOptions,
  verifyRegistrationResponse,
} = require('@simplewebauthn/server');
const asyncWrapper = require('../../middleware/asyncWrapper');
const ErrorResponse = require('../../utils/ErrorResponse');
const loadConfig = require('../../utils/loadConfig');
const {
  getConfiguredUsername,
  getConfiguredEmailEnv,
  isValidEmail,
  normalizeEmail,
} = require('../../utils/authConfig');
const { resolveActivePasswordHash } = require('../../utils/passwordAuth');
const {
  Argon2BusyError,
  verifyPasswordConstantTime,
} = require('../../utils/argon2id');
const { resolveWebAuthnContext } = require('../../utils/webauthnOrigin');
const {
  isValidBase64Url,
  ensureProfileRow,
  getEffectiveEmail,
  setProfileEmail,
  startTotpSetup,
  confirmTotpSetup,
  disableTotp,
  listPasskeys,
  createPasskey,
  renamePasskey,
  deletePasskey,
  serializePublicPasskey,
  createChallenge,
  consumeChallenge,
} = require('../../utils/authSecurityStore');

const getDisplayTitle = async () => {
  try {
    const config = await loadConfig();
    if (config && typeof config.customTitle === 'string' && config.customTitle.trim()) {
      return config.customTitle.trim();
    }
  } catch {
    // Fallback to default app title.
  }
  return 'Ignis';
};

const safeResolveRpId = (req) => {
  try {
    return resolveWebAuthnContext(req).rpId;
  } catch {
    return '';
  }
};

// @desc      Get authenticated account security settings (email, 2FA, passkeys)
// @route     GET /api/auth/security
// @access    Private (full authenticated session required)
const getSecurityState = asyncWrapper(async (req, res) => {
  const profile = await ensureProfileRow();
  const effectiveEmail = await getEffectiveEmail();
  const envEmail = getConfiguredEmailEnv();
  const passkeys = (await listPasskeys()).map(serializePublicPasskey);
  const rpId = safeResolveRpId(req);

  res.setHeader('Cache-Control', 'no-store');
  res.status(200).json({
    success: true,
    data: {
      username: getConfiguredUsername() || null,
      email: effectiveEmail || null,
      emailFromEnv: !profile.email && Boolean(envEmail),
      totpEnabled: profile.totpEnabled,
      recoveryCodesRemaining: profile.totpEnabled
        ? profile.recoveryCodesRemaining
        : 0,
      passkeys,
      rpId,
      passkeyUserId: profile.passkeyUserId,
    },
  });
});

// @desc      Set or clear optional login email alias
// @route     PUT /api/auth/security/email
// @access    Private (full authenticated session + CSRF required)
const updateEmail = asyncWrapper(async (req, res, next) => {
  const raw = req.body && typeof req.body.email === 'string' ? req.body.email : '';
  const trimmed = raw.trim();

  if (trimmed && !isValidEmail(trimmed)) {
    return next(new ErrorResponse('Please enter a valid email address', 400));
  }

  const profile = await setProfileEmail(trimmed ? normalizeEmail(trimmed) : null);
  const effectiveEmail = await getEffectiveEmail();
  const envEmail = getConfiguredEmailEnv();
  const rpId = safeResolveRpId(req);

  res.setHeader('Cache-Control', 'no-store');
  res.status(200).json({
    success: true,
    data: {
      username: getConfiguredUsername() || null,
      email: effectiveEmail || null,
      emailFromEnv: !profile.email && Boolean(envEmail),
      rpId,
      passkeyUserId: profile.passkeyUserId,
    },
  });
});

// @desc      Begin staged 2FA TOTP enrollment (generates secret + local SVG QR)
// @route     POST /api/auth/security/totp/start
// @access    Private (full authenticated session + CSRF required)
const totpStart = asyncWrapper(async (req, res) => {
  const issuer = await getDisplayTitle();
  const effectiveEmail = await getEffectiveEmail();
  const configuredUsername = getConfiguredUsername();
  const label = effectiveEmail || configuredUsername || 'admin';

  const setup = await startTotpSetup({ issuer, label });

  res.setHeader('Cache-Control', 'no-store');
  res.status(200).json({
    success: true,
    data: {
      secret: setup.secret,
      otpauthUri: setup.otpauthUri,
      qrSvg: setup.qrSvg,
      qrDataUri: setup.qrDataUri,
    },
  });
});

// @desc      Confirm staged 2FA TOTP secret and issue 8 single-use recovery codes
// @route     POST /api/auth/security/totp/confirm
// @access    Private (full authenticated session + CSRF required)
const totpConfirm = asyncWrapper(async (req, res, next) => {
  const code = typeof req.body?.code === 'string' ? req.body.code.trim() : '';
  if (!code) {
    return next(new ErrorResponse('Verification code is required', 400));
  }

  const result = await confirmTotpSetup(code);
  if (!result.ok) {
    return next(new ErrorResponse(result.error || 'Invalid verification code', 400));
  }

  res.setHeader('Cache-Control', 'no-store');
  res.status(200).json({
    success: true,
    data: {
      totpEnabled: true,
      recoveryCodes: result.recoveryCodes,
      recoveryCodesRemaining: result.recoveryCodesRemaining,
    },
  });
});

// @desc      Disable optional 2FA TOTP (requires current password verification)
// @route     POST /api/auth/security/totp/disable
// @access    Private (full authenticated session + CSRF required)
const totpDisable = asyncWrapper(async (req, res, next) => {
  const password =
    typeof req.body?.password === 'string' ? req.body.password : '';
  if (!password) {
    return next(
      new ErrorResponse('Current password is required to disable 2FA', 400)
    );
  }

  const activeHash = await resolveActivePasswordHash();
  let passwordValid = false;
  try {
    passwordValid = await verifyPasswordConstantTime(password, activeHash, {
      runDummy: !activeHash,
    });
  } catch (err) {
    if (err instanceof Argon2BusyError) {
      res.setHeader('Retry-After', String(err.retryAfter || 2));
      res.setHeader('Cache-Control', 'no-store');
      return res.status(503).json({
        success: false,
        error: err.message,
        retryAfter: err.retryAfter || 2,
      });
    }
    throw err;
  }

  if (!passwordValid) {
    if (typeof req.recordAuthFailure === 'function') {
      await req.recordAuthFailure();
    }
    return next(new ErrorResponse('Invalid password', 401));
  }

  await disableTotp();

  res.setHeader('Cache-Control', 'no-store');
  res.status(200).json({
    success: true,
    data: {
      totpEnabled: false,
      recoveryCodesRemaining: 0,
    },
  });
});

// @desc      Generate WebAuthn passkey registration options
// @route     POST /api/auth/security/passkeys/register/options
// @access    Private (full authenticated session + CSRF required)
const passkeyRegisterOptions = asyncWrapper(async (req, res, next) => {
  let webauthnCtx;
  try {
    webauthnCtx = resolveWebAuthnContext(req);
  } catch (err) {
    return next(new ErrorResponse(err.message, 400));
  }

  const profile = await ensureProfileRow();
  const effectiveEmail = await getEffectiveEmail();
  const configuredUsername = getConfiguredUsername();
  const existingPasskeys = await listPasskeys();
  const rpName = await getDisplayTitle();

  const userName = effectiveEmail || configuredUsername || 'admin';
  const userDisplayName = configuredUsername || effectiveEmail || 'Ignis Admin';

  // Omit authenticatorAttachment in settings management flow so users can
  // register both platform passkeys and external security keys.
  const options = await generateRegistrationOptions({
    rpName,
    rpID: webauthnCtx.rpId,
    userID: new Uint8Array(Buffer.from(profile.passkeyUserId, 'base64url')),
    userName,
    userDisplayName,
    attestationType: 'none',
    excludeCredentials: existingPasskeys.map((p) => ({
      id: p.id,
      transports: p.transports,
    })),
    authenticatorSelection: {
      residentKey: 'required',
      requireResidentKey: true,
      userVerification: 'preferred',
    },
    supportedAlgorithmIDs: getDefaultSupportedAlgorithmIDs(),
  });

  const challengeId = await createChallenge({
    kind: 'register',
    challenge: options.challenge,
    rpId: webauthnCtx.rpId,
    origin: webauthnCtx.origin,
    expectedUv: 'preferred',
  });

  res.setHeader('Cache-Control', 'no-store');
  res.status(200).json({
    success: true,
    data: {
      options,
      challengeId,
      rpId: webauthnCtx.rpId,
      passkeyUserId: profile.passkeyUserId,
    },
  });
});

// @desc      Verify and persist a newly registered WebAuthn passkey
// @route     POST /api/auth/security/passkeys/register/verify
// @access    Private (full authenticated session + CSRF required)
const passkeyRegisterVerify = asyncWrapper(async (req, res, next) => {
  const challengeId =
    typeof req.body?.challengeId === 'string' ? req.body.challengeId.trim() : '';
  const credential = req.body?.credential || req.body?.response;
  const rawName = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
  const passkeyName = rawName ? rawName.slice(0, 80) : 'Passkey';

  if (!challengeId || !credential || typeof credential !== 'object') {
    return next(new ErrorResponse('Missing passkey registration payload', 400));
  }

  const challenge = await consumeChallenge(challengeId, 'register');
  if (!challenge) {
    return next(
      new ErrorResponse('Passkey registration challenge expired or invalid', 400)
    );
  }

  let webauthnCtx;
  try {
    webauthnCtx = resolveWebAuthnContext(req);
  } catch (err) {
    return next(new ErrorResponse(err.message, 400));
  }

  let verification;
  try {
    verification = await verifyRegistrationResponse({
      response: credential,
      expectedChallenge: challenge.challenge,
      expectedOrigin: webauthnCtx.expectedOrigin || challenge.origin,
      expectedRPID: challenge.rpId,
      requireUserPresence: true,
      requireUserVerification: challenge.expectedUv === 'required',
      supportedAlgorithmIDs: getDefaultSupportedAlgorithmIDs(),
    });
  } catch {
    verification = { verified: false };
  }

  if (!verification || !verification.verified || !verification.registrationInfo) {
    return next(new ErrorResponse('Passkey registration verification failed', 400));
  }

  const {
    credential: verifiedCred,
    credentialDeviceType,
    credentialBackedUp,
    aaguid,
  } = verification.registrationInfo;

  if (!isValidBase64Url(verifiedCred.id)) {
    return next(new ErrorResponse('Invalid passkey credential identifier', 400));
  }

  const transports = Array.isArray(credential.response?.transports)
    ? credential.response.transports.filter((t) => typeof t === 'string')
    : Array.isArray(verifiedCred.transports)
      ? verifiedCred.transports
      : [];

  const created = await createPasskey({
    id: verifiedCred.id,
    name: passkeyName,
    publicKey: Buffer.from(verifiedCred.publicKey).toString('base64url'),
    counter: verifiedCred.counter,
    deviceType: credentialDeviceType,
    backedUp: credentialBackedUp,
    transports,
    aaguid: aaguid || '00000000-0000-0000-0000-000000000000',
  });

  const profile = await ensureProfileRow();
  const passkeys = (await listPasskeys()).map(serializePublicPasskey);

  res.setHeader('Cache-Control', 'no-store');
  res.status(201).json({
    success: true,
    data: {
      passkey: serializePublicPasskey(created),
      passkeys,
      rpId: challenge.rpId,
      passkeyUserId: profile.passkeyUserId,
    },
  });
});

// @desc      Rename a registered WebAuthn passkey
// @route     PUT /api/auth/security/passkeys/:id
// @access    Private (full authenticated session + CSRF required)
const passkeyRename = asyncWrapper(async (req, res, next) => {
  const id = typeof req.params?.id === 'string' ? req.params.id.trim() : '';
  const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';

  if (!id || !isValidBase64Url(id)) {
    return next(new ErrorResponse('Invalid passkey identifier', 400));
  }
  if (!name || name.length > 80) {
    return next(
      new ErrorResponse('Passkey name must be between 1 and 80 characters', 400)
    );
  }

  const updated = await renamePasskey(id, name);
  if (!updated) {
    return next(new ErrorResponse('Passkey not found', 404));
  }

  const passkeys = (await listPasskeys()).map(serializePublicPasskey);

  res.setHeader('Cache-Control', 'no-store');
  res.status(200).json({
    success: true,
    data: {
      passkey: serializePublicPasskey(updated),
      passkeys,
    },
  });
});

// @desc      Delete a registered WebAuthn passkey
// @route     DELETE /api/auth/security/passkeys/:id
// @access    Private (full authenticated session + CSRF required)
const passkeyDelete = asyncWrapper(async (req, res, next) => {
  const id = typeof req.params?.id === 'string' ? req.params.id.trim() : '';
  if (!id || !isValidBase64Url(id)) {
    return next(new ErrorResponse('Invalid passkey identifier', 400));
  }

  const removed = await deletePasskey(id);
  if (!removed) {
    return next(new ErrorResponse('Passkey not found', 404));
  }

  const profile = await ensureProfileRow();
  const passkeys = (await listPasskeys()).map(serializePublicPasskey);
  const rpId = safeResolveRpId(req);

  res.setHeader('Cache-Control', 'no-store');
  res.status(200).json({
    success: true,
    data: {
      deleted: true,
      passkeys,
      rpId,
      passkeyUserId: profile.passkeyUserId,
    },
  });
});

module.exports = {
  getSecurityState,
  updateEmail,
  totpStart,
  totpConfirm,
  totpDisable,
  passkeyRegisterOptions,
  passkeyRegisterVerify,
  passkeyRename,
  passkeyDelete,
};
