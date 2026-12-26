// Allowlisted SQLite ordering columns for apps, bookmarks, and categories.
// Prevents arbitrary column names or non-string Sequelize order expressions
// from entering queries if config.json or a backup contains an unexpected value.
const ALLOWED_ORDERINGS = ['orderId', 'name', 'createdAt'];
const DEFAULT_ORDERING = 'orderId';

const isAllowedOrdering = (value) =>
  typeof value === 'string' && ALLOWED_ORDERINGS.includes(value);

const safeOrderField = (value) =>
  isAllowedOrdering(value) ? value : DEFAULT_ORDERING;

module.exports = {
  ALLOWED_ORDERINGS,
  DEFAULT_ORDERING,
  isAllowedOrdering,
  safeOrderField,
};
