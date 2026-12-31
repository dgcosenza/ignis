import { FormEvent, useCallback, useEffect, useRef, useState } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { bindActionCreators } from 'redux';
import {
  completeAuthenticatedSession,
  login,
  logout,
  verifyMfa,
} from '../../store/action-creators/auth';
import { State } from '../../store/reducers';
import { ApiResponse } from '../../interfaces';
import { http, HttpError } from '../../utility/http';
import {
  getPasskeyCapabilities,
  parseRequestOptions,
  serializeCredential,
  signalUnknownCredential,
} from '../../utility/webauthn';
import classes from './LoginView.module.css';

type SessionDuration = '1d' | '7d' | '14d' | '30d';

interface PasskeyOptionsData {
  options: Record<string, unknown>;
  challengeId: string;
  rpId: string;
}

interface AuthSessionData {
  authenticated: boolean;
  expiresAt: number | null;
}

export const LoginView = (): JSX.Element => {
  const {
    customTitle,
    authTitle,
    authSubtitle,
    identifierRequired,
    mfaPending,
    mfaPasskeyCount: initialMfaPasskeys,
  } = useSelector((state: State) => state.auth);

  const dispatch = useDispatch();
  const actions = bindActionCreators(
    { login, verifyMfa, logout, completeAuthenticatedSession },
    dispatch
  );

  const [step, setStep] = useState<'credentials' | 'mfa'>(
    mfaPending ? 'mfa' : 'credentials'
  );
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [duration, setDuration] = useState<SessionDuration>('7d');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [passkeyLoading, setPasskeyLoading] = useState(false);
  const [passkeySupported, setPasskeySupported] = useState(false);
  const [mfaPasskeyCount, setMfaPasskeyCount] = useState(initialMfaPasskeys);
  const [mfaCode, setMfaCode] = useState('');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const identifierInputRef = useRef<HTMLInputElement>(null);
  const passwordInputRef = useRef<HTMLInputElement>(null);
  const mfaInputRef = useRef<HTMLInputElement>(null);
  const durationRef = useRef<SessionDuration>(duration);
  const conditionalAbortRef = useRef<AbortController | null>(null);
  const mountedRef = useRef(true);

  useEffect(() => {
    durationRef.current = duration;
  }, [duration]);

  useEffect(() => {
    if (mfaPending) {
      setStep('mfa');
      setMfaPasskeyCount(initialMfaPasskeys);
    }
  }, [mfaPending, initialMfaPasskeys]);

  useEffect(() => {
    if (step === 'mfa') {
      mfaInputRef.current?.focus();
    } else {
      identifierInputRef.current?.focus();
    }
  }, [step]);

  const startConditionalPasskey = useCallback(async () => {
    if (step !== 'credentials') return;
    const caps = await getPasskeyCapabilities();
    if (!mountedRef.current) return;
    setPasskeySupported(caps.supported);
    if (!caps.conditionalGet) return;

    conditionalAbortRef.current?.abort();
    const controller = new AbortController();
    conditionalAbortRef.current = controller;

    let rpId: string | undefined;
    let challengeId: string | undefined;
    try {
      const optRes = await http.post<ApiResponse<PasskeyOptionsData>>(
        '/api/auth/passkey/login/options',
        { duration: durationRef.current }
      );
      if (controller.signal.aborted || !mountedRef.current) return;

      rpId = optRes.data.data.rpId;
      challengeId = optRes.data.data.challengeId;
      const publicKey = parseRequestOptions(optRes.data.data.options);

      const credential = await navigator.credentials.get({
        publicKey,
        signal: controller.signal,
        mediation: 'conditional',
      });
      if (!credential || controller.signal.aborted || !mountedRef.current) return;

      const encoded = serializeCredential(credential);
      try {
        const verifyRes = await http.post<ApiResponse<AuthSessionData>>(
          '/api/auth/passkey/login/verify',
          {
            challengeId,
            credential: encoded,
            duration: durationRef.current,
          }
        );
        const sessionData = verifyRes.data.data;
        if (sessionData?.authenticated) {
          await (actions.completeAuthenticatedSession as any)(
            sessionData.expiresAt ?? null
          );
        }
      } catch (verifyErr: unknown) {
        const httpErr = verifyErr as HttpError<{ error?: string }>;
        if (httpErr?.response?.status === 404) {
          await signalUnknownCredential(rpId, encoded.id);
          if (mountedRef.current) {
            setErrorMessage(
              'This passkey is no longer recognized by this server.'
            );
          }
        } else if (mountedRef.current) {
          setErrorMessage(
            httpErr?.response?.data?.error ||
              'Passkey sign-in failed. Please try again.'
          );
        }
      }
    } catch (err: unknown) {
      if (
        err instanceof DOMException &&
        (err.name === 'NotAllowedError' || err.name === 'AbortError')
      ) {
        return;
      }
      // Keep conditional autofill errors non-blocking for password sign-in.
    }
  }, [step, actions]);

  useEffect(() => {
    mountedRef.current = true;
    void startConditionalPasskey();
    return () => {
      mountedRef.current = false;
      conditionalAbortRef.current?.abort();
      conditionalAbortRef.current = null;
    };
  }, [startConditionalPasskey]);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (submitting || passkeyLoading) return;

    if (identifierRequired && !identifier.trim()) {
      setErrorMessage('Please enter your username or email.');
      identifierInputRef.current?.focus();
      return;
    }

    if (!password) {
      setErrorMessage('Please enter your password.');
      passwordInputRef.current?.focus();
      return;
    }

    setSubmitting(true);
    setErrorMessage(null);
    conditionalAbortRef.current?.abort();

    try {
      const result = await (actions.login as any)({
        ...(identifier.trim() ? { identifier: identifier.trim() } : {}),
        password,
        duration,
      });

      if (result?.mfaRequired) {
        setMfaPasskeyCount(result.passkeyCount ?? 0);
        setMfaCode('');
        setStep('mfa');
        return;
      }

      if (!result?.ok) {
        setErrorMessage(
          result?.error || 'Invalid credentials. Please try again.'
        );
        setPassword('');
        passwordInputRef.current?.focus();
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handlePasskeyLogin = async () => {
    if (submitting || passkeyLoading) return;
    setErrorMessage(null);
    setPasskeyLoading(true);
    conditionalAbortRef.current?.abort();
    const controller = new AbortController();
    conditionalAbortRef.current = controller;

    let rpId: string | undefined;
    let challengeId: string | undefined;
    let credential: Credential | null = null;

    try {
      const optRes = await http.post<ApiResponse<PasskeyOptionsData>>(
        '/api/auth/passkey/login/options',
        { duration }
      );
      rpId = optRes.data.data.rpId;
      challengeId = optRes.data.data.challengeId;
      const publicKey = parseRequestOptions(optRes.data.data.options);

      credential = await navigator.credentials.get({
        publicKey,
        signal: controller.signal,
      });
    } catch (err: unknown) {
      setPasskeyLoading(false);
      if (
        err instanceof DOMException &&
        (err.name === 'NotAllowedError' || err.name === 'AbortError')
      ) {
        void startConditionalPasskey();
        return;
      }
      setErrorMessage(
        err instanceof Error
          ? err.message
          : 'Passkey sign-in failed. Please try again.'
      );
      void startConditionalPasskey();
      return;
    }

    if (!credential || !challengeId) {
      setPasskeyLoading(false);
      void startConditionalPasskey();
      return;
    }

    const encoded = serializeCredential(credential);
    try {
      const verifyRes = await http.post<ApiResponse<AuthSessionData>>(
        '/api/auth/passkey/login/verify',
        {
          challengeId,
          credential: encoded,
          duration,
        }
      );
      const sessionData = verifyRes.data.data;
      if (sessionData?.authenticated) {
        await (actions.completeAuthenticatedSession as any)(
          sessionData.expiresAt ?? null
        );
        return;
      }
      setErrorMessage('Passkey verification failed. Please try again.');
    } catch (verifyErr: unknown) {
      const httpErr = verifyErr as HttpError<{ error?: string }>;
      if (httpErr?.response?.status === 404) {
        await signalUnknownCredential(rpId, encoded.id);
        setErrorMessage(
          'This passkey is no longer recognized by this server.'
        );
      } else {
        setErrorMessage(
          httpErr?.response?.data?.error ||
            'Passkey verification failed. Please try again.'
        );
      }
    } finally {
      setPasskeyLoading(false);
    }
  };

  const handleMfaSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (submitting || passkeyLoading) return;

    if (!mfaCode.trim()) {
      setErrorMessage('Enter your 6-digit authenticator code or recovery code.');
      mfaInputRef.current?.focus();
      return;
    }

    setSubmitting(true);
    setErrorMessage(null);
    try {
      const result = await (actions.verifyMfa as any)(mfaCode.trim());
      if (result?.lockedOut) {
        setStep('credentials');
        setMfaCode('');
        setPassword('');
        setErrorMessage(
          result.error || 'Too many failed attempts. Please sign in again.'
        );
      } else if (!result?.ok) {
        setErrorMessage(
          result?.error || 'Invalid verification code. Please try again.'
        );
        mfaInputRef.current?.focus();
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleMfaPasskey = async () => {
    if (submitting || passkeyLoading) return;
    setErrorMessage(null);
    setPasskeyLoading(true);
    let challengeId: string | undefined;
    let credential: Credential | null = null;
    try {
      const optRes = await http.post<ApiResponse<PasskeyOptionsData>>(
        '/api/auth/mfa/passkey/options'
      );
      challengeId = optRes.data.data.challengeId;
      const publicKey = parseRequestOptions(optRes.data.data.options);
      credential = await navigator.credentials.get({ publicKey });
    } catch (err: unknown) {
      setPasskeyLoading(false);
      if (
        err instanceof DOMException &&
        (err.name === 'NotAllowedError' || err.name === 'AbortError')
      ) {
        return;
      }
      setErrorMessage(
        err instanceof Error ? err.message : 'Passkey verification failed.'
      );
      return;
    }

    if (!credential || !challengeId) {
      setPasskeyLoading(false);
      return;
    }

    try {
      const encoded = serializeCredential(credential);
      const verifyRes = await http.post<ApiResponse<AuthSessionData>>(
        '/api/auth/mfa/passkey/verify',
        { challengeId, credential: encoded }
      );
      const sessionData = verifyRes.data.data;
      if (sessionData?.authenticated) {
        await (actions.completeAuthenticatedSession as any)(
          sessionData.expiresAt ?? null
        );
        return;
      }
      setErrorMessage('Passkey verification failed.');
    } catch (err: unknown) {
      const httpErr = err as HttpError<{ error?: string; lockedOut?: boolean }>;
      if (httpErr?.response?.data?.lockedOut) {
        setStep('credentials');
        setMfaCode('');
        setPassword('');
      }
      setErrorMessage(
        httpErr?.response?.data?.error || 'Passkey verification failed.'
      );
    } finally {
      setPasskeyLoading(false);
    }
  };

  const handleCancelMfa = async () => {
    setErrorMessage(null);
    try {
      await (actions.logout as any)();
    } catch {
      // Ignore cleanup errors when returning to credentials form.
    }
    setMfaCode('');
    setPassword('');
    setStep('credentials');
  };

  const title = authTitle || customTitle || 'Ignis';
  const subtitle = authSubtitle || 'Self-Hosted Startpage';

  return (
    <div className={classes.Viewport}>
      <div className={classes.GridOverlay} aria-hidden="true" />
      <div className={classes.OrbTopLeft} aria-hidden="true" />
      <div className={classes.OrbBottomRight} aria-hidden="true" />

      <main className={classes.Main}>
        <div className={classes.Brand}>
          <div className={classes.EmblemWrap} aria-hidden="true">
            <div className={classes.EmblemOuter}>
              <div className={classes.EmblemInner}>
                <svg
                  viewBox="0 0 36 36"
                  width="40"
                  height="40"
                  fill="none"
                  xmlns="http://www.w3.org/2000/svg"
                >
                  <path
                    d="M18 3.2L6.5 7.8V16.8C6.5 24.1 11.4 30.6 18 32.8C24.6 30.6 29.5 24.1 29.5 16.8V7.8L18 3.2Z"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinejoin="round"
                  />
                  <path
                    d="M18.6 10.2C19.1 13.7 16.8 15.8 15.5 17.4C14.2 18.9 13.7 20.4 13.7 22.1C13.7 24.7 15.7 26.8 18.3 26.8C21.1 26.8 23.1 24.5 23.1 21.6C23.1 19.1 21.6 16.9 20.3 15.4C20.3 16.9 19.7 18.1 18.8 18.8C19.7 16.4 19.9 13 18.6 10.2Z"
                    fill="currentColor"
                  />
                </svg>
              </div>
            </div>
            <span className={classes.EmblemSparkle}>
              <svg
                viewBox="0 0 24 24"
                width="12"
                height="12"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.4"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9L12 3z" />
              </svg>
            </span>
          </div>

          <h1 className={classes.Title}>{title}</h1>
          <p className={classes.Tagline}>{subtitle}</p>

          <div className={classes.Pills}>
            <span className={`${classes.Pill} ${classes.PillCyan}`}>
              <svg
                viewBox="0 0 24 24"
                width="12"
                height="12"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <rect x="2" y="3" width="20" height="7" rx="2" />
                <rect x="2" y="14" width="20" height="7" rx="2" />
                <line x1="6" y1="6.5" x2="6.01" y2="6.5" />
                <line x1="6" y1="17.5" x2="6.01" y2="17.5" />
              </svg>
              Self-Hosted
            </span>
            <span className={`${classes.Pill} ${classes.PillViolet}`}>
              <svg
                viewBox="0 0 24 24"
                width="12"
                height="12"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
              </svg>
              Argon2id
            </span>
            <span className={`${classes.Pill} ${classes.PillEmerald}`}>
              <svg
                viewBox="0 0 24 24"
                width="12"
                height="12"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d="M2 12a10 10 0 0 1 18-6" />
                <path d="M5 15a7 7 0 0 1 13-3" />
                <path d="M8 18a4 4 0 0 1 7-2" />
                <circle cx="12" cy="12" r="1" />
              </svg>
              Passkey / 2FA Optional
            </span>
          </div>
        </div>

        {step === 'credentials' ? (
          <form className={classes.Card} onSubmit={handleSubmit} noValidate>
            <div className={classes.CardHeader}>
              <div className={classes.CardHeaderText}>
                <h2 id="ignis-login-heading" className={classes.CardHeading}>
                  Sign in
                </h2>
                <p className={classes.CardSubheading}>
                  Authenticate to access your dashboard
                </p>
              </div>
              <div className={classes.CardIconBadge} aria-hidden="true">
                <svg
                  viewBox="0 0 24 24"
                  width="20"
                  height="20"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <rect x="3" y="11" width="18" height="11" rx="2" ry="2" />
                  <path d="M7 11V7a5 5 0 0 1 10 0v4" />
                </svg>
              </div>
            </div>

            {errorMessage && (
              <div
                role="alert"
                aria-live="assertive"
                className={classes.Alert}
              >
                <svg
                  className={classes.AlertIcon}
                  viewBox="0 0 24 24"
                  width="16"
                  height="16"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z" />
                  <line x1="12" y1="9" x2="12" y2="13" />
                  <line x1="12" y1="17" x2="12.01" y2="17" />
                </svg>
                <span>{errorMessage}</span>
              </div>
            )}

            <div className={classes.Fields}>
              <div className={classes.Field}>
                <label
                  htmlFor="ignis-login-username"
                  className={classes.Label}
                >
                  Username or Email
                </label>
                <div className={classes.ControlWrap}>
                  <span className={classes.LeadingIcon} aria-hidden="true">
                    <svg
                      viewBox="0 0 24 24"
                      width="16"
                      height="16"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    >
                      <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" />
                      <circle cx="12" cy="7" r="4" />
                    </svg>
                  </span>
                  <input
                    ref={identifierInputRef}
                    id="ignis-login-username"
                    name="username"
                    type="text"
                    className={classes.Input}
                    autoComplete="username webauthn"
                    autoCapitalize="none"
                    spellCheck={false}
                    enterKeyHint="next"
                    aria-describedby="ignis-login-heading"
                    placeholder={
                      identifierRequired
                        ? 'Enter username or email'
                        : 'Optional username or email'
                    }
                    required={identifierRequired}
                    autoFocus
                    disabled={submitting || passkeyLoading}
                    value={identifier}
                    onChange={(e) => {
                      setIdentifier(e.target.value);
                      if (errorMessage) setErrorMessage(null);
                    }}
                  />
                </div>
              </div>

              <div className={classes.Field}>
                <label
                  htmlFor="ignis-login-password"
                  className={classes.Label}
                >
                  Password
                </label>
                <div className={classes.ControlWrap}>
                  <span className={classes.LeadingIcon} aria-hidden="true">
                    <svg
                      viewBox="0 0 24 24"
                      width="16"
                      height="16"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    >
                      <rect x="3" y="11" width="18" height="11" rx="2" ry="2" />
                      <path d="M7 11V7a5 5 0 0 1 10 0v4" />
                    </svg>
                  </span>
                  <input
                    ref={passwordInputRef}
                    id="ignis-login-password"
                    name="password"
                    type={showPassword ? 'text' : 'password'}
                    className={`${classes.Input} ${classes.PasswordInput}`}
                    autoComplete="current-password"
                    enterKeyHint="done"
                    placeholder="Enter password"
                    required
                    disabled={submitting || passkeyLoading}
                    value={password}
                    onChange={(e) => {
                      setPassword(e.target.value);
                      if (errorMessage) setErrorMessage(null);
                    }}
                  />
                  <button
                    type="button"
                    className={classes.VisibilityButton}
                    onClick={() => setShowPassword((prev) => !prev)}
                    aria-label={
                      showPassword ? 'Hide password' : 'Show password'
                    }
                    aria-pressed={showPassword}
                    disabled={submitting || passkeyLoading}
                  >
                    {showPassword ? (
                      <svg
                        viewBox="0 0 24 24"
                        width="16"
                        height="16"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        aria-hidden="true"
                      >
                        <path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94" />
                        <path d="M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19" />
                        <line x1="1" y1="1" x2="23" y2="23" />
                      </svg>
                    ) : (
                      <svg
                        viewBox="0 0 24 24"
                        width="16"
                        height="16"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        aria-hidden="true"
                      >
                        <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" />
                        <circle cx="12" cy="12" r="3" />
                      </svg>
                    )}
                  </button>
                </div>
              </div>

              <div className={classes.Field}>
                <label
                  htmlFor="ignis-login-duration"
                  className={classes.Label}
                >
                  Session duration
                </label>
                <div className={classes.ControlWrap}>
                  <span className={classes.LeadingIcon} aria-hidden="true">
                    <svg
                      viewBox="0 0 24 24"
                      width="16"
                      height="16"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    >
                      <circle cx="12" cy="12" r="10" />
                      <polyline points="12 6 12 12 16 14" />
                    </svg>
                  </span>
                  <select
                    id="ignis-login-duration"
                    name="duration"
                    className={classes.Select}
                    disabled={submitting || passkeyLoading}
                    value={duration}
                    onChange={(e) =>
                      setDuration(e.target.value as SessionDuration)
                    }
                  >
                    <option value="1d">24 hours</option>
                    <option value="7d">7 days</option>
                    <option value="14d">14 days</option>
                    <option value="30d">30 days</option>
                  </select>
                  <span className={classes.TrailingChevron} aria-hidden="true">
                    <svg
                      viewBox="0 0 24 24"
                      width="16"
                      height="16"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    >
                      <polyline points="6 9 12 15 18 9" />
                    </svg>
                  </span>
                </div>
              </div>
            </div>

            <button
              type="submit"
              className={classes.SubmitButton}
              disabled={submitting || passkeyLoading}
            >
              {submitting ? (
                <>
                  <svg
                    className={classes.Spin}
                    viewBox="0 0 24 24"
                    width="16"
                    height="16"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2.2"
                    aria-hidden="true"
                  >
                    <path d="M21 12a9 9 0 1 1-6.219-8.56" />
                  </svg>
                  Verifying
                </>
              ) : (
                <>
                  <svg
                    viewBox="0 0 24 24"
                    width="16"
                    height="16"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                  >
                    <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
                    <path d="M9 12l2 2 4-4" />
                  </svg>
                  Sign in
                </>
              )}
            </button>

            {passkeySupported && (
              <div className={classes.PasskeySection}>
                <div className={classes.Divider}>
                  <span className={classes.DividerLine} />
                  <span>Or</span>
                  <span className={classes.DividerLine} />
                </div>
                <button
                  type="button"
                  onClick={handlePasskeyLogin}
                  disabled={submitting || passkeyLoading}
                  className={classes.PasskeyButton}
                >
                  {passkeyLoading ? (
                    <>
                      <svg
                        className={classes.Spin}
                        viewBox="0 0 24 24"
                        width="16"
                        height="16"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2.2"
                        aria-hidden="true"
                      >
                        <path d="M21 12a9 9 0 1 1-6.219-8.56" />
                      </svg>
                      Checking passkey
                    </>
                  ) : (
                    <>
                      <svg
                        viewBox="0 0 24 24"
                        width="16"
                        height="16"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        aria-hidden="true"
                      >
                        <path d="M2 12C2 6.5 6.5 2 12 2a10 10 0 0 1 8 4" />
                        <path d="M5 19.5C5.5 18 6 15 6 12c0-.7.12-1.37.34-2" />
                        <path d="M17.29 21.02c.12-.6.43-2.3.5-3.02" />
                        <path d="M12 10a2 2 0 0 0-2 2c0 1.02-.1 2.51-.26 4" />
                        <path d="M8.65 22c.21-.66.45-1.32.57-2" />
                        <path d="M14 13.12c0 2.38 0 6.38-1 8.88" />
                        <path d="M2 16h.01" />
                        <path d="M21.8 16c.2-2 .131-5.354 0-6" />
                        <path d="M9 6.8a6 6 0 0 1 9 5.2c0 .47 0 1.17-.02 2" />
                      </svg>
                      Sign in with Passkey
                    </>
                  )}
                </button>
              </div>
            )}
          </form>
        ) : (
          <form className={classes.Card} onSubmit={handleMfaSubmit} noValidate>
            <div className={classes.CardHeader}>
              <div className={classes.CardHeaderText}>
                <h2 id="ignis-mfa-heading" className={classes.CardHeading}>
                  Two-Factor Verification
                </h2>
                <p className={classes.CardSubheading}>
                  Enter your 6-digit authenticator code or a recovery code
                </p>
              </div>
              <div className={classes.CardIconBadge} aria-hidden="true">
                <svg
                  viewBox="0 0 24 24"
                  width="20"
                  height="20"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <circle cx="7.5" cy="15.5" r="5.5" />
                  <path d="M21 2l-9.6 9.6" />
                  <path d="M15.5 7.5l3 3L22 7l-3-3" />
                </svg>
              </div>
            </div>

            {errorMessage && (
              <div
                role="alert"
                aria-live="assertive"
                className={classes.Alert}
              >
                <svg
                  className={classes.AlertIcon}
                  viewBox="0 0 24 24"
                  width="16"
                  height="16"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z" />
                  <line x1="12" y1="9" x2="12" y2="13" />
                  <line x1="12" y1="17" x2="12.01" y2="17" />
                </svg>
                <span>{errorMessage}</span>
              </div>
            )}

            <div className={classes.Field}>
              <label htmlFor="ignis-mfa-code" className={classes.Label}>
                Verification Code
              </label>
              <div className={classes.ControlWrap}>
                <span className={classes.LeadingIcon} aria-hidden="true">
                  <svg
                    viewBox="0 0 24 24"
                    width="16"
                    height="16"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  >
                    <circle cx="7.5" cy="15.5" r="5.5" />
                    <path d="M21 2l-9.6 9.6" />
                  </svg>
                </span>
                <input
                  ref={mfaInputRef}
                  id="ignis-mfa-code"
                  name="code"
                  type="text"
                  autoComplete="one-time-code"
                  spellCheck={false}
                  autoCapitalize="none"
                  enterKeyHint="done"
                  aria-describedby="ignis-mfa-heading"
                  placeholder="123456 or XXXX-XXXX"
                  required
                  autoFocus
                  disabled={submitting || passkeyLoading}
                  value={mfaCode}
                  onChange={(e) => {
                    setMfaCode(e.target.value);
                    if (errorMessage) setErrorMessage(null);
                  }}
                  className={`${classes.Input} ${classes.CodeInput}`}
                />
              </div>
            </div>

            <button
              type="submit"
              className={classes.SubmitButton}
              disabled={submitting || passkeyLoading}
            >
              {submitting ? 'Verifying' : 'Verify and sign in'}
            </button>

            {mfaPasskeyCount > 0 && passkeySupported && (
              <button
                type="button"
                onClick={handleMfaPasskey}
                disabled={submitting || passkeyLoading}
                className={classes.PasskeyButton}
              >
                {passkeyLoading ? 'Checking passkey' : 'Verify with Passkey'}
              </button>
            )}

            <button
              type="button"
              onClick={handleCancelMfa}
              disabled={submitting || passkeyLoading}
              className={classes.BackButton}
            >
              <svg
                viewBox="0 0 24 24"
                width="14"
                height="14"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <line x1="19" y1="12" x2="5" y2="12" />
                <polyline points="12 19 5 12 12 5" />
              </svg>
              Back to sign in
            </button>
          </form>
        )}

        <p className={classes.Footer}>
          {title} / Argon2id / HttpOnly Session / Optional Passkey and 2FA
        </p>
      </main>
    </div>
  );
};
