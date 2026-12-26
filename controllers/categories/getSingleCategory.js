const asyncWrapper = require('../../middleware/asyncWrapper');
const ErrorResponse = require('../../utils/ErrorResponse');
const Category = require('../../models/Category');
const Bookmark = require('../../models/Bookmark');
const { Sequelize } = require('sequelize');
const loadConfig = require('../../utils/loadConfig');
const { safeOrderField } = require('../../utils/ordering');

// @desc      Get single category
// @route     GET /api/categories/:id
// @access    Public
const getSingleCategory = asyncWrapper(async (req, res, next) => {
  const { useOrdering: orderType } = await loadConfig();
  const safeOrder = safeOrderField(orderType);

  const visibility = req.isAuthenticated ? {} : { isPublic: true };

  const order =
    safeOrder == 'name'
      ? [[Sequelize.fn('lower', Sequelize.col('bookmarks.name')), 'ASC']]
      : [[{ model: Bookmark, as: 'bookmarks' }, safeOrder, 'ASC']];

  const category = await Category.findOne({
    where: { id: req.params.id, ...visibility },
    include: [
      {
        model: Bookmark,
        as: 'bookmarks',
        where: visibility,
        // LEFT JOIN: a public category with no visible bookmarks must still be
        // returned (with an empty list) instead of 404ing for guests.
        required: false,
      },
    ],
    order,
  });

  if (!category) {
    return next(
      new ErrorResponse(
        `Category with id of ${req.params.id} was not found`,
        404
      )
    );
  }

  res.status(200).json({
    success: true,
    data: category,
  });
});

module.exports = getSingleCategory;
