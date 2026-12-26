const asyncWrapper = require('../../middleware/asyncWrapper');
const ErrorResponse = require('../../utils/ErrorResponse');
const File = require('../../utils/File');

const COLOR_RE = /^(#[0-9a-fA-F]{3,8}|(?:rgb|hsl)a?\([0-9.,%\s/+-]+\)|[a-zA-Z]{1,32})$/;

const sanitizeTheme = (body) => {
  if (!body || typeof body !== 'object') return null;
  const { name, colors } = body;
  if (typeof name !== 'string' || !name.trim()) return null;
  if (!colors || typeof colors !== 'object' || Array.isArray(colors)) return null;
  const { primary, accent, background } = colors;
  for (const c of [primary, accent, background]) {
    if (typeof c !== 'string' || !COLOR_RE.test(c.trim())) return null;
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

  const file = new File('data/themes.json');
  let content = JSON.parse(file.read());

  const themeNames = content.themes.map((t) => t.name);

  if (themeNames.includes(theme.name)) {
    return next(new ErrorResponse('Name must be unique', 400));
  }

  // Add new theme
  content.themes.push(theme);
  file.write(content, true);

  res.status(201).json({
    success: true,
    data: theme,
  });
});

addTheme.sanitizeTheme = sanitizeTheme;
module.exports = addTheme;
