const asyncWrapper = require('../../middleware/asyncWrapper');
const Category = require('../../models/Category');
const loadConfig = require('../../utils/loadConfig');

const ALLOWED_CATEGORY_FIELDS = ['name', 'isPinned', 'orderId', 'isPublic'];

const pickFields = (src, allowed) =>
  Object.fromEntries(
    Object.entries(src || {}).filter(([k]) => allowed.includes(k))
  );

// @desc      Create new category
// @route     POST /api/categories
// @access    Public
const createCategory = asyncWrapper(async (req, res, next) => {
  const { pinCategoriesByDefault: pinCategories } = await loadConfig();

  const category = await Category.create({
    ...pickFields(req.body, ALLOWED_CATEGORY_FIELDS),
    isPinned: pinCategories,
  });

  res.status(201).json({
    success: true,
    data: category,
  });
});

module.exports = createCategory;
