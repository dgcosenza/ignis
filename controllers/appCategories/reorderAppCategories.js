const asyncWrapper = require('../../middleware/asyncWrapper');
const ErrorResponse = require('../../utils/ErrorResponse');
const AppCategory = require('../../models/AppCategory');
const { sequelize } = require('../../db');
const { normalizeReorderEntries } = require('../../utils/validateReorder');

// @desc      Reorder application categories
// @route     PUT /api/app-categories/update/order (and /api/app-categories/0/reorder)
// @access    Private
const reorderAppCategories = asyncWrapper(async (req, res, next) => {
  const categories = req.body?.categories ?? req.body?.appCategories;
  if (!Array.isArray(categories)) {
    return next(new ErrorResponse('categories must be an array', 400));
  }
  const normalized = normalizeReorderEntries(categories);
  if (!normalized) {
    return next(
      new ErrorResponse('Each entry must include integer id and orderId', 400)
    );
  }

  await sequelize.transaction(async (t) => {
    for (const { id, orderId } of normalized) {
      await AppCategory.update({ orderId }, { where: { id }, transaction: t });
    }
  });

  res.status(200).json({
    success: true,
    data: {},
  });
});

module.exports = reorderAppCategories;
