const asyncWrapper = require('../../middleware/asyncWrapper');
const ErrorResponse = require('../../utils/ErrorResponse');
const File = require('../../utils/File');
const { sanitizeTheme } = require('./addTheme');

// @desc      Update theme
// @route     PUT /api/themes/:name
// @access    Private
const updateTheme = asyncWrapper(async (req, res, next) => {
  const theme = sanitizeTheme(req.body);
  if (!theme) {
    return next(new ErrorResponse('Invalid theme name or colors', 400));
  }

  const file = new File('data/themes.json');
  let content = JSON.parse(file.read());

  let themeIdx = content.themes.findIndex((t) => t.name === req.params.name);

  // theme found (only custom themes may be modified)
  if (themeIdx > -1) {
    if (!content.themes[themeIdx].isCustom) {
      return next(new ErrorResponse('Built-in themes cannot be modified', 403));
    }
    const duplicate = content.themes.some(
      (t, idx) => idx !== themeIdx && t.name === theme.name
    );
    if (duplicate) {
      return next(new ErrorResponse('Name must be unique', 400));
    }
    content.themes = [
      ...content.themes.slice(0, themeIdx),
      theme,
      ...content.themes.slice(themeIdx + 1),
    ];
  }

  file.write(content, true);

  const userThemes = content.themes.filter((t) => t.isCustom);

  res.status(200).json({
    success: true,
    data: userThemes,
  });
});

module.exports = updateTheme;
