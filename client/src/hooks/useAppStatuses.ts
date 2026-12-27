import { useEffect } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { bindActionCreators } from 'redux';
import { actionCreators } from '../store';
import { State } from '../store/reducers';

const clampIntervalSec = (raw: number | undefined): number => {
  const n = Number(raw);
  if (!Number.isFinite(n)) return 60;
  return Math.min(3600, Math.max(15, Math.round(n)));
};

// Poll GET /api/apps/status while authenticated and showAppStatus is enabled.
// Automatically pauses when the browser tab is hidden (document.hidden === true)
// and fetches + resumes cleanly when the tab becomes visible again.
export const useAppStatuses = (): void => {
  const isAuthenticated = useSelector(
    (state: State) => state.auth.isAuthenticated
  );
  const configLoading = useSelector((state: State) => state.config.loading);
  const showAppStatus = useSelector(
    (state: State) => state.config.config.showAppStatus ?? true
  );
  const statusCheckInterval = useSelector(
    (state: State) => state.config.config.statusCheckInterval
  );

  const dispatch = useDispatch();
  const { getAppStatuses } = bindActionCreators(actionCreators, dispatch);

  useEffect(() => {
    if (!isAuthenticated || configLoading || !showAppStatus) {
      return;
    }

    const intervalMs = clampIntervalSec(statusCheckInterval) * 1000;
    let timerId: number | null = null;

    const clearTimer = (): void => {
      if (timerId !== null) {
        window.clearInterval(timerId);
        timerId = null;
      }
    };

    const startPolling = (): void => {
      clearTimer();
      if (document.hidden) return;
      getAppStatuses();
      timerId = window.setInterval(() => {
        if (!document.hidden) {
          getAppStatuses();
        }
      }, intervalMs);
    };

    const handleVisibilityChange = (): void => {
      if (document.hidden) {
        clearTimer();
      } else {
        startPolling();
      }
    };

    startPolling();
    document.addEventListener('visibilitychange', handleVisibilityChange);

    return () => {
      clearTimer();
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [isAuthenticated, configLoading, showAppStatus, statusCheckInterval]);
};
