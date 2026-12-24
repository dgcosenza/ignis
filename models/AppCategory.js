const { DataTypes } = require('sequelize');
const { sequelize } = require('../db');

const AppCategory = sequelize.define(
  'AppCategory',
  {
    name: {
      type: DataTypes.STRING,
      allowNull: false,
    },
    isPinned: {
      type: DataTypes.BOOLEAN,
      defaultValue: false,
    },
    orderId: {
      type: DataTypes.INTEGER,
      allowNull: true,
      defaultValue: null,
    },
    isPublic: {
      type: DataTypes.INTEGER,
      allowNull: true,
      defaultValue: 1,
    },
  },
  {
    tableName: 'app_categories',
  }
);

module.exports = AppCategory;
