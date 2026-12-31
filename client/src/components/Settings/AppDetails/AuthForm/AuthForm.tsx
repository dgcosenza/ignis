import { FormEvent, Fragment, useEffect, useState, useRef } from 'react';

// Redux
import { useSelector, useDispatch } from 'react-redux';
import { bindActionCreators } from 'redux';
import { actionCreators } from '../../../../store';
import { State } from '../../../../store/reducers';
import { ApiResponse } from '../../../../interfaces';
import { parseTokenExpire } from '../../../../utility';
import { http, HttpError } from '../../../../utility/http';
import {
  getPasskeyCapabilities,
  parseRequestOptions,
  serializeCredential,
  signalUnknownCredential,
} from '../../../../utility/webauthn';

// Other
import { InputGroup, Button } from '../../../UI';
import classes from '../AppDetails.module.css';

export const AuthForm = (): JSX.Element => {
  const {
    isAuthenticated,
    expiresAt,
    identifierRequired,
    mfaPending,
  } = useSelector((state: State) => state.auth);

  const dispatch = useDispatch();
  const { login, verifyMfa, logout, completeAuthenticatedSession } =
    bindActionCreators(actionCreators, dispatch);

  const [step, setStep] = useState<'credentials' | 'mfa'>(
    mfaPending ? 'mfa' : 'credentials'
  );
  const [tokenExpires, setTokenExpires] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [passkeySupported, setPasskeySupported] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [mfaCode, setMfaCode] = useState('');
  const [formData, setFormData] = useState({
    identifier: '',
    password: '',
    duration: '7d',
  });

  const identifierInputRef = useRef<HTMLInputElement>(null);
  const passwordInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    void getPasskeyCapabilities().then((caps) =>
      setPasskeySupported(caps.supported)
    );
  }, []);

  useEffect(() => {
    if (isAuthenticated) return;
    if (identifierRequired) {
      identifierInputRef.current?.focus();
    } else {
      passwordInputRef.current?.focus();
    }
  }, [isAuthenticated, identifierRequired]);

  useEffect(() => {
    if (expiresAt) {
      setTokenExpires(parseTokenExpire(expiresAt));
    } else {
      setTokenExpires('');
    }
  }, [expiresAt]);

  const formHandler = async (e: FormEvent) => {
    e.preventDefault();
    if (submitting) return;

    setSubmitting(true);
    setErrorMessage(null);

    try {
      const result = await (login as any)({
        ...(formData.identifier.trim()
          ? { identifier: formData.identifier.trim() }
          : {}),
        password: formData.password,
        duration: formData.duration,
      });

      if (result?.mfaRequired) {
        setStep('mfa');
        setMfaCode('');
        return;
      }

      if (!result?.ok) {
        setErrorMessage(
          result?.error || 'Invalid credentials. Please try again.'
        );
      }

      setFormData((prev) => ({
        ...prev,
        password: '',
      }));
    } finally {
      setSubmitting(false);
    }
  };

  const handleMfaSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (submitting) return;

    setSubmitting(true);
    setErrorMessage(null);
    try {
      const result = await (verifyMfa as any)(mfaCode.trim());
      if (result?.lockedOut) {
        setStep('credentials');
        setMfaCode('');
        setFormData((prev) => ({ ...prev, password: '' }));
        setErrorMessage(
          result.error || 'Too many failed attempts. Please sign in again.'
        );
      } else if (!result?.ok) {
        setErrorMessage(result?.error || 'Invalid verification code.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handlePasskeyLogin = async () => {
    if (submitting) return;
    setSubmitting(true);
    setErrorMessage(null);
    let rpId: string | undefined;
    let challengeId: string | undefined;
    let credential: Credential | null = null;
    try {
      const optRes = await http.post<
        ApiResponse<{
          options: Record<string, unknown>;
          challengeId: string;
          rpId: string;
        }>
      >('/api/auth/passkey/login/options', { duration: formData.duration });
      rpId = optRes.data.data.rpId;
      challengeId = optRes.data.data.challengeId;
      const publicKey = parseRequestOptions(optRes.data.data.options);
      credential = await navigator.credentials.get({ publicKey });
    } catch (err: unknown) {
      setSubmitting(false);
      if (
        err instanceof DOMException &&
        (err.name === 'NotAllowedError' || err.name === 'AbortError')
      ) {
        return;
      }
      setErrorMessage(
        err instanceof Error ? err.message : 'Passkey sign-in failed.'
      );
      return;
    }

    if (!credential || !challengeId) {
      setSubmitting(false);
      return;
    }

    const encoded = serializeCredential(credential);
    try {
      const res = await http.post<
        ApiResponse<{ authenticated: boolean; expiresAt: number | null }>
      >('/api/auth/passkey/login/verify', {
        challengeId,
        credential: encoded,
        duration: formData.duration,
      });
      if (res.data.data?.authenticated) {
        await (completeAuthenticatedSession as any)(
          res.data.data.expiresAt ?? null
        );
      }
    } catch (verifyErr: unknown) {
      const httpErr = verifyErr as HttpError<{ error?: string }>;
      if (httpErr?.response?.status === 404) {
        await signalUnknownCredential(rpId, encoded.id);
        setErrorMessage('This passkey is not recognized by this server.');
      } else {
        setErrorMessage(
          httpErr?.response?.data?.error || 'Passkey verification failed.'
        );
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Fragment>
      {!isAuthenticated ? (
        step === 'credentials' ? (
          <form onSubmit={formHandler}>
            <h1 className={classes.AuthTitle}>Sign in</h1>

            <InputGroup>
              <label htmlFor="auth-username">Username or Email</label>
              <input
                type="text"
                id="auth-username"
                name="username"
                placeholder={
                  identifierRequired
                    ? 'Enter username or email'
                    : 'Optional username or email'
                }
                autoComplete="username webauthn"
                autoCapitalize="none"
                spellCheck={false}
                ref={identifierInputRef}
                value={formData.identifier}
                onChange={(e) => {
                  setFormData({ ...formData, identifier: e.target.value });
                  if (errorMessage) setErrorMessage(null);
                }}
              />
            </InputGroup>

            <InputGroup>
              <label htmlFor="password">Password</label>
              <input
                type="password"
                id="password"
                name="password"
                placeholder="Enter password"
                autoComplete="current-password"
                ref={passwordInputRef}
                value={formData.password}
                onChange={(e) => {
                  setFormData({ ...formData, password: e.target.value });
                  if (errorMessage) setErrorMessage(null);
                }}
              />
              <span>
                See
                <a
                  href="https://github.com/dgcosenza/ignis#authentication"
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  {` documentation `}
                </a>
                to read more about authentication
              </span>
            </InputGroup>

            <InputGroup>
              <label htmlFor="duration">Session duration</label>
              <select
                id="duration"
                name="duration"
                value={formData.duration}
                onChange={(e) =>
                  setFormData({ ...formData, duration: e.target.value })
                }
              >
                <option value="1d">24 hours</option>
                <option value="7d">7 days</option>
                <option value="14d">14 days</option>
                <option value="30d">30 days</option>
              </select>
            </InputGroup>

            {errorMessage && (
              <p role="alert" className={classes.text}>
                {errorMessage}
              </p>
            )}

            <div className={classes.versionButtons}>
              <Button type="submit">
                {submitting ? 'Signing in' : 'Sign in'}
              </Button>
              {passkeySupported && (
                <button
                  type="button"
                  onClick={() => void handlePasskeyLogin()}
                  disabled={submitting}
                  className={classes.checkButton}
                >
                  Sign in with Passkey
                </button>
              )}
            </div>
          </form>
        ) : (
          <form onSubmit={handleMfaSubmit}>
            <h1 className={classes.AuthTitle}>Two-Factor Verification</h1>
            <InputGroup>
              <label htmlFor="auth-mfa-code">Verification Code</label>
              <input
                type="text"
                id="auth-mfa-code"
                name="code"
                placeholder="6-digit code or recovery code"
                autoComplete="one-time-code"
                autoCapitalize="none"
                spellCheck={false}
                value={mfaCode}
                onChange={(e) => {
                  setMfaCode(e.target.value);
                  if (errorMessage) setErrorMessage(null);
                }}
              />
            </InputGroup>
            {errorMessage && (
              <p role="alert" className={classes.text}>
                {errorMessage}
              </p>
            )}
            <div className={classes.versionButtons}>
              <Button type="submit">
                {submitting ? 'Verifying' : 'Verify and sign in'}
              </Button>
              <button
                type="button"
                onClick={() => {
                  void (logout as any)();
                  setStep('credentials');
                  setMfaCode('');
                }}
                className={classes.checkButton}
              >
                Cancel
              </button>
            </div>
          </form>
        )
      ) : (
        <div>
          <p className={classes.text}>
            You are signed in.
            {tokenExpires && (
              <>
                {' '}
                Your session expires <span>{tokenExpires}</span>.
              </>
            )}
          </p>
          <Button click={() => void (logout as any)()}>Sign out</Button>
        </div>
      )}
    </Fragment>
  );
};
