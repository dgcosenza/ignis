const asyncWrapper = require('../../middleware/asyncWrapper');
const ErrorResponse = require('../../utils/ErrorResponse');
const themesStore = require('../../utils/themesStore');

const sanitizeTheme = (body) => {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return null;
  const { name, colors } = body;
  if (!themesStore.isValidThemeName(name)) return null;
  if (!colors || typeof colors !== 'object' || Array.isArray(colors)) return null;
  const { primary, accent, background } = colors;
  for (const c of [primary, accent, background]) {
    if (!themesStore.isValidColor(c)) return null;
  }
  return {
    name: name.trim(),
    colors: {
      primary: primary.trim(),
      accent: accent.trim(),
      background: background.trim(),
    },
    isCustom: true,
  };
};

// @desc      Create new theme
// @route     POST /api/themes
// @access    Private
const addTheme = asyncWrapper(async (req, res, next) => {
  const theme = sanitizeTheme(req.body);
  if (!theme) {
    return next(new ErrorResponse('Invalid theme name or colors', 400));
  }

  const themes = await themesStore.readThemes();
  const themeNames = themes.map((t) => t.name);

  if (themeNames.includes(theme.name)) {
    return next(new ErrorResponse('Name must be unique', 400));
  }

  themes.push(theme);
  await themesStore.writeThemes(themes);

  res.status(201).json({
    success: true,
    data: theme,
  });
});

addTheme.sanitizeTheme = sanitizeTheme;
module.exports = addTheme;
