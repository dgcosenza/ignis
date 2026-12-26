const asyncWrapper = require('../../middleware/asyncWrapper');
const ErrorResponse = require('../../utils/ErrorResponse');
const themesStore = require('../../utils/themesStore');
const { sanitizeTheme } = require('./addTheme');

// @desc      Update theme
// @route     PUT /api/themes/:name
// @access    Private
const updateTheme = asyncWrapper(async (req, res, next) => {
  const theme = sanitizeTheme(req.body);
  if (!theme) {
    return next(new ErrorResponse('Invalid theme name or colors', 400));
  }

  const themes = await themesStore.readThemes();
  const themeIdx = themes.findIndex((t) => t.name === req.params.name);

  if (themeIdx === -1) {
    return next(
      new ErrorResponse(`Theme "${req.params.name}" was not found`, 404)
    );
  }

  if (!themes[themeIdx].isCustom) {
    return next(new ErrorResponse('Built-in themes cannot be modified', 403));
  }

  const duplicate = themes.some(
    (t, idx) => idx !== themeIdx && t.name === theme.name
  );
  if (duplicate) {
    return next(new ErrorResponse('Name must be unique', 400));
  }

  const updated = [
    ...themes.slice(0, themeIdx),
    theme,
    ...themes.slice(themeIdx + 1),
  ];

  await themesStore.writeThemes(updated);

  const userThemes = updated.filter((t) => t.isCustom);

  res.status(200).json({
    success: true,
    data: userThemes,
  });
});

module.exports = updateTheme;
