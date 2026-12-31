'use strict';

const {
  generateAuthenticationOptions,
  verifyAuthenticationResponse,
} = require('@simplewebauthn/server');
const asyncWrapper = require('../../middleware/asyncWrapper');
const ErrorResponse = require('../../utils/ErrorResponse');
const signToken = require('../../utils/signToken');
const { setSessionCookie } = require('../../utils/sessionCookie');
const { resolveWebAuthnContext } = require('../../utils/webauthnOrigin');
const {
  getPasskeyById,
  updatePasskeyUsage,
  createChallenge,
  consumeChallenge,
} = require('../../utils/authSecurityStore');

// @desc      Generate discoverable WebAuthn passkey sign-in options
// @route     POST /api/auth/passkey/login/options
// @access    Public
const passkeyLoginOptions = asyncWrapper(async (req, res, next) => {
  let webauthnCtx;
  try {
    webauthnCtx = resolveWebAuthnContext(req);
  } catch (err) {
    return next(new ErrorResponse(err.message, 400));
  }

  const requestedDuration = signToken.resolveDuration(
    req.body && req.body.duration,
    signToken.DEFAULT_LOGIN_DURATION
  );

  // Discoverable passkeys (empty allowCredentials) with preferred user
  // verification per WebAuthn and Modern Web Guidance recommendations.
  const options = await generateAuthenticationOptions({
    rpID: webauthnCtx.rpId,
    allowCredentials: [],
    userVerification: 'preferred',
  });

  const challengeId = await createChallenge({
    kind: 'login',
    challenge: options.challenge,
    rpId: webauthnCtx.rpId,
    origin: webauthnCtx.origin,
    expectedUv: 'preferred',
    duration: requestedDuration,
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

// @desc      Verify discoverable WebAuthn passkey assertion and start session
// @route     POST /api/auth/passkey/login/verify
// @access    Public (rate-limited)
const passkeyLoginVerify = asyncWrapper(async (req, res, next) => {
  const challengeId =
    typeof req.body?.challengeId === 'string' ? req.body.challengeId.trim() : '';
  const credential = req.body?.credential || req.body?.response;

  if (!challengeId || !credential || typeof credential !== 'object' || !credential.id) {
    if (typeof req.recordAuthFailure === 'function') {
      await req.recordAuthFailure();
    }
    return next(new ErrorResponse('Missing passkey verification payload', 400));
  }

  const challenge = await consumeChallenge(challengeId, 'login');
  if (!challenge) {
    if (typeof req.recordAuthFailure === 'function') {
      await req.recordAuthFailure();
    }
    return next(new ErrorResponse('Passkey challenge expired or invalid', 400));
  }

  const stored = await getPasskeyById(credential.id);
  if (!stored) {
    if (typeof req.recordAuthFailure === 'function') {
      await req.recordAuthFailure();
    }
    // Explicit HTTP 404 allows the browser client to invoke the WebAuthn
    // Signal API (signalUnknownCredential) with the server-provided rpId.
    res.setHeader('Cache-Control', 'no-store');
    return res.status(404).json({
      success: false,
      error: 'Passkey not found on this server',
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
      // Honors the server-persisted userVerification constraint from options
      // generation ("preferred" -> requireUserVerification: false).
      requireUserVerification: challenge.expectedUv === 'required',
    });
  } catch {
    verification = { verified: false };
  }

  if (!verification || !verification.verified) {
    if (typeof req.recordAuthFailure === 'function') {
      await req.recordAuthFailure();
    }
    return next(new ErrorResponse('Passkey verification failed', 401));
  }

  await updatePasskeyUsage(stored.id, {
    counter: verification.authenticationInfo.newCounter,
    deviceType: verification.authenticationInfo.credentialDeviceType,
    backedUp: verification.authenticationInfo.credentialBackedUp,
    lastUsedAt: Date.now(),
  });

  const bodyDuration = req.body && req.body.duration;
  const finalDuration = signToken.ALLOWED_DURATIONS.includes(bodyDuration)
    ? bodyDuration
    : challenge.duration || signToken.DEFAULT_LOGIN_DURATION;

  const { token, maxAgeSec, expiresAt } = signToken.withMeta(
    finalDuration,
    signToken.DEFAULT_LOGIN_DURATION
  );
  setSessionCookie(res, req, token, maxAgeSec);

  res.setHeader('Cache-Control', 'no-store');
  res.status(200).json({
    success: true,
    data: {
      token,
      authenticated: true,
      expiresAt,
    },
  });
});

module.exports = {
  passkeyLoginOptions,
  passkeyLoginVerify,
};
