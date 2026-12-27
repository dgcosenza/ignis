import { FormEvent, useEffect, useRef, useState } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { bindActionCreators } from 'redux';
import { login } from '../../store/action-creators/auth';
import { State } from '../../store/reducers';
import classes from './LoginView.module.css';

export const LoginView = (): JSX.Element => {
  const { customTitle, usernameRequired } = useSelector(
    (state: State) => state.auth
  );

  const dispatch = useDispatch();
  const actions = bindActionCreators({ login }, dispatch);

  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [duration, setDuration] = useState('14d');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const usernameInputRef = useRef<HTMLInputElement>(null);
  const passwordInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (usernameRequired) {
      usernameInputRef.current?.focus();
    } else {
      passwordInputRef.current?.focus();
    }
  }, [usernameRequired]);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (submitting) return;

    if (usernameRequired && !username.trim()) {
      setErrorMessage('Please enter your username.');
      usernameInputRef.current?.focus();
      return;
    }

    if (!password) {
      setErrorMessage('Please enter your password.');
      passwordInputRef.current?.focus();
      return;
    }

    setSubmitting(true);
    setErrorMessage(null);

    try {
      const result = await (actions.login as any)({
        ...(usernameRequired ? { username: username.trim() } : {}),
        password,
        duration,
      });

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

  const title = customTitle || 'Ignis';

  return (
    <main className={classes.Viewport}>
      <section className={classes.Card} aria-labelledby="ignis-login-heading">
        <div className={classes.Brand}>
          <div className={classes.LogoBadge} aria-hidden="true">
            <svg
              className={classes.FlameIcon}
              viewBox="0 0 32 32"
              width="28"
              height="28"
              fill="none"
              xmlns="http://www.w3.org/2000/svg"
            >
              <path
                d="M16.8 3.2C17.4 7.8 14.3 10.7 12.6 12.8C10.9 14.9 10.2 16.9 10.2 19.2C10.2 22.8 12.9 25.8 16.5 25.8C20.4 25.8 23.2 22.6 23.2 18.6C23.2 15.1 21.1 12.1 19.3 10.1C19.3 12.1 18.4 13.7 17.1 14.6C18.4 11.4 18.6 6.8 16.8 3.2Z"
                fill="currentColor"
              />
              <path
                d="M16.3 16.4C15.1 17.8 14.2 19.1 14.2 20.8C14.2 22.4 15.3 23.7 16.9 23.7C18.5 23.7 19.7 22.4 19.7 20.6C19.7 19 18.6 17.6 17.6 16.6C17.5 17.6 17 18.3 16.4 18.8C16.7 17.9 16.7 17.1 16.3 16.4Z"
                fill="var(--color-background)"
              />
            </svg>
          </div>
          <h1 id="ignis-login-heading" className={classes.Title}>
            {title}
          </h1>
          <p className={classes.Subtitle}>
            Sign in to access your dashboard
          </p>
        </div>

        <form className={classes.Form} onSubmit={handleSubmit} noValidate>
          {usernameRequired && (
            <div className={classes.Field}>
              <label htmlFor="ignis-login-username" className={classes.Label}>
                Username
              </label>
              <input
                ref={usernameInputRef}
                id="ignis-login-username"
                name="username"
                type="text"
                className={classes.Input}
                autoComplete="username"
                autoCapitalize="none"
                spellCheck={false}
                placeholder="Enter username"
                required
                disabled={submitting}
                value={username}
                onChange={(e) => {
                  setUsername(e.target.value);
                  if (errorMessage) setErrorMessage(null);
                }}
              />
            </div>
          )}

          <div className={classes.Field}>
            <label htmlFor="ignis-login-password" className={classes.Label}>
              Password
            </label>
            <div className={classes.PasswordWrap}>
              <input
                ref={passwordInputRef}
                id="ignis-login-password"
                name="password"
                type={showPassword ? 'text' : 'password'}
                className={`${classes.Input} ${classes.PasswordInput}`}
                autoComplete="current-password"
                placeholder="Enter password"
                required
                disabled={submitting}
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
                aria-label={showPassword ? 'Hide password' : 'Show password'}
                aria-pressed={showPassword}
                disabled={submitting}
              >
                {showPassword ? (
                  <svg
                    viewBox="0 0 24 24"
                    width="20"
                    height="20"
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
                    width="20"
                    height="20"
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
            <label htmlFor="ignis-login-duration" className={classes.Label}>
              Session duration
            </label>
            <select
              id="ignis-login-duration"
              name="duration"
              className={classes.Select}
              disabled={submitting}
              value={duration}
              onChange={(e) => setDuration(e.target.value)}
            >
              <option value="1d">1 day</option>
              <option value="7d">7 days</option>
              <option value="14d">14 days</option>
              <option value="30d">30 days</option>
            </select>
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
                width="18"
                height="18"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <circle cx="12" cy="12" r="10" />
                <line x1="12" y1="8" x2="12" y2="12" />
                <line x1="12" y1="16" x2="12.01" y2="16" />
              </svg>
              <span>{errorMessage}</span>
            </div>
          )}

          <button
            type="submit"
            className={classes.SubmitButton}
            disabled={submitting}
          >
            {submitting ? 'Signing in' : 'Sign in'}
          </button>
        </form>
      </section>
    </main>
  );
};
