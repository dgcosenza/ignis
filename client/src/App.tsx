import { useEffect, lazy, Suspense } from 'react';

// Redux
import { useDispatch, useSelector } from 'react-redux';
import { bindActionCreators } from 'redux';
import { bootstrapSession } from './store/action-creators/auth';
import { setTheme } from './store/action-creators/theme';
import { logout } from './store/action-creators/auth';
import { createNotification } from './store/action-creators/notification';
import { store } from './store/store';
import { State } from './store/reducers';

// Utils
import { parsePABToTheme } from './utility/parseTheme';

// LoginView stays eager and minimal so login-gated first loads never download
// or evaluate react-router, dashboard grids, or icon bundles.
import { LoginView } from './components/Auth/LoginView';
import { Spinner } from './components/UI/Spinner/Spinner';

const DashboardRouter = lazy(() =>
  import('./DashboardRouter').then((m) => ({ default: m.DashboardRouter }))
);

// Bootstrap session via GET /api/auth/session (always HTTP 200) before loading
// protected dashboard data so login-gated deployments never fire 401 requests.
store.dispatch<any>(bootstrapSession());

export const App = (): JSX.Element => {
  const { config, loading } = useSelector((state: State) => state.config);
  const {
    isAuthenticated,
    expiresAt,
    sessionReady,
    requireLogin,
    sessionTheme,
    customTitle,
  } = useSelector((state: State) => state.auth);

  const dispatch = useDispatch();
  const actions = bindActionCreators(
    { setTheme, logout, createNotification },
    dispatch
  );

  useEffect(() => {
    if (localStorage.theme) {
      actions.setTheme(parsePABToTheme(localStorage.theme), false);
    }
  }, []);

  // Automatically log out when the active session expires.
  useEffect(() => {
    if (!isAuthenticated || !expiresAt) return;

    const id = window.setInterval(() => {
      if (Date.now() > expiresAt * 1000) {
        window.clearInterval(id);
        void (actions.logout as any)();
        actions.createNotification({
          title: 'Info',
          message: 'Session expired. You have been logged out.',
        });
      }
    }, 30000);

    return () => window.clearInterval(id);
  }, [isAuthenticated, expiresAt]);

  // Apply configured server theme if the user has no personal theme override.
  useEffect(() => {
    if (localStorage.theme) return;
    if (!loading) {
      actions.setTheme(parsePABToTheme(config.defaultTheme), false);
    } else if (sessionReady && sessionTheme?.colors) {
      actions.setTheme(sessionTheme.colors, false);
    }
  }, [loading, config.defaultTheme, sessionReady, sessionTheme]);

  useEffect(() => {
    if (sessionReady && customTitle) {
      document.title = customTitle;
    }
  }, [sessionReady, customTitle]);

  // Push the configured dashboard width to the --dashboard-width CSS variable
  // (read by Layout's .Container). Clamp to 30-100 so a transient empty/invalid
  // value while typing in Settings can't collapse the layout.
  useEffect(() => {
    const raw = Number(config.dashboardWidth);
    const pct = Number.isFinite(raw) ? Math.min(100, Math.max(30, raw)) : 75;
    document.body.style.setProperty('--dashboard-width', `${pct}%`);
  }, [config.dashboardWidth]);

  // Push the configured column counts to the grids' CSS variables (read by
  // AppGrid / BookmarkGrid). The wide-screen (lg) value is the setting; the
  // narrower breakpoints are capped at it so a smaller screen never shows more
  // columns than configured. Clamp to 1-12 to guard transient/invalid input.
  useEffect(() => {
    const setCols = (prefix: string, value: number) => {
      const n = Number.isFinite(value) ? Math.min(12, Math.max(1, value)) : 4;
      document.body.style.setProperty(`${prefix}-sm`, `${Math.min(2, n)}`);
      document.body.style.setProperty(`${prefix}-md`, `${Math.min(3, n)}`);
      document.body.style.setProperty(`${prefix}-lg`, `${n}`);
    };
    setCols('--apps-cols', Number(config.appsColumns));
    setCols('--bm-cols', Number(config.bookmarksColumns));
  }, [config.appsColumns, config.bookmarksColumns]);

  if (!sessionReady) {
    return (
      <main
        style={{
          minHeight: '100dvh',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <Spinner />
      </main>
    );
  }

  if (requireLogin && !isAuthenticated) {
    return <LoginView />;
  }

  return (
    <Suspense
      fallback={
        <main
          style={{
            minHeight: '100dvh',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <Spinner />
        </main>
      }
    >
      <DashboardRouter />
    </Suspense>
  );
};
