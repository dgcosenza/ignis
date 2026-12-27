'use strict';

const asyncWrapper = require('../../middleware/asyncWrapper');
const App = require('../../models/App');
const { appVisibility } = require('../../utils/appVisibility');
const { appStatusMonitor } = require('../../utils/appStatusMonitor');
const { markActive } = require('../../utils/activity');

// @desc      Get live online/offline status and latency for stored apps
// @route     GET /api/apps/status
// @access    Same dashboard auth middleware as GET /api/apps (401 when login is required)
const getAppsStatus = asyncWrapper(async (req, res) => {
  markActive();
  res.setHeader('Cache-Control', 'no-store');

  let allowedIds = null;
  if (!req.isAuthenticated) {
    const { where, include } = appVisibility(false);
    const visibleApps = await App.findAll({
      attributes: ['id'],
      where,
      include,
    });
    allowedIds = new Set(visibleApps.map((app) => String(app.id)));
  }

  const data = await appStatusMonitor.getSnapshot({
    ensureFresh: true,
    allowedIds,
  });

  res.status(200).json({
    success: true,
    data,
  });
});

module.exports = getAppsStatus;
