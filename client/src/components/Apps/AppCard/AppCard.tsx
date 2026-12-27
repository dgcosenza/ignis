import { memo } from 'react';
import classes from './AppCard.module.css';
import { Icon } from '../../UI';
import { SafeSvgIcon } from '../../UI/Icons/SafeSvgIcon/SafeSvgIcon';
import {
  dashboardIconUrl,
  iconParser,
  isImage,
  isSvg,
  resolveSafeIconUrl,
  urlParser,
} from '../../../utility';

import { App, AppStatusEntry } from '../../../interfaces';
import { useSelector } from 'react-redux';
import { State } from '../../../store/reducers';

interface Props {
  app: App;
  headingLevel?: 'h2' | 'h3' | 'h4';
}

const formatOfflineLatency = (entry: AppStatusEntry): string => {
  if (typeof entry.statusCode === 'number' && entry.statusCode >= 500) {
    return `HTTP ${entry.statusCode}`;
  }
  if (entry.reason && /timed out|timeout/i.test(entry.reason)) {
    return 'Timeout';
  }
  return '--';
};

const formatStatusTooltip = (entry: AppStatusEntry | undefined): string => {
  if (!entry) {
    return 'Checking status';
  }
  if (entry.online) {
    const httpPart =
      typeof entry.statusCode === 'number' ? `HTTP ${entry.statusCode}` : 'Reachable';
    const msPart =
      typeof entry.latencyMs === 'number' ? `${entry.latencyMs} ms` : '--';
    return `Online - ${httpPart} - ${msPart}`;
  }
  const detail =
    entry.reason ||
    (typeof entry.statusCode === 'number'
      ? `HTTP ${entry.statusCode}`
      : 'Unreachable');
  return `Offline - ${detail}`;
};

const AppCardComponent = ({
  app,
  headingLevel = 'h3',
}: Props): JSX.Element => {
  const HeadingTag = headingLevel;
  // Narrow selectors so unrelated config or other apps' status updates never
  // re-render this memoized card.
  const appsSameTab = useSelector(
    (state: State) => state.config.config.appsSameTab
  );
  const showAppStatus = useSelector(
    (state: State) => state.config.config.showAppStatus ?? true
  );
  const isAuthenticated = useSelector(
    (state: State) => state.auth.isAuthenticated
  );
  const liveStatus = useSelector(
    (state: State) => state.apps.appStatuses[String(app.id)]
  );

  const showStatusFooter = isAuthenticated && showAppStatus;
  const [displayUrl, redirectUrl] = urlParser(app.url);

  let iconEl: JSX.Element;
  const { icon } = app;

  const dashUrl = dashboardIconUrl(icon);

  if (dashUrl) {
    iconEl = (
      <img
        src={dashUrl}
        alt={`${app.name} logo`}
        width={32}
        height={32}
        loading="lazy"
        decoding="async"
        className={classes.CustomIcon}
        draggable={false}
      />
    );
  } else if (isImage(icon)) {
    const source = resolveSafeIconUrl(icon);

    iconEl = source ? (
      <img
        src={source}
        alt={`${app.name} icon`}
        width={32}
        height={32}
        loading="lazy"
        decoding="async"
        className={classes.CustomIcon}
        draggable={false}
      />
    ) : (
      <Icon icon={iconParser('cancel')} />
    );
  } else if (isSvg(icon)) {
    const source = resolveSafeIconUrl(icon);

    iconEl = source ? (
      <div className={classes.CustomIcon}>
        <SafeSvgIcon src={source} className={classes.CustomIcon} />
      </div>
    ) : (
      <Icon icon={iconParser('cancel')} />
    );
  } else {
    iconEl = <Icon icon={iconParser(icon)} />;
  }

  let statusLabel = 'Checking';
  let statusStateClass = classes.StatusChecking;
  let latencyLabel = '--';

  if (liveStatus) {
    if (liveStatus.online) {
      statusLabel = 'Online';
      statusStateClass = classes.StatusOnline;
      latencyLabel =
        typeof liveStatus.latencyMs === 'number'
          ? `${liveStatus.latencyMs} ms`
          : '--';
    } else {
      statusLabel = 'Offline';
      statusStateClass = classes.StatusOffline;
      latencyLabel = formatOfflineLatency(liveStatus);
    }
  }

  const statusTooltip = formatStatusTooltip(liveStatus);

  return (
    <a
      href={redirectUrl}
      target={appsSameTab ? '' : '_blank'}
      rel="noopener noreferrer"
      className={
        showStatusFooter
          ? classes.AppCard
          : `${classes.AppCard} ${classes.AppCardCompact}`
      }
      data-app-card="true"
      // Disable the browser's native link/image drag. In Firefox a draggable
      // <a> hijacks the mousedown for native drag-and-drop, starving dnd-kit's
      // PointerSensor so the reorder never starts and the release lands as a
      // navigation (the card opens). Chromium doesn't hijack it the same way.
      draggable={false}
    >
      <div className={classes.AppCardMain} data-app-card-main="true">
        <div className={classes.AppCardIcon} data-app-card-icon="true">
          {iconEl}
        </div>
        <div className={classes.AppCardDetails} data-app-card-details="true">
          <HeadingTag className={classes.AppCardTitle}>{app.name}</HeadingTag>
          <span>{!app.description.length ? displayUrl : app.description}</span>
        </div>
      </div>

      {showStatusFooter && (
        <div
          className={`${classes.AppCardFooter} app-tile-foot`}
          data-app-card-footer="true"
          title={statusTooltip}
        >
          <span
            className={`${classes.StatusPill} status-pill ${statusStateClass}`}
            title={statusTooltip}
          >
            <span className={`${classes.StatusDot} status-dot`} aria-hidden="true" />
            <span>{statusLabel}</span>
          </span>
          <span className={`${classes.TileLatency} tile-latency`}>
            {latencyLabel}
          </span>
        </div>
      )}
    </a>
  );
};

// Memoized: when the parent grid re-renders (e.g. on every search keystroke, or
// a config change), cards whose `app` reference is unchanged skip re-rendering.
export const AppCard = memo(AppCardComponent);
