const asyncWrapper = require('../../middleware/asyncWrapper');
const ErrorResponse = require('../../utils/ErrorResponse');
const AppCategory = require('../../models/AppCategory');
const App = require('../../models/App');
const { sequelize } = require('../../db');

// @desc      Delete application category (unassigns its apps rather than deleting them)
// @route     DELETE /api/app-categories/:id
// @access    Private
const deleteAppCategory = asyncWrapper(async (req, res, next) => {
  const category = await AppCategory.findOne({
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

  await sequelize.transaction(async (t) => {
    await App.update(
      { categoryId: null },
      { where: { categoryId: category.id }, transaction: t }
    );
    await AppCategory.destroy({
      where: { id: category.id },
      transaction: t,
    });
  });

  res.status(200).json({
    success: true,
    data: {},
  });
});

module.exports = deleteAppCategory;
