const asyncWrapper = require('../../middleware/asyncWrapper');
const themesStore = require('../../utils/themesStore');

// @desc      Get themes file
// @route     GET /api/themes
// @access    Public
const getThemes = asyncWrapper(async (req, res, next) => {
  const themes = await themesStore.readThemes();

  res.set('Cache-Control', req.isAuthenticated ? 'no-store' : 'no-cache');
  res.status(200).json({
    success: true,
    data: themes,
  });
});

module.exports = getThemes;
