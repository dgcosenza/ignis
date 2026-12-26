const asyncWrapper = require('../../middleware/asyncWrapper');
const ErrorResponse = require('../../utils/ErrorResponse');
const AppCategory = require('../../models/AppCategory');
const { sequelize } = require('../../db');

// @desc      Reorder application categories
// @route     PUT /api/app-categories/update/order (and /api/app-categories/0/reorder)
// @access    Private
const reorderAppCategories = asyncWrapper(async (req, res, next) => {
  const categories = req.body?.categories ?? req.body?.appCategories;
  if (!Array.isArray(categories)) {
    return next(new ErrorResponse('categories must be an array', 400));
  }
  const normalized = [];
  for (const item of categories) {
    if (
      !item ||
      typeof item !== 'object' ||
      !Number.isInteger(Number(item.id)) ||
      !Number.isInteger(Number(item.orderId))
    ) {
      return next(
        new ErrorResponse('Each entry must include integer id and orderId', 400)
      );
    }
    normalized.push({ id: Number(item.id), orderId: Number(item.orderId) });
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
