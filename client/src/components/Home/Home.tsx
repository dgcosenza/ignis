import { useState, useEffect, useMemo, Fragment } from 'react';
import { Link } from 'react-router-dom';

// Redux
import { useDispatch, useSelector } from 'react-redux';
import { State } from '../../store/reducers';
import { bindActionCreators } from 'redux';
import { actionCreators } from '../../store';

// Typescript
import { App, Category } from '../../interfaces';

// UI
import { Icon, Container, SectionHeadline, Spinner, Message } from '../UI';

// CSS
import classes from './Home.module.css';

// Components
import { AppGrid } from '../Apps/AppGrid/AppGrid';
import { BookmarkGrid } from '../Bookmarks/BookmarkGrid/BookmarkGrid';
import { SearchBar } from '../SearchBar/SearchBar';
import { Header } from './Header/Header';
import { CalendarUpcoming } from '../Widgets/CalendarWidget/CalendarUpcoming';
import { useCalendar } from '../Widgets/CalendarWidget/useCalendar';

// Utils
import { escapeRegex } from '../../utility';

export const Home = (): JSX.Element => {
  // Narrow selectors: subscribing to the whole store re-rendered the homescreen
  // on every unrelated state change (notifications, theme, settings, etc.).
  const apps = useSelector((state: State) => state.apps.apps);
  const appsLoading = useSelector((state: State) => state.apps.loading);
  const appCategories = useSelector((state: State) => state.apps.appCategories);
  const appCategoriesLoading = useSelector(
    (state: State) => state.apps.appCategoriesLoading
  );
  const categories = useSelector((state: State) => state.bookmarks.categories);
  const bookmarksLoading = useSelector(
    (state: State) => state.bookmarks.loading
  );
  const config = useSelector((state: State) => state.config.config);
  const configLoading = useSelector((state: State) => state.config.loading);
  const isAuthenticated = useSelector(
    (state: State) => state.auth.isAuthenticated
  );

  const dispatch = useDispatch();
  const { getApps, getAppCategories, getCategories } = bindActionCreators(
    actionCreators,
    dispatch
  );

  // Local search query
  const [localSearch, setLocalSearch] = useState<null | string>(null);
  // One request feeds both the header line and the Upcoming section.
  const calendar = useCalendar();
  const [appSearchResult, setAppSearchResult] = useState<null | App[]>(null);
  const [bookmarkSearchResult, setBookmarkSearchResult] = useState<
    null | Category[]
  >(null);

  // Stable arrays for the grids, so they re-render only when the data changes.
  const pinnedApps = useMemo(() => apps.filter((a) => a.isPinned), [apps]);
  const pinnedCategories = useMemo(
    () => categories.filter((c) => c.isPinned && c.bookmarks.length),
    [categories]
  );

  // Load applications and application categories
  useEffect(() => {
    if (!apps.length) {
      getApps();
    }
    if (appCategoriesLoading) {
      getAppCategories();
    }
  }, []);

  // While logged in, refresh apps periodically so health-status dots stay current.
  // Skip ticks while the tab is hidden (nobody's looking at the dots) and instead
  // refresh once when the tab regains focus, avoiding a steady background
  // full-list fetch + grid re-render on tabs left open in the background.
  useEffect(() => {
    if (!isAuthenticated) return;

    const refreshIfVisible = () => {
      if (document.visibilityState === 'visible') getApps();
    };

    const id = window.setInterval(refreshIfVisible, 60000);
    document.addEventListener('visibilitychange', refreshIfVisible);

    return () => {
      window.clearInterval(id);
      document.removeEventListener('visibilitychange', refreshIfVisible);
    };
  }, [isAuthenticated]);

  // Load bookmark categories only when the bookmarks section is enabled
  useEffect(() => {
    if (!configLoading && !config.hideCategories && !categories.length) {
      getCategories();
    }
  }, [configLoading, config.hideCategories]);

  useEffect(() => {
    if (localSearch) {
      // Compile the query once and reuse it across every app/bookmark instead of
      // rebuilding the same RegExp inside each filter callback (per item, per
      // keystroke). No 'g' flag, so reusing the instance with .test() is safe.
      const searchRegex = new RegExp(escapeRegex(localSearch), 'i');

      // Search through apps (including category name)
      const appCategoryNameById = new Map(
        appCategories.map((c) => [c.id, c.name])
      );
      setAppSearchResult([
        ...apps.filter(({ name, description, categoryId }) => {
          const catName =
            categoryId != null ? appCategoryNameById.get(categoryId) || '' : '';
          return searchRegex.test(`${name} ${description} ${catName}`);
        }),
      ]);

      // Search through bookmarks
      const category = { ...categories[0] };

      category.name = 'Search Results';
      category.bookmarks = categories
        .map(({ bookmarks }) => bookmarks)
        .flat()
        .filter(({ name }) => searchRegex.test(name));

      setBookmarkSearchResult([category]);
    } else {
      setAppSearchResult(null);
      setBookmarkSearchResult(null);
    }
  }, [localSearch]);

  return (
    <Container as="div">
      {!config.hideSearch ? (
        <SearchBar
          setLocalSearch={setLocalSearch}
          appSearchResult={appSearchResult}
          bookmarkSearchResult={bookmarkSearchResult}
        />
      ) : (
        <div></div>
      )}

      <Header calendar={calendar} />

      {config.hideHeader && (
        <h1 className="sr-only">{config.customTitle || 'Ignis'}</h1>
      )}

      <main>
        {config.calendarShowUpcoming && !localSearch && (
          <CalendarUpcoming calendar={calendar} />
        )}

        {!isAuthenticated &&
        !apps.some((a) => a.isPinned) &&
        !categories.some((c) => c.isPinned) ? (
          <Message>
            Welcome to Ignis! Go to <Link to="/settings/app">/settings</Link>,
            login and start customizing your new homepage
          </Message>
        ) : (
          <></>
        )}

        {!config.hideApps && (isAuthenticated || apps.some((a) => a.isPinned)) ? (
          <Fragment>
            <SectionHeadline title="Applications" link="/applications" />
            {appsLoading || appCategoriesLoading ? (
              <Spinner />
            ) : (
              <AppGrid
                apps={!appSearchResult ? pinnedApps : appSearchResult}
                appCategories={appCategories}
                totalApps={apps.length}
                searching={!!localSearch}
                fromHomepage={true}
                sortable={
                  isAuthenticated &&
                  config.useOrdering === 'orderId' &&
                  !localSearch
                }
              />
            )}
            <div className={classes.HomeSpace}></div>
          </Fragment>
        ) : (
          <></>
        )}

        {!config.hideCategories &&
        (isAuthenticated || categories.some((c) => c.isPinned)) ? (
          <Fragment>
            <SectionHeadline title="Bookmarks" link="/bookmarks" />
            {bookmarksLoading ? (
              <Spinner />
            ) : (
              <BookmarkGrid
                categories={
                  !bookmarkSearchResult ? pinnedCategories : bookmarkSearchResult
                }
                totalCategories={categories.length}
                searching={!!localSearch}
                fromHomepage={true}
                sortable={
                  isAuthenticated &&
                  config.useOrdering === 'orderId' &&
                  !localSearch
                }
              />
            )}
          </Fragment>
        ) : (
          <></>
        )}

        <Link
          to="/settings"
          className={classes.SettingsButton}
          aria-label="Settings"
          title="Settings"
        >
          <Icon icon="mdiCog" color="var(--color-accent)" />
        </Link>
      </main>
    </Container>
  );
};
