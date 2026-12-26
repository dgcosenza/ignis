const asyncWrapper = require('../../middleware/asyncWrapper');
const ErrorResponse = require('../../utils/ErrorResponse');
const Category = require('../../models/Category');
const { sequelize } = require('../../db');

// @desc      Reorder categories
// @route     PUT /api/categories/0/reorder
// @access    Public
const reorderCategories = asyncWrapper(async (req, res, next) => {
  const categories = req.body?.categories;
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

  // One transaction, sequential updates: SQLite has a single writer, so this is
  // faster than parallel UPDATEs and all-or-nothing.
  await sequelize.transaction(async (t) => {
    for (const { id, orderId } of normalized) {
      await Category.update({ orderId }, { where: { id }, transaction: t });
    }
  });

  res.status(200).json({
    success: true,
    data: {},
  });
});

module.exports = reorderCategories;
