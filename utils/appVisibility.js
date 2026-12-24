const { Op } = require('sequelize');
const AppCategory = require('../models/AppCategory');

// Guests may only see an app if it is public AND either uncategorized
// (categoryId IS NULL) or assigned to a public AppCategory.
// Matches bookmarkVisibility rules while keeping uncategorized apps visible.
// Requires associateModels() to have run.
const appVisibility = (isAuthenticated, AppCategoryModel = AppCategory) => {
  if (isAuthenticated) return { where: {}, include: [] };
  return {
    where: {
      isPublic: true,
      [Op.or]: [{ categoryId: null }, { '$category.isPublic$': true }],
    },
    include: [
      {
        model: AppCategoryModel,
        as: 'category',
        attributes: [],
        required: false,
      },
    ],
  };
};

module.exports = { appVisibility };
