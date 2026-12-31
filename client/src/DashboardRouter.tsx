import { useEffect, lazy, Suspense } from 'react';
import { BrowserRouter, Routes, Route } from 'react-router-dom';
import { useSelector } from 'react-redux';
import { State } from './store/reducers';
import { checkVersion } from './utility';
import { Home } from './components/Home/Home';
import { NotificationCenter } from './components/NotificationCenter/NotificationCenter';
import { BackToTop } from './components/UI/BackToTop/BackToTop';
import { Spinner } from './components/UI/Spinner/Spinner';
import { ProtectedRoute } from './components/Routing/ProtectedRoute';
import { useAppStatuses } from './hooks/useAppStatuses';

const Apps = lazy(() =>
  import('./components/Apps/Apps').then((m) => ({ default: m.Apps }))
);
const Settings = lazy(() =>
  import('./components/Settings/Settings').then((m) => ({ default: m.Settings }))
);
const Bookmarks = lazy(() =>
  import('./components/Bookmarks/Bookmarks').then((m) => ({
    default: m.Bookmarks,
  }))
);

export const DashboardRouter = (): JSX.Element => {
  const { config } = useSelector((state: State) => state.config);

  useAppStatuses();

  useEffect(() => {
    if (config.automaticUpdates && (config.showPopups ?? true)) {
      const useDefaults = config.useDefaults ?? true;
      const defaultUpdateUrl = undefined;
      const urlToUse = useDefaults
        ? defaultUpdateUrl
        : config.updateUrl || undefined;
      void checkVersion(false, urlToUse, true);
    }
  }, [
    config.automaticUpdates,
    config.showPopups,
    config.useDefaults,
    config.updateUrl,
  ]);

  return (
    <>
      <BrowserRouter>
        <Suspense fallback={<Spinner />}>
          <Routes>
            <Route path="/" element={<Home />} />
            <Route
              path="/applications"
              element={
                <ProtectedRoute>
                  <Apps searching={false} />
                </ProtectedRoute>
              }
            />
            <Route
              path="/bookmarks"
              element={
                <ProtectedRoute>
                  <Bookmarks searching={false} />
                </ProtectedRoute>
              }
            />
            <Route path="/settings/*" element={<Settings />} />
          </Routes>
        </Suspense>
      </BrowserRouter>
      <NotificationCenter />
      <BackToTop />
    </>
  );
};
