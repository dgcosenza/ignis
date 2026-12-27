'use strict';

const asyncWrapper = require('../../middleware/asyncWrapper');
const { appStatusMonitor } = require('../../utils/appStatusMonitor');
const { markActive } = require('../../utils/activity');

// @desc      Trigger an immediate status probe sweep for all stored apps
// @route     POST /api/apps/status/refresh
// @access    Private (authenticated + same-origin CSRF + 10s server cooldown)
const refreshAppsStatus = asyncWrapper(async (req, res) => {
  markActive();
  res.setHeader('Cache-Control', 'no-store');

  const result = await appStatusMonitor.triggerManualRefresh();
  if (!result.ok) {
    res.setHeader('Retry-After', String(result.retryAfterSec));
    return res.status(429).json({
      success: false,
      error: 'Status refresh cooldown active. Try again shortly.',
      retryAfter: result.retryAfterSec,
    });
  }

  return res.status(200).json({
    success: true,
    data: result.data,
  });
});

module.exports = refreshAppsStatus;
