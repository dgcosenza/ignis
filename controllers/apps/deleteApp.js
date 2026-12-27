const asyncWrapper = require('../../middleware/asyncWrapper');
const App = require('../../models/App');
const { appStatusMonitor } = require('../../utils/appStatusMonitor');

// @desc      Delete app
// @route     DELETE /api/apps/:id
// @access    Private
const deleteApp = asyncWrapper(async (req, res, next) => {
  await App.destroy({
    where: { id: req.params.id },
  });
  appStatusMonitor.removeApp(req.params.id);

  res.status(200).json({
    success: true,
    data: {},
  });
});

module.exports = deleteApp;
