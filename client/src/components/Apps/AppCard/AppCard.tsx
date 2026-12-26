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

import { App } from '../../../interfaces';
import { useSelector } from 'react-redux';
import { State } from '../../../store/reducers';

interface Props {
  app: App;
  headingLevel?: 'h2' | 'h3' | 'h4';
}

const AppCardComponent = ({
  app,
  headingLevel = 'h3',
}: Props): JSX.Element => {
  const HeadingTag = headingLevel;
  // Select only the field this card reads, so unrelated config changes don't
  // re-render every card.
  const appsSameTab = useSelector(
    (state: State) => state.config.config.appsSameTab
  );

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

  return (
    <a
      href={redirectUrl}
      target={appsSameTab ? '' : '_blank'}
      rel="noopener noreferrer"
      className={classes.AppCard}
      data-app-card="true"
      // Disable the browser's native link/image drag. In Firefox a draggable
      // <a> hijacks the mousedown for native drag-and-drop, starving dnd-kit's
      // PointerSensor so the reorder never starts and the release lands as a
      // navigation (the card opens). Chromium doesn't hijack it the same way.
      draggable={false}
    >
      <div className={classes.AppCardIcon} data-app-card-icon="true">
        {iconEl}
      </div>
      <div className={classes.AppCardDetails} data-app-card-details="true">
        <HeadingTag className={classes.AppCardTitle}>{app.name}</HeadingTag>
        <span>{!app.description.length ? displayUrl : app.description}</span>
      </div>
      {!!app.statusCheckEnabled && app.status && (
        <span
          className={`${classes.StatusDot} ${
            app.status === 'online' ? classes.online : classes.offline
          }`}
          role="img"
          aria-label={`Status: ${app.status}`}
          title={`Status: ${app.status}`}
        />
      )}
    </a>
  );
};

// Memoized: when the parent grid re-renders (e.g. on every search keystroke, or
// a config change), cards whose `app` reference is unchanged skip re-rendering.
export const AppCard = memo(AppCardComponent);
