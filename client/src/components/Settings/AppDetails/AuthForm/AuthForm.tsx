import { FormEvent, Fragment, useEffect, useState, useRef } from 'react';

// Redux
import { useSelector, useDispatch } from 'react-redux';
import { bindActionCreators } from 'redux';
import { actionCreators } from '../../../../store';
import { State } from '../../../../store/reducers';
import { parseTokenExpire } from '../../../../utility';

// Other
import { InputGroup, Button } from '../../../UI';
import classes from '../AppDetails.module.css';

export const AuthForm = (): JSX.Element => {
  const { isAuthenticated, expiresAt, usernameRequired } = useSelector(
    (state: State) => state.auth
  );

  const dispatch = useDispatch();
  const { login, logout } = bindActionCreators(actionCreators, dispatch);

  const [tokenExpires, setTokenExpires] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [formData, setFormData] = useState({
    username: '',
    password: '',
    duration: '14d',
  });

  const usernameInputRef = useRef<HTMLInputElement>(null);
  const passwordInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (isAuthenticated) return;
    if (usernameRequired) {
      usernameInputRef.current?.focus();
    } else {
      passwordInputRef.current?.focus();
    }
  }, [isAuthenticated, usernameRequired]);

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
        ...(usernameRequired ? { username: formData.username.trim() } : {}),
        password: formData.password,
        duration: formData.duration,
      });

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

  return (
    <Fragment>
      {!isAuthenticated ? (
        <form onSubmit={formHandler}>
          <h1 className={classes.AuthTitle}>Sign in</h1>

          {usernameRequired && (
            <InputGroup>
              <label htmlFor="auth-username">Username</label>
              <input
                type="text"
                id="auth-username"
                name="username"
                placeholder="Enter username"
                autoComplete="username"
                autoCapitalize="none"
                spellCheck={false}
                ref={usernameInputRef}
                value={formData.username}
                onChange={(e) => {
                  setFormData({ ...formData, username: e.target.value });
                  if (errorMessage) setErrorMessage(null);
                }}
              />
            </InputGroup>
          )}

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
              <option value="1d">1 day</option>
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

          <Button type="submit">{submitting ? 'Signing in' : 'Sign in'}</Button>
        </form>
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
