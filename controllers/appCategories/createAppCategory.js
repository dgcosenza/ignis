const asyncWrapper = require('../../middleware/asyncWrapper');
const AppCategory = require('../../models/AppCategory');
const ErrorResponse = require('../../utils/ErrorResponse');
const loadConfig = require('../../utils/loadConfig');

const ALLOWED_APP_CATEGORY_FIELDS = ['name', 'isPinned', 'orderId', 'isPublic'];

const pickFields = (src, allowed) =>
  Object.fromEntries(
    Object.entries(src || {}).filter(([k]) => allowed.includes(k))
  );

// @desc      Create new application category
// @route     POST /api/app-categories
// @access    Private
const createAppCategory = asyncWrapper(async (req, res, next) => {
  const { pinCategoriesByDefault } = await loadConfig();
  const body = pickFields(req.body, ALLOWED_APP_CATEGORY_FIELDS);

  if (typeof body.name !== 'string' || !body.name.trim()) {
    return next(new ErrorResponse('Category name is required', 400));
  }
  body.name = body.name.trim();

  if (body.isPinned === undefined) {
    body.isPinned = pinCategoriesByDefault;
  }

  if (body.orderId === undefined || body.orderId === null) {
    const maxOrder = await AppCategory.max('orderId');
    body.orderId = Number.isFinite(maxOrder) ? maxOrder + 1 : 1;
  }

  const category = await AppCategory.create(body);

  res.status(201).json({
    success: true,
    data: category,
  });
});

module.exports = createAppCategory;
