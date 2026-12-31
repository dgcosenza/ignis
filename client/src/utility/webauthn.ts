import 'webauthn-polyfills';

interface ClientCapabilitiesMap {
  conditionalGet?: boolean;
  passkeyPlatformAuthenticator?: boolean;
  userVerifyingPlatformAuthenticator?: boolean;
  [key: string]: boolean | undefined;
}

interface SignalUnknownCredentialOptions {
  rpId: string;
  credentialId: string;
}

interface SignalAllAcceptedCredentialsOptions {
  rpId: string;
  userId: string;
  allAcceptedCredentialIds: string[];
}

interface SignalCurrentUserDetailsOptions {
  rpId: string;
  userId: string;
  name: string;
  displayName: string;
}

interface ExtendedPublicKeyCredentialConstructor {
  getClientCapabilities?: () => Promise<ClientCapabilitiesMap>;
  parseRequestOptionsFromJSON?: (
    options: Record<string, unknown>
  ) => PublicKeyCredentialRequestOptions;
  parseCreationOptionsFromJSON?: (
    options: Record<string, unknown>
  ) => PublicKeyCredentialCreationOptions;
  signalUnknownCredential?: (
    opts: SignalUnknownCredentialOptions
  ) => Promise<void>;
  signalAllAcceptedCredentials?: (
    opts: SignalAllAcceptedCredentialsOptions
  ) => Promise<void>;
  signalCurrentUserDetails?: (
    opts: SignalCurrentUserDetailsOptions
  ) => Promise<void>;
}

const getPkc = (): ExtendedPublicKeyCredentialConstructor | null => {
  if (typeof window === 'undefined' || !window.isSecureContext) {
    return null;
  }
  const pkc = (
    window as unknown as {
      PublicKeyCredential?: ExtendedPublicKeyCredentialConstructor;
    }
  ).PublicKeyCredential;
  return pkc ?? null;
};

export const isValidBase64Url = (value: unknown): value is string =>
  typeof value === 'string' &&
  value.length > 0 &&
  value.length % 4 !== 1 &&
  /^[A-Za-z0-9_-]+$/.test(value);

export interface PasskeyCapabilities {
  supported: boolean;
  conditionalGet: boolean;
  platformAuthenticator: boolean;
}

export const getPasskeyCapabilities = async (): Promise<PasskeyCapabilities> => {
  const pkc = getPkc();
  if (!pkc || typeof navigator === 'undefined' || !navigator.credentials) {
    return {
      supported: false,
      conditionalGet: false,
      platformAuthenticator: false,
    };
  }
  if (typeof pkc.getClientCapabilities === 'function') {
    try {
      const caps = await pkc.getClientCapabilities();
      return {
        supported: true,
        conditionalGet: caps.conditionalGet === true,
        platformAuthenticator: Boolean(
          caps.passkeyPlatformAuthenticator ??
            caps.userVerifyingPlatformAuthenticator
        ),
      };
    } catch {
      return {
        supported: true,
        conditionalGet: false,
        platformAuthenticator: false,
      };
    }
  }
  return {
    supported: true,
    conditionalGet: false,
    platformAuthenticator: false,
  };
};

export const parseRequestOptions = (
  optionsJson: Record<string, unknown>
): PublicKeyCredentialRequestOptions => {
  const pkc = getPkc();
  if (!pkc || typeof pkc.parseRequestOptionsFromJSON !== 'function') {
    throw new Error('Passkeys are not supported in this browser.');
  }
  return pkc.parseRequestOptionsFromJSON(optionsJson);
};

export const parseCreationOptions = (
  optionsJson: Record<string, unknown>
): PublicKeyCredentialCreationOptions => {
  const pkc = getPkc();
  if (!pkc || typeof pkc.parseCreationOptionsFromJSON !== 'function') {
    throw new Error('Passkeys are not supported in this browser.');
  }
  return pkc.parseCreationOptionsFromJSON(optionsJson);
};

export const serializeCredential = (
  credential: Credential
): Record<string, unknown> => {
  const withToJson = credential as PublicKeyCredential & {
    toJSON?: () => unknown;
  };
  if (typeof withToJson.toJSON === 'function') {
    return withToJson.toJSON() as unknown as Record<string, unknown>;
  }
  throw new Error('Browser does not support PublicKeyCredential.toJSON().');
};

export const signalUnknownCredential = async (
  rpId: string | undefined,
  credentialId: unknown
): Promise<void> => {
  const pkc = getPkc();
  if (!pkc || typeof pkc.signalUnknownCredential !== 'function') return;
  if (!rpId || !isValidBase64Url(credentialId)) return;
  try {
    await pkc.signalUnknownCredential({ rpId, credentialId });
  } catch (err) {
    console.warn('WebAuthn signalUnknownCredential warning:', err);
  }
};

export const signalAllAcceptedCredentials = async (
  rpId: string | undefined,
  userId: string | undefined,
  credentialIds: string[]
): Promise<void> => {
  const pkc = getPkc();
  if (!pkc || typeof pkc.signalAllAcceptedCredentials !== 'function') return;
  if (
    !rpId ||
    !isValidBase64Url(userId) ||
    !credentialIds.every(isValidBase64Url)
  ) {
    console.warn(
      'WebAuthn signalAllAcceptedCredentials skipped: server rpId and Base64URL IDs required'
    );
    return;
  }
  try {
    await pkc.signalAllAcceptedCredentials({
      rpId,
      userId,
      allAcceptedCredentialIds: credentialIds,
    });
  } catch (err) {
    console.warn('WebAuthn signalAllAcceptedCredentials warning:', err);
  }
};

export const signalCurrentUserDetails = async (
  rpId: string | undefined,
  userId: string | undefined,
  name: string,
  displayName: string
): Promise<void> => {
  const pkc = getPkc();
  if (!pkc || typeof pkc.signalCurrentUserDetails !== 'function') return;
  if (!rpId || !isValidBase64Url(userId) || !name.trim()) return;
  try {
    await pkc.signalCurrentUserDetails({
      rpId,
      userId,
      name: name.trim(),
      displayName: displayName.trim() || name.trim(),
    });
  } catch (err) {
    console.warn('WebAuthn signalCurrentUserDetails warning:', err);
  }
};
