import { lazy, Suspense } from 'react';
import { Link } from 'react-router-dom';

// Redux
import { useDispatch, useSelector } from 'react-redux';
import { bindActionCreators } from 'redux';
import { actionCreators } from '../../../store';
import { State } from '../../../store/reducers';

// CSS
import classes from './Header.module.css';

// Components
import { CalendarNext } from '../../Widgets/CalendarWidget/CalendarNext';
import { CalendarState } from '../../Widgets/CalendarWidget/useCalendar';

import { DateTime, Greeting } from './Clock';

const WeatherWidget = lazy(() =>
  import('../../Widgets/WeatherWidget/WeatherWidget').then((m) => ({
    default: m.WeatherWidget,
  }))
);
const PiholeWidget = lazy(() =>
  import('../../Widgets/PiholeWidget/PiholeWidget').then((m) => ({
    default: m.PiholeWidget,
  }))
);

interface Props {
  // Shared with the Upcoming section, so both use one request.
  calendar: CalendarState;
}

export const Header = ({ calendar }: Props): JSX.Element => {
  const {
    hideHeader,
    hideDate,
    showTime,
    calendarShowNext,
    WEATHER_API_KEY,
  } = useSelector((state: State) => state.config.config);
  // Pi-hole and weather are only for logged-in users (the server enforces
  // this too). Not mounting them means guests don't even request the data. The
  // server sends the real key only to admins, so an empty key also means
  // weather is off: skip the request and the WebSocket.
  const isAuthenticated = useSelector(
    (state: State) => state.auth.isAuthenticated
  );
  const dispatch = useDispatch();
  const { logout } = bindActionCreators(actionCreators, dispatch);

  return (
    <header className={classes.Header}>
      <div className={classes.TopBar}>
        <div className={classes.TopBarLeft}>
          {(!hideDate || showTime) && <DateTime />}
        </div>

        <div className={classes.TopBarActions}>
          <Link to="/settings" className={classes.SettingsLink}>
            Go to Settings
          </Link>
          {isAuthenticated && (
            <button
              type="button"
              className={classes.SignOutButton}
              onClick={() => void (logout as any)()}
              aria-label="Sign out"
            >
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
                <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
                <polyline points="16 17 21 12 16 7" />
                <line x1="21" y1="12" x2="9" y2="12" />
              </svg>
              <span>Sign out</span>
            </button>
          )}
        </div>
      </div>

      {!hideHeader && (
        <div className={classes.HeaderMain}>
          <div className={classes.HeaderGreeting}>
            <Greeting />
            {calendarShowNext && <CalendarNext calendar={calendar} />}
          </div>
          <div className={classes.HeaderWidgets}>
            {isAuthenticated && (
              <Suspense fallback={null}>
                <PiholeWidget />
              </Suspense>
            )}
            {isAuthenticated && !!WEATHER_API_KEY && (
              <Suspense fallback={null}>
                <WeatherWidget />
              </Suspense>
            )}
          </div>
        </div>
      )}
    </header>
  );
};
