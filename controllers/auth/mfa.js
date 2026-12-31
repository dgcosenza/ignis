'use strict';

const {
  generateAuthenticationOptions,
  verifyAuthenticationResponse,
} = require('@simplewebauthn/server');
const asyncWrapper = require('../../middleware/asyncWrapper');
const ErrorResponse = require('../../utils/ErrorResponse');
const signToken = require('../../utils/signToken');
const {
  setSessionCookie,
  clearSessionCookie,
} = require('../../utils/sessionCookie');
const { revokeTokenAsync } = require('../../utils/tokenRevocation');
const { resolveWebAuthnContext } = require('../../utils/webauthnOrigin');
const {
  MFA_PENDING_MAX_ATTEMPTS,
  getMfaPending,
  incrementMfaPendingAttempts,
  consumeMfaPending,
  deleteMfaPending,
  verifyTotpOrRecovery,
  listPasskeys,
  getPasskeyById,
  updatePasskeyUsage,
  createChallenge,
  consumeChallenge,
} = require('../../utils/authSecurityStore');

const requirePendingMfaSession = async (req, res) => {
  if (!req.isMfaPending || !req.mfaAuthPayload || !req.mfaAuthPayload.jti) {
    res.setHeader('Cache-Control', 'no-store');
    res.status(401).json({
      success: false,
      error: 'Two-factor session expired. Please sign in again.',
      lockedOut: true,
    });
    return null;
  }

  const jti = req.mfaAuthPayload.jti;
  const pending = await getMfaPending(jti);
  if (!pending) {
    await revokeTokenAsync(req.mfaAuthToken, req.mfaAuthPayload);
    clearSessionCookie(res, req);
    res.setHeader('Cache-Control', 'no-store');
    res.status(401).json({
      success: false,
      error: 'Two-factor session expired. Please sign in again.',
      lockedOut: true,
    });
    return null;
  }

  if (pending.attempts >= MFA_PENDING_MAX_ATTEMPTS) {
    await revokeTokenAsync(req.mfaAuthToken, req.mfaAuthPayload);
    await deleteMfaPending(jti);
    clearSessionCookie(res, req);
    res.setHeader('Cache-Control', 'no-store');
    res.status(429).json({
      success: false,
      error: 'Too many failed verification attempts. Please sign in again.',
      lockedOut: true,
    });
    return null;
  }

  return pending;
};

const promotePendingSession = async (req, res, jti) => {
  const consumed = await consumeMfaPending(jti);
  if (!consumed) {
    clearSessionCookie(res, req);
    res.setHeader('Cache-Control', 'no-store');
    return res.status(401).json({
      success: false,
      error: 'Two-factor session already used or expired. Please sign in again.',
      lockedOut: true,
    });
  }

  await revokeTokenAsync(req.mfaAuthToken, req.mfaAuthPayload);

  const { token, maxAgeSec, expiresAt } = signToken.withMeta(
    consumed.duration,
    signToken.DEFAULT_LOGIN_DURATION
  );
  setSessionCookie(res, req, token, maxAgeSec);

  res.setHeader('Cache-Control', 'no-store');
  return res.status(200).json({
    success: true,
    data: {
      token,
      authenticated: true,
      expiresAt,
    },
  });
};

// @desc      Complete pending MFA sign-in using 6-digit TOTP or recovery code
// @route     POST /api/auth/mfa
// @access    Pending MFA session only
const verifyMfa = asyncWrapper(async (req, res) => {
  const pending = await requirePendingMfaSession(req, res);
  if (!pending) return;

  const code = typeof req.body?.code === 'string' ? req.body.code.trim() : '';
  if (!code) {
    res.setHeader('Cache-Control', 'no-store');
    return res.status(400).json({
      success: false,
      error: 'Verification code is required',
    });
  }

  const check = await verifyTotpOrRecovery(code);
  if (!check.ok) {
    const updated = await incrementMfaPendingAttempts(pending.jti);
    if (typeof req.recordAuthFailure === 'function') {
      await req.recordAuthFailure();
    }

    if (!updated || updated.attempts >= MFA_PENDING_MAX_ATTEMPTS) {
      await revokeTokenAsync(req.mfaAuthToken, req.mfaAuthPayload);
      await deleteMfaPending(pending.jti);
      clearSessionCookie(res, req);
      res.setHeader('Cache-Control', 'no-store');
      return res.status(429).json({
        success: false,
        error: 'Too many failed verification attempts. Please sign in again.',
        lockedOut: true,
      });
    }

    res.setHeader('Cache-Control', 'no-store');
    return res.status(401).json({
      success: false,
      error: check.replayed
        ? 'That verification code was already used. Wait for the next code.'
        : 'Invalid verification code',
      attemptsRemaining: Math.max(0, MFA_PENDING_MAX_ATTEMPTS - updated.attempts),
    });
  }

  return promotePendingSession(req, res, pending.jti);
});

// @desc      Start passkey assertion for pending MFA second factor
// @route     POST /api/auth/mfa/passkey/options
// @access    Pending MFA session only
const mfaPasskeyOptions = asyncWrapper(async (req, res, next) => {
  const pending = await requirePendingMfaSession(req, res);
  if (!pending) return;

  const passkeys = await listPasskeys();
  if (passkeys.length === 0) {
    return next(new ErrorResponse('No passkeys registered for this account', 404));
  }

  let webauthnCtx;
  try {
    webauthnCtx = resolveWebAuthnContext(req);
  } catch (err) {
    return next(new ErrorResponse(err.message, 400));
  }

  const options = await generateAuthenticationOptions({
    rpID: webauthnCtx.rpId,
    allowCredentials: passkeys.map((p) => ({
      id: p.id,
      transports: p.transports,
    })),
    userVerification: 'preferred',
  });

  const challengeId = await createChallenge({
    kind: 'mfa',
    challenge: options.challenge,
    rpId: webauthnCtx.rpId,
    origin: webauthnCtx.origin,
    expectedUv: 'preferred',
    duration: pending.duration,
  });

  res.setHeader('Cache-Control', 'no-store');
  res.status(200).json({
    success: true,
    data: {
      options,
      challengeId,
      rpId: webauthnCtx.rpId,
    },
  });
});

// @desc      Verify passkey assertion to complete pending MFA sign-in
// @route     POST /api/auth/mfa/passkey/verify
// @access    Pending MFA session only
const mfaPasskeyVerify = asyncWrapper(async (req, res, next) => {
  const pending = await requirePendingMfaSession(req, res);
  if (!pending) return;

  const challengeId =
    typeof req.body?.challengeId === 'string' ? req.body.challengeId.trim() : '';
  const credential = req.body?.credential || req.body?.response;

  if (!challengeId || !credential || typeof credential !== 'object' || !credential.id) {
    return next(new ErrorResponse('Missing passkey verification payload', 400));
  }

  const challenge = await consumeChallenge(challengeId, 'mfa');
  if (!challenge) {
    return next(new ErrorResponse('Passkey challenge expired or invalid', 400));
  }

  const stored = await getPasskeyById(credential.id);
  if (!stored) {
    await incrementMfaPendingAttempts(pending.jti);
    if (typeof req.recordAuthFailure === 'function') {
      await req.recordAuthFailure();
    }
    res.setHeader('Cache-Control', 'no-store');
    return res.status(404).json({
      success: false,
      error: 'Passkey not recognized',
      code: 'CREDENTIAL_NOT_FOUND',
    });
  }

  let webauthnCtx;
  try {
    webauthnCtx = resolveWebAuthnContext(req);
  } catch (err) {
    return next(new ErrorResponse(err.message, 400));
  }

  let verification;
  try {
    verification = await verifyAuthenticationResponse({
      response: credential,
      expectedChallenge: challenge.challenge,
      expectedOrigin: webauthnCtx.expectedOrigin || challenge.origin,
      expectedRPID: challenge.rpId,
      credential: {
        id: stored.id,
        publicKey: new Uint8Array(Buffer.from(stored.publicKey, 'base64url')),
        counter: stored.counter,
        transports: stored.transports,
      },
      requireUserVerification: challenge.expectedUv === 'required',
    });
  } catch {
    verification = { verified: false };
  }

  if (!verification || !verification.verified) {
    const updated = await incrementMfaPendingAttempts(pending.jti);
    if (typeof req.recordAuthFailure === 'function') {
      await req.recordAuthFailure();
    }
    if (!updated || updated.attempts >= MFA_PENDING_MAX_ATTEMPTS) {
      await revokeTokenAsync(req.mfaAuthToken, req.mfaAuthPayload);
      await deleteMfaPending(pending.jti);
      clearSessionCookie(res, req);
      res.setHeader('Cache-Control', 'no-store');
      return res.status(429).json({
        success: false,
        error: 'Too many failed verification attempts. Please sign in again.',
        lockedOut: true,
      });
    }
    return next(new ErrorResponse('Passkey verification failed', 401));
  }

  await updatePasskeyUsage(stored.id, {
    counter: verification.authenticationInfo.newCounter,
    deviceType: verification.authenticationInfo.credentialDeviceType,
    backedUp: verification.authenticationInfo.credentialBackedUp,
    lastUsedAt: Date.now(),
  });

  return promotePendingSession(req, res, pending.jti);
});

module.exports = {
  verifyMfa,
  mfaPasskeyOptions,
  mfaPasskeyVerify,
};
