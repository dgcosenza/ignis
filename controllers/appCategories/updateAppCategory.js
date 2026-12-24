const asyncWrapper = require('../../middleware/asyncWrapper');
const ErrorResponse = require('../../utils/ErrorResponse');
const AppCategory = require('../../models/AppCategory');

const ALLOWED_APP_CATEGORY_FIELDS = ['name', 'isPinned', 'orderId', 'isPublic'];

const pickFields = (src, allowed) =>
  Object.fromEntries(
    Object.entries(src || {}).filter(([k]) => allowed.includes(k))
  );

// @desc      Update application category
// @route     PUT /api/app-categories/:id
// @access    Private
const updateAppCategory = asyncWrapper(async (req, res, next) => {
  let category = await AppCategory.findOne({
    where: { id: req.params.id },
  });

  if (!category) {
    return next(
      new ErrorResponse(
        `App category with id of ${req.params.id} was not found`,
        404
      )
    );
  }

  const body = pickFields(req.body, ALLOWED_APP_CATEGORY_FIELDS);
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

module.exports = updateAppCategory;
