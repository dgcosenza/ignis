const asyncWrapper = require('../../middleware/asyncWrapper');
const ErrorResponse = require('../../utils/ErrorResponse');
const Category = require('../../models/Category');

const ALLOWED_CATEGORY_FIELDS = ['name', 'isPinned', 'orderId', 'isPublic'];

const pickFields = (src, allowed) =>
  Object.fromEntries(
    Object.entries(src || {}).filter(([k]) => allowed.includes(k))
  );

// @desc      Update category
// @route     PUT /api/categories/:id
// @access    Private
const updateCategory = asyncWrapper(async (req, res, next) => {
  let category = await Category.findOne({
    where: { id: req.params.id },
  });

  if (!category) {
    return next(
      new ErrorResponse(
        `Category with id of ${req.params.id} was not found`,
        404
      )
    );
  }

  const body = pickFields(req.body, ALLOWED_CATEGORY_FIELDS);
  if ('name' in body) {
    if (typeof body.name !== 'string' || !body.name.trim()) {
      return next(new ErrorResponse('Category name cannot be empty', 400));
    }
    body.name = body.name.trim();
  }

  category = await category.update(body);

  res.status(200).json({
    success: true,
    data: category,
  });
});

module.exports = updateCategory;
