const asyncWrapper = require('../../middleware/asyncWrapper');
const loadConfig = require('../../utils/loadConfig');
const ErrorResponse = require('../../utils/ErrorResponse');
const { isAllowedOrdering } = require('../../utils/ordering');
const { isDangerousUrl } = require('../../utils/urlSafety');
const { isValidDefaultTheme } = require('../../utils/themesStore');
const { isValidDockerHost } = require('../apps/docker/useDocker');
const {
  isRequireLoginLocked,
  resolveRequireLogin,
} = require('../../utils/authConfig');
const {
  appStatusMonitor,
  isShowAppStatusLocked,
  isStatusCheckIntervalLocked,
  resolveStatusConfig,
} = require('../../utils/appStatusMonitor');
const { chmod, writeFile } = require('fs/promises');

const INTERNAL_CONFIG_KEYS = new Set(['appliedConfigMigrations']);

const NUMERIC_BOUNDS = {
  dashboardWidth: { min: 40, max: 100 },
  appsColumns: { min: 1, max: 12 },
  bookmarksColumns: { min: 1, max: 12 },
  statusCheckInterval: { min: 15, max: 3600 },
  piholeDisableSeconds: { min: 0, max: 86400 },
  calendarDays: { min: 1, max: 14 },
};

// Keep only the keys from `body` that already exist in `existingConfig`,
// excluding internal keys so requests can't inject arbitrary keys or tamper
// with migration guards. Pure + testable.
const pickKnownKeys = (existingConfig, body) => {
  const updates = {};
  for (const key of Object.keys(body || {})) {
    if (
      !INTERNAL_CONFIG_KEYS.has(key) &&
      Object.prototype.hasOwnProperty.call(existingConfig, key)
    ) {
      updates[key] = body[key];
    }
  }
  return updates;
};

const parseBoundedNumber = (raw, { min, max }) => {
  if (
    typeof raw !== 'number' &&
    !(typeof raw === 'string' && raw.trim() !== '')
  ) {
    return null;
  }
  const value = Number(raw);
  if (!Number.isFinite(value) || value < min || value > max) {
    return null;
  }
  return value;
};

// @desc      Update config
// @route     PUT /api/config/
// @access    Private
const updateConfig = asyncWrapper(async (req, res, next) => {
  const existingConfig = await loadConfig();

  const updates = pickKnownKeys(existingConfig, req.body);

  if ('useOrdering' in updates && !isAllowedOrdering(updates.useOrdering)) {
    return next(new ErrorResponse('Invalid ordering field', 400));
  }

  if ('updateUrl' in updates && isDangerousUrl(updates.updateUrl)) {
    return next(new ErrorResponse('Invalid update URL scheme', 400));
  }

  if ('dockerHost' in updates) {
    if (typeof updates.dockerHost !== 'string') {
      return next(new ErrorResponse('Invalid dockerHost value', 400));
    }
    const trimmedDockerHost = updates.dockerHost.trim();
    if (trimmedDockerHost && !isValidDockerHost(trimmedDockerHost)) {
      return next(new ErrorResponse('Invalid dockerHost value', 400));
    }
    updates.dockerHost = trimmedDockerHost;
  }

  if ('defaultTheme' in updates) {
    if (!isValidDefaultTheme(updates.defaultTheme)) {
      return next(new ErrorResponse('Invalid defaultTheme value', 400));
    }
    updates.defaultTheme = updates.defaultTheme.trim();
  }

  if ('requireLogin' in updates) {
    if (isRequireLoginLocked()) {
      delete updates.requireLogin;
    } else if (typeof updates.requireLogin !== 'boolean') {
      return next(new ErrorResponse('Invalid requireLogin value', 400));
    }
  }

  if ('showAppStatus' in updates) {
    if (isShowAppStatusLocked()) {
      delete updates.showAppStatus;
    } else if (typeof updates.showAppStatus !== 'boolean') {
      return next(new ErrorResponse('Invalid showAppStatus value', 400));
    }
  }

  if ('statusCheckInterval' in updates && isStatusCheckIntervalLocked()) {
    delete updates.statusCheckInterval;
  }

  for (const [key, bounds] of Object.entries(NUMERIC_BOUNDS)) {
    if (key in updates) {
      const parsed = parseBoundedNumber(updates[key], bounds);
      if (parsed === null) {
        return next(
          new ErrorResponse(
            `Invalid ${key}: must be between ${bounds.min} and ${bounds.max}`,
            400
          )
        );
      }
      updates[key] = key === 'statusCheckInterval' ? Math.round(parsed) : parsed;
    }
  }

  const newConfig = {
    ...existingConfig,
    ...updates,
  };

  await writeFile('data/config.json', JSON.stringify(newConfig), {
    mode: 0o600,
  });
  await chmod('data/config.json', 0o600).catch(() => {});

  // Invalidate the in-memory config cache so the next read reloads the
  // persisted file cleanly from disk.
  loadConfig.clearCache();

  if ('showAppStatus' in updates || 'statusCheckInterval' in updates) {
    appStatusMonitor.onConfigChanged().catch(() => {});
  }

  // Weather is not fetched here: Weather settings calls GET /api/weather/update
  // after saving, which fetches once and pushes the result to open dashboards.

  const statusCfg = resolveStatusConfig(newConfig);
  const responseData = {
    ...newConfig,
    showAppStatus: statusCfg.enabled,
    statusCheckInterval: statusCfg.intervalSec,
    ...(isRequireLoginLocked()
      ? { requireLogin: resolveRequireLogin(newConfig) }
      : {}),
  };

  res.status(200).send({
    success: true,
    data: responseData,
  });
});

updateConfig.pickKnownKeys = pickKnownKeys;
updateConfig.INTERNAL_CONFIG_KEYS = INTERNAL_CONFIG_KEYS;
updateConfig.NUMERIC_BOUNDS = NUMERIC_BOUNDS;
updateConfig.parseBoundedNumber = parseBoundedNumber;
module.exports = updateConfig;
