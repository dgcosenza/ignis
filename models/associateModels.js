const Category = require('./Category');
const Bookmark = require('./Bookmark');
const AppCategory = require('./AppCategory');
const App = require('./App');

const associateModels = () => {
  Category.hasMany(Bookmark, {
    foreignKey: 'categoryId',
    as: 'bookmarks',
  });

  Bookmark.belongsTo(Category, {
    foreignKey: 'categoryId',
  });

  AppCategory.hasMany(App, {
    foreignKey: 'categoryId',
    as: 'apps',
  });

  App.belongsTo(AppCategory, {
    foreignKey: 'categoryId',
    as: 'category',
  });
};

module.exports = associateModels;