const asyncWrapper = require('../../middleware/asyncWrapper');
const Category = require('../../models/Category');
const ErrorResponse = require('../../utils/ErrorResponse');
const loadConfig = require('../../utils/loadConfig');

const ALLOWED_CATEGORY_FIELDS = ['name', 'isPinned', 'orderId', 'isPublic'];

const pickFields = (src, allowed) =>
  Object.fromEntries(
    Object.entries(src || {}).filter(([k]) => allowed.includes(k))
  );

// @desc      Create new category
// @route     POST /api/categories
// @access    Private
const createCategory = asyncWrapper(async (req, res, next) => {
  const { pinCategoriesByDefault: pinCategories } = await loadConfig();
  const body = pickFields(req.body, ALLOWED_CATEGORY_FIELDS);

  if (typeof body.name !== 'string' || !body.name.trim()) {
    return next(new ErrorResponse('Category name is required', 400));
  }
  body.name = body.name.trim();

  const category = await Category.create({
    ...body,
    isPinned: pinCategories,
  });

  res.status(201).json({
    success: true,
    data: category,
  });
});

module.exports = createCategory;
