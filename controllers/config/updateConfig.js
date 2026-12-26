const asyncWrapper = require('../../middleware/asyncWrapper');
const loadConfig = require('../../utils/loadConfig');
const ErrorResponse = require('../../utils/ErrorResponse');
const { isAllowedOrdering } = require('../../utils/ordering');
const { isDangerousUrl } = require('../../utils/urlSafety');
const { chmod, writeFile } = require('fs/promises');

// Keep only the keys from `body` that already exist in `existingConfig`, so a
// request can't inject arbitrary keys to pollute config.json. Pure + testable.
const pickKnownKeys = (existingConfig, body) => {
  const updates = {};
  for (const key of Object.keys(body || {})) {
    if (Object.prototype.hasOwnProperty.call(existingConfig, key)) {
      updates[key] = body[key];
    }
  }
  return updates;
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

  const newConfig = {
    ...existingConfig,
    ...updates,
  };

  await writeFile('data/config.json', JSON.stringify(newConfig), {
    mode: 0o600,
  });
  await chmod('data/config.json', 0o600).catch(() => {});

  // Keep the in-memory config cache in sync so the next read doesn't hit disk
  // and doesn't serve a stale value.
  loadConfig.setCache(newConfig);

  // Weather is not fetched here: Weather settings calls GET /api/weather/update
  // after saving, which fetches once and pushes the result to open dashboards.

  res.status(200).send({
    success: true,
    data: newConfig,
  });
});

updateConfig.pickKnownKeys = pickKnownKeys;
module.exports = updateConfig;
