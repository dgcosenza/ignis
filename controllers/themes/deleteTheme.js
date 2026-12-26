const asyncWrapper = require('../../middleware/asyncWrapper');
const themesStore = require('../../utils/themesStore');

// @desc      Delete theme
// @route     DELETE /api/themes/:name
// @access    Private
const deleteTheme = asyncWrapper(async (req, res, next) => {
  const themes = await themesStore.readThemes();

  // Only allow deleting user-created custom themes; preserve built-in themes.
  const remaining = themes.filter(
    (t) => !t.isCustom || t.name !== req.params.name
  );
  await themesStore.writeThemes(remaining);

  const userThemes = remaining.filter((t) => t.isCustom);

  res.status(200).json({
    success: true,
    data: userThemes,
  });
});

module.exports = deleteTheme;
