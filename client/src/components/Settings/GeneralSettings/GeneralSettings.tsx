// React
import { useState, useEffect, FormEvent, ChangeEvent, Fragment } from 'react';
import { Link } from 'react-router-dom';
import { useDispatch, useSelector } from 'react-redux';

// Typescript
import { Query, GeneralForm } from '../../../interfaces';

// Components
import { CustomQueries } from './CustomQueries/CustomQueries';

// UI
import { Button, SettingsHeadline, InputGroup } from '../../UI';

// Utils
import { inputHandler, generalSettingsTemplate } from '../../../utility';

// Data
import searchQueries from '../../../utility/searchQueries.json';

// Redux
import { State } from '../../../store/reducers';
import { bindActionCreators } from 'redux';
import { actionCreators } from '../../../store';

export const GeneralSettings = (): JSX.Element => {
  const loading = useSelector((state: State) => state.config.loading);
  const customQueries = useSelector((state: State) => state.config.customQueries);
  const config = useSelector((state: State) => state.config.config);
  const requireLoginLocked = useSelector(
    (state: State) => state.auth.requireLoginLocked
  );
  const effectiveRequireLogin = useSelector(
    (state: State) => state.auth.requireLogin
  );
  const appStatusesLoaded = useSelector(
    (state: State) => state.apps.appStatusesLoaded
  );
  const showAppStatusLocked = useSelector(
    (state: State) => state.apps.appStatusesEnabledLocked
  );
  const statusIntervalLocked = useSelector(
    (state: State) => state.apps.appStatusesIntervalLocked
  );
  const categories = useSelector((state: State) => state.bookmarks.categories);

  const dispatch = useDispatch();
  const {
    updateConfig,
    sortApps,
    sortAppCategories,
    sortCategories,
    sortBookmarks,
    getAppStatuses,
  } = bindActionCreators(actionCreators, dispatch);

  const queries = searchQueries.queries;

  // Initial state
  const [formData, setFormData] = useState<GeneralForm>(
    generalSettingsTemplate
  );

  // Get config
  useEffect(() => {
    setFormData({
      ...generalSettingsTemplate,
      ...config,
      showAppStatus: config.showAppStatus ?? true,
      statusCheckInterval: config.statusCheckInterval ?? 60,
    });
  }, [loading, config]);

  // Populate env-lock metadata for status settings if not fetched yet.
  useEffect(() => {
    if (!appStatusesLoaded) {
      getAppStatuses();
    }
  }, [appStatusesLoaded]);

  // Form handler
  const formSubmitHandler = async (e: FormEvent) => {
    e.preventDefault();

    // Save settings
    await updateConfig(formData);

    // Sort entities with new settings
    if (formData.useOrdering !== config.useOrdering) {
      sortApps();
      sortAppCategories();
      sortCategories();

      for (let { id } of categories) {
        sortBookmarks(id);
      }
    }
  };

  // Input handler
  const inputChangeHandler = (
    e: ChangeEvent<HTMLInputElement | HTMLSelectElement>,
    options?: { isNumber?: boolean; isBool?: boolean }
  ) => {
    inputHandler<GeneralForm>({
      e,
      options,
      setStateHandler: setFormData,
      state: formData,
    });
  };

  return (
    <Fragment>
      <form
        onSubmit={(e) => formSubmitHandler(e)}
        style={{ marginBottom: '30px' }}
      >
        {/* === GENERAL OPTIONS === */}
        <SettingsHeadline text="General" />
        {/* SORT TYPE */}
        <InputGroup>
          <label htmlFor="useOrdering">Sorting type</label>
          <select
            id="useOrdering"
            name="useOrdering"
            value={formData.useOrdering}
            onChange={(e) => inputChangeHandler(e)}
          >
            <option value="createdAt">By creation date</option>
            <option value="name">Alphabetical order</option>
            <option value="orderId">Custom order</option>
          </select>
        </InputGroup>

        {/* === SECURITY OPTIONS === */}
        <SettingsHeadline text="Security" />
        <InputGroup>
          <label htmlFor="requireLogin">
            Require login to view dashboard
          </label>
          <select
            id="requireLogin"
            name="requireLogin"
            disabled={requireLoginLocked}
            value={
              (requireLoginLocked
                ? effectiveRequireLogin
                : formData.requireLogin)
                ? 1
                : 0
            }
            onChange={(e) => inputChangeHandler(e, { isBool: true })}
          >
            <option value={1}>True</option>
            <option value={0}>False</option>
          </select>
          <span>
            {requireLoginLocked
              ? 'Enforced by the REQUIRE_LOGIN environment variable. Update your deployment configuration to change this setting.'
              : 'When enabled, visitors must sign in before viewing apps, bookmarks, categories, or settings.'}{' '}
            Configure email alias, Passkeys, and optional 2FA TOTP under{' '}
            <Link to="/settings/details">Settings / About / Account Security</Link>.
          </span>
        </InputGroup>

        {/* === APPS OPTIONS === */}
        <SettingsHeadline text="Apps" />
        {/* PIN APPS */}
        <InputGroup>
          <label htmlFor="pinAppsByDefault">
            Pin new applications by default
          </label>
          <select
            id="pinAppsByDefault"
            name="pinAppsByDefault"
            value={formData.pinAppsByDefault ? 1 : 0}
            onChange={(e) => inputChangeHandler(e, { isBool: true })}
          >
            <option value={1}>True</option>
            <option value={0}>False</option>
          </select>
        </InputGroup>

        {/* APPS OPENING */}
        <InputGroup>
          <label htmlFor="appsSameTab">Open applications in the same tab</label>
          <select
            id="appsSameTab"
            name="appsSameTab"
            value={formData.appsSameTab ? 1 : 0}
            onChange={(e) => inputChangeHandler(e, { isBool: true })}
          >
            <option value={1}>True</option>
            <option value={0}>False</option>
          </select>
        </InputGroup>

        {/* LIVE APP STATUS AND PING */}
        <InputGroup>
          <label htmlFor="showAppStatus">
            Show live status and ping on application tiles
          </label>
          <select
            id="showAppStatus"
            name="showAppStatus"
            disabled={showAppStatusLocked}
            value={formData.showAppStatus ? 1 : 0}
            onChange={(e) => inputChangeHandler(e, { isBool: true })}
          >
            <option value={1}>True</option>
            <option value={0}>False</option>
          </select>
          <span>
            {showAppStatusLocked
              ? 'Enforced by the SHOW_APP_STATUS environment variable. Update your deployment configuration to change this setting.'
              : 'Displays live Online/Offline status badges and ping latency in milliseconds on each application tile.'}
          </span>
        </InputGroup>

        {/* STATUS CHECK INTERVAL */}
        <InputGroup>
          <label htmlFor="statusCheckInterval">
            Status check interval (seconds)
          </label>
          <input
            type="number"
            id="statusCheckInterval"
            name="statusCheckInterval"
            min={15}
            max={3600}
            disabled={statusIntervalLocked}
            value={formData.statusCheckInterval}
            onChange={(e) => inputChangeHandler(e, { isNumber: true })}
          />
          <span>
            {statusIntervalLocked
              ? 'Enforced by the STATUS_CHECK_INTERVAL_SEC environment variable. Update your deployment configuration to change this setting.'
              : 'How often the server probes application URLs (15 to 3600 seconds).'}
          </span>
        </InputGroup>

        {/* === BOOKMARKS OPTIONS === */}
        <SettingsHeadline text="Bookmarks" />
        {/* PIN CATEGORIES */}
        <InputGroup>
          <label htmlFor="pinCategoriesByDefault">
            Pin new categories by default
          </label>
          <select
            id="pinCategoriesByDefault"
            name="pinCategoriesByDefault"
            value={formData.pinCategoriesByDefault ? 1 : 0}
            onChange={(e) => inputChangeHandler(e, { isBool: true })}
          >
            <option value={1}>True</option>
            <option value={0}>False</option>
          </select>
        </InputGroup>

        {/* BOOKMARKS OPPENING */}
        <InputGroup>
          <label htmlFor="bookmarksSameTab">
            Open bookmarks in the same tab
          </label>
          <select
            id="bookmarksSameTab"
            name="bookmarksSameTab"
            value={formData.bookmarksSameTab ? 1 : 0}
            onChange={(e) => inputChangeHandler(e, { isBool: true })}
          >
            <option value={1}>True</option>
            <option value={0}>False</option>
          </select>
        </InputGroup>

        {/* === SEARCH OPTIONS === */}
        <SettingsHeadline text="Search" />
        <InputGroup>
          <label htmlFor="defaultSearchProvider">Primary search provider</label>
          <select
            id="defaultSearchProvider"
            name="defaultSearchProvider"
            value={formData.defaultSearchProvider}
            onChange={(e) => inputChangeHandler(e)}
          >
            {[...queries, ...customQueries].map((query: Query, idx) => {
              const isCustom = idx >= queries.length;

              return (
                <option key={idx} value={query.prefix}>
                  {isCustom && '+'} {query.name}
                </option>
              );
            })}
          </select>
        </InputGroup>

        {formData.defaultSearchProvider === 'l' && (
          <InputGroup>
            <label htmlFor="secondarySearchProvider">
              Secondary search provider
            </label>
            <select
              id="secondarySearchProvider"
              name="secondarySearchProvider"
              value={formData.secondarySearchProvider}
              onChange={(e) => inputChangeHandler(e)}
            >
              {[...queries, ...customQueries].map((query: Query, idx) => {
                const isCustom = idx >= queries.length;

                return (
                  <option key={idx} value={query.prefix}>
                    {isCustom && '+'} {query.name}
                  </option>
                );
              })}
            </select>
            <span>
              Will be used when "Local search" is primary search provider and
              there are not any local results
            </span>
          </InputGroup>
        )}

        <InputGroup>
          <label htmlFor="searchSameTab">
            Open search results in the same tab
          </label>
          <select
            id="searchSameTab"
            name="searchSameTab"
            value={formData.searchSameTab ? 1 : 0}
            onChange={(e) => inputChangeHandler(e, { isBool: true })}
          >
            <option value={1}>True</option>
            <option value={0}>False</option>
          </select>
        </InputGroup>

        <Button>Save changes</Button>
      </form>

      {/* CUSTOM QUERIES */}
      <SettingsHeadline text="Custom search providers" />
      <CustomQueries />
    </Fragment>
  );
};
