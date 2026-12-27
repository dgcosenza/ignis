import { lazy, Suspense, memo, useLayoutEffect, useRef } from 'react';
import { useSelector } from 'react-redux';
import classes from './AppGrid.module.css';
import { Link } from 'react-router-dom';
import { App, AppCategory } from '../../../interfaces/App';
import { State } from '../../../store/reducers';

import { AppCard } from '../AppCard/AppCard';
import { Message } from '../../UI';

// Reordering (and therefore @dnd-kit) is only possible for authenticated users,
// so the sortable grid is split into its own lazy chunk. The plain grid is the
// Suspense fallback, so there is no layout shift while it loads.
const loadAppGridSortable = () => import('./AppGridSortable');

const AppGridSortable = lazy(() =>
  loadAppGridSortable().then((m) => ({ default: m.AppGridSortable }))
);

interface Props {
  apps: App[];
  appCategories?: AppCategory[];
  totalApps?: number;
  searching: boolean;
  fromHomepage?: boolean;
  // When true (homescreen, authenticated, custom order), the pinned cards can
  // be drag-reordered. Other usages (/applications grid) leave this unset.
  sortable?: boolean;
}

interface AppGroup {
  key: string;
  name: string;
  apps: App[];
}

const AppGridComponent = (props: Props): JSX.Element => {
  const { appCategories = [], fromHomepage = false } = props;
  const containerRef = useRef<HTMLDivElement>(null);
  const showAppStatus = useSelector(
    (state: State) => state.config.config.showAppStatus ?? true
  );
  const isAuthenticated = useSelector(
    (state: State) => state.auth.isAuthenticated
  );

  useLayoutEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    let rafId = 0;
    let lastWidth = container.clientWidth;
    let lastApplied = container.style.getPropertyValue(
      '--app-card-uniform-height'
    );

    // Measure every card's natural intrinsic height in a single read pass
    // without toggling DOM attributes or clearing --app-card-uniform-height.
    // Because .AppCardMain and .AppCardFooter are flex-shrink: 0 / flex: 0 0 auto
    // inside .AppCard (flex-direction: column), their intrinsic content heights
    // stay exact even while the card stretches to the uniform row height.
    const syncUniformHeight = (): void => {
      const cards = container.querySelectorAll<HTMLElement>(
        'a[data-app-card], a[class*="_AppCard_"]'
      );
      if (!cards.length) return;

      const cs = window.getComputedStyle(cards[0]);
      const verticalChrome =
        (parseFloat(cs.paddingTop) || 0) +
        (parseFloat(cs.paddingBottom) || 0) +
        (parseFloat(cs.borderTopWidth) || 0) +
        (parseFloat(cs.borderBottomWidth) || 0);
      const rowGap = parseFloat(cs.rowGap) || 0;

      let maxHeight = 0;
      cards.forEach((card) => {
        const iconEl = card.querySelector<HTMLElement>('[data-app-card-icon]');
        const detailsEl = card.querySelector<HTMLElement>(
          '[data-app-card-details]'
        );
        const footerEl = card.querySelector<HTMLElement>(
          '[data-app-card-footer]'
        );
        const mainHeight =
          iconEl || detailsEl
            ? Math.max(iconEl?.offsetHeight ?? 0, detailsEl?.offsetHeight ?? 0)
            : 0;
        const footerHeight = footerEl ? footerEl.offsetHeight + rowGap : 0;
        const h =
          iconEl || detailsEl
            ? mainHeight + footerHeight + verticalChrome
            : card.offsetHeight;
        if (h > maxHeight) maxHeight = h;
      });

      if (maxHeight > 0) {
        const nextValue = `${Math.ceil(maxHeight)}px`;
        if (nextValue !== lastApplied) {
          container.style.setProperty('--app-card-uniform-height', nextValue);
          lastApplied = nextValue;
        }
      }
    };

    const scheduleSync = (): void => {
      if (rafId) cancelAnimationFrame(rafId);
      rafId = requestAnimationFrame(() => {
        rafId = 0;
        syncUniformHeight();
      });
    };

    syncUniformHeight();
    const ro = new ResizeObserver((entries) => {
      const w = entries[0]?.contentRect.width ?? container.clientWidth;
      if (Math.abs(w - lastWidth) < 0.5) return;
      lastWidth = w;
      scheduleSync();
    });
    ro.observe(container);

    return () => {
      if (rafId) cancelAnimationFrame(rafId);
      ro.disconnect();
    };
  }, [
    props.apps,
    appCategories,
    props.searching,
    fromHomepage,
    props.sortable,
    showAppStatus,
    isAuthenticated,
  ]);

  // Empty states (unchanged from the presentational version).
  if (!(props.searching || props.apps.length)) {
    return props.totalApps ? (
      <Message>
        There are no pinned applications. You can pin them from the{' '}
        <Link to="/applications">/applications</Link> menu
      </Message>
    ) : (
      <Message>
        You don't have any applications. You can add a new one from{' '}
        <Link to="/applications">/applications</Link> menu
      </Message>
    );
  }

  if (!props.apps.length) {
    return <Message>No apps match your search criteria</Message>;
  }

  const renderGrid = (
    items: App[],
    cardHeadingLevel: 'h2' | 'h3' | 'h4'
  ): JSX.Element => {
    const grid = (
      <div className={classes.AppGrid}>
        {items.map((app: App): JSX.Element => (
          <AppCard key={app.id} app={app} headingLevel={cardHeadingLevel} />
        ))}
      </div>
    );

    if (!props.sortable) return grid;

    return (
      <Suspense fallback={grid}>
        <AppGridSortable apps={items} headingLevel={cardHeadingLevel} />
      </Suspense>
    );
  };

  if (!appCategories.length) {
    const uncategorizedCardLevel = fromHomepage ? 'h3' : 'h2';
    return (
      <div ref={containerRef}>
        {renderGrid(props.apps, uncategorizedCardLevel)}
      </div>
    );
  }

  const knownCategoryIds = new Set(appCategories.map((c) => c.id));
  const visibleCategories =
    fromHomepage && !props.searching
      ? appCategories.filter((c) => c.isPinned)
      : appCategories;

  const groups: AppGroup[] = [];

  for (const category of visibleCategories) {
    const categoryApps = props.apps.filter(
      (app) => app.categoryId === category.id
    );
    if (categoryApps.length > 0 || (!fromHomepage && !props.searching)) {
      groups.push({
        key: `cat-${category.id}`,
        name: category.name,
        apps: categoryApps,
      });
    }
  }

  const uncategorizedApps = props.apps.filter(
    (app) => app.categoryId == null || !knownCategoryIds.has(app.categoryId)
  );
  if (uncategorizedApps.length > 0) {
    groups.push({
      key: 'cat-other',
      name: 'Other',
      apps: uncategorizedApps,
    });
  }

  if (!groups.length) {
    if (props.searching) {
      return <Message>No apps match your search criteria</Message>;
    }
    return (
      <Message>
        There are no pinned applications. You can pin them from the{' '}
        <Link to="/applications">/applications</Link> menu
      </Message>
    );
  }

  const CategoryHeading = fromHomepage ? 'h3' : 'h2';
  const categorizedCardLevel = fromHomepage ? 'h4' : 'h3';

  return (
    <div ref={containerRef} className={classes.AppCategoryGroups}>
      {groups.map((group) => (
        <div key={group.key} className={classes.AppCategoryGroup}>
          <div className={classes.AppCategoryHeader}>
            <CategoryHeading className={classes.AppCategoryTitle}>
              {group.name}
            </CategoryHeading>
            <span className={classes.AppCategoryRule} aria-hidden="true" />
          </div>
          {group.apps.length > 0 ? (
            renderGrid(group.apps, categorizedCardLevel)
          ) : (
            <p className={classes.AppCategoryEmpty}>
              No applications in this category
            </p>
          )}
        </div>
      ))}
    </div>
  );
};

export const AppGrid = memo(AppGridComponent);
