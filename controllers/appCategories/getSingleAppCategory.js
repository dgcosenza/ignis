const asyncWrapper = require('../../middleware/asyncWrapper');
const ErrorResponse = require('../../utils/ErrorResponse');
const AppCategory = require('../../models/AppCategory');
const App = require('../../models/App');
const { Sequelize } = require('sequelize');
const loadConfig = require('../../utils/loadConfig');
const { redactAppForGuest } = require('../../utils/redactApp');
const { safeOrderField } = require('../../utils/ordering');

// @desc      Get single application category
// @route     GET /api/app-categories/:id
// @access    Public
const getSingleAppCategory = asyncWrapper(async (req, res, next) => {
  const { useOrdering: orderType } = await loadConfig();
  const safeOrder = safeOrderField(orderType);

  const visibility = req.isAuthenticated ? {} : { isPublic: true };

  const order =
    safeOrder == 'name'
      ? [[Sequelize.fn('lower', Sequelize.col('apps.name')), 'ASC']]
      : [
          [{ model: App, as: 'apps' }, safeOrder, 'ASC'],
          [{ model: App, as: 'apps' }, 'id', 'ASC'],
        ];

  const category = await AppCategory.findOne({
    where: { id: req.params.id, ...visibility },
    include: [
      {
        model: App,
        as: 'apps',
        where: visibility,
        required: false,
      },
    ],
    order,
  });

  if (!category) {
    return next(
      new ErrorResponse(
        `App category with id of ${req.params.id} was not found`,
        404
      )
    );
  }

  let data = category;
  if (!req.isAuthenticated) {
    const plain = category.get({ plain: true });
    data = {
      ...plain,
      apps: (plain.apps || []).map((a) => redactAppForGuest(a)),
    };
  }

  res.status(200).json({
    success: true,
    data,
  });
});

module.exports = getSingleAppCategory;
