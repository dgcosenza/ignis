const asyncWrapper = require('../../middleware/asyncWrapper');
const AppCategory = require('../../models/AppCategory');
const App = require('../../models/App');
const { Sequelize } = require('sequelize');
const loadConfig = require('../../utils/loadConfig');
const { redactAppForGuest } = require('../../utils/redactApp');
const { iconPathsFor } = require('../../utils/iconPaths');
const { safeOrderField } = require('../../utils/ordering');

// @desc      Get all application categories
// @route     GET /api/app-categories
// @access    Public
const getAllAppCategories = asyncWrapper(async (req, res, next) => {
  const { useOrdering: orderType } = await loadConfig();
  const safeOrder = safeOrderField(orderType);

  const where = req.isAuthenticated ? {} : { isPublic: true };
  const appInclude = req.isAuthenticated
    ? { model: App, as: 'apps' }
    : { model: App, as: 'apps', where: { isPublic: true }, required: false };

  const order =
    safeOrder == 'name'
      ? [
          [Sequelize.fn('lower', Sequelize.col('AppCategory.name')), 'ASC'],
          ['id', 'ASC'],
          [Sequelize.fn('lower', Sequelize.col('apps.name')), 'ASC'],
          [{ model: App, as: 'apps' }, 'id', 'ASC'],
        ]
      : [
          [safeOrder, 'ASC'],
          ['id', 'ASC'],
          [{ model: App, as: 'apps' }, safeOrder, 'ASC'],
          [{ model: App, as: 'apps' }, 'id', 'ASC'],
        ];

  const categories = await AppCategory.findAll({
    include: [appInclude],
    order,
    where,
  });

  let output;
  if (req.isAuthenticated) {
    output = categories;
  } else {
    output = categories
      .map((c) => c.get({ plain: true }))
      .map((c) => ({
        ...c,
        apps: (c.apps || [])
          .filter((a) => a.isPublic)
          .map((a) => redactAppForGuest(a)),
      }));
  }

  const icons = iconPathsFor(
    output.flatMap((c) => (c.apps || []).map((a) => a.icon))
  );

  res.status(200).json({
    success: true,
    data: output,
    icons,
  });
});

module.exports = getAllAppCategories;
