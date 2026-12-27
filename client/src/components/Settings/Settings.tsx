import { lazy, Suspense } from 'react';
import { NavLink, Link, Routes, Route, Navigate } from 'react-router-dom';

// Redux
import { useDispatch, useSelector } from 'react-redux';
import { bindActionCreators } from 'redux';
import { actionCreators } from '../../store';
import { State } from '../../store/reducers';

// CSS
import classes from './Settings.module.css';

// Components
import { Container, Spinner } from '../UI';
import { AuthForm } from './AppDetails/AuthForm/AuthForm';

const GeneralSettings = lazy(() =>
  import('./GeneralSettings/GeneralSettings').then((m) => ({
    default: m.GeneralSettings,
  }))
);
const UISettings = lazy(() =>
  import('./UISettings/UISettings').then((m) => ({ default: m.UISettings }))
);
const WeatherSettings = lazy(() =>
  import('./WeatherSettings/WeatherSettings').then((m) => ({
    default: m.WeatherSettings,
  }))
);
const PiholeSettings = lazy(() =>
  import('./PiholeSettings/PiholeSettings').then((m) => ({
    default: m.PiholeSettings,
  }))
);
const CalendarSettings = lazy(() =>
  import('./CalendarSettings/CalendarSettings').then((m) => ({
    default: m.CalendarSettings,
  }))
);
const DockerSettings = lazy(() =>
  import('./DockerSettings/DockerSettings').then((m) => ({
    default: m.DockerSettings,
  }))
);
const Themer = lazy(() =>
  import('./Themer/Themer').then((m) => ({ default: m.Themer }))
);
const StyleSettings = lazy(() =>
  import('./StyleSettings/StyleSettings').then((m) => ({
    default: m.StyleSettings,
  }))
);
const AppDetails = lazy(() =>
  import('./AppDetails/AppDetails').then((m) => ({ default: m.AppDetails }))
);

// React Router 6+ dropped NavLink's activeClassName; className takes a
// function of the link state instead.
const navLinkClass = ({ isActive }: { isActive: boolean }): string =>
  isActive
    ? `${classes.SettingsNavLink} ${classes.SettingsNavLinkActive}`
    : classes.SettingsNavLink;

export const Settings = (): JSX.Element => {
  const isAuthenticated = useSelector(
    (state: State) => state.auth.isAuthenticated
  );
  const dispatch = useDispatch();
  const { logout } = bindActionCreators(actionCreators, dispatch);

  return (
    <Container>
      {!isAuthenticated ? (
        <AuthForm />
      ) : (
        <div className={classes.Settings}>
          <nav className={classes.SettingsNav} aria-label="Settings">
            <h1 className={classes.SettingsNavTitle}>Settings</h1>
            <NavLink to="/settings/app" className={navLinkClass}>
              General
            </NavLink>
            <NavLink to="/settings/ui" className={navLinkClass}>
              Interface
            </NavLink>
            <NavLink to="/settings/weather" className={navLinkClass}>
              Weather
            </NavLink>
            <NavLink to="/settings/pihole" className={navLinkClass}>
              Pi-hole
            </NavLink>
            <NavLink to="/settings/calendar" className={navLinkClass}>
              Calendar
            </NavLink>
            <NavLink to="/settings/docker" className={navLinkClass}>
              Docker
            </NavLink>
            <NavLink to="/settings/theme" className={navLinkClass}>
              Theme
            </NavLink>
            <NavLink to="/settings/css" className={navLinkClass}>
              CSS
            </NavLink>
            <NavLink to="/settings/details" className={navLinkClass}>
              About
            </NavLink>
            <Link to="/" className={classes.GoBack}>
              Go back
            </Link>
            <button
              type="button"
              className={classes.SignOutLink}
              onClick={() => void (logout as any)()}
            >
              Sign out
            </button>
          </nav>
          <div className={classes.SettingsContent}>
            <Suspense fallback={<Spinner />}>
              <Routes>
                <Route index element={<Navigate to="/settings/app" replace />} />
                <Route
                  path="/general"
                  element={<Navigate to="/settings/app" replace />}
                />
                <Route path="/app" element={<GeneralSettings />} />
                <Route path="/ui" element={<UISettings />} />
                <Route path="/weather" element={<WeatherSettings />} />
                <Route path="/pihole" element={<PiholeSettings />} />
                <Route path="/calendar" element={<CalendarSettings />} />
                <Route path="/docker" element={<DockerSettings />} />
                <Route path="/theme" element={<Themer />} />
                <Route path="/css" element={<StyleSettings />} />
                <Route path="/details" element={<AppDetails />} />
                <Route path="*" element={<Navigate to="/settings/app" replace />} />
              </Routes>
            </Suspense>
          </div>
        </div>
      )}
    </Container>
  );
};
