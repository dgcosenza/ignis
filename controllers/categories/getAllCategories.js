const asyncWrapper = require('../../middleware/asyncWrapper');
const Category = require('../../models/Category');
const Bookmark = require('../../models/Bookmark');
const { Sequelize } = require('sequelize');
const loadConfig = require('../../utils/loadConfig');
const { iconPathsFor } = require('../../utils/iconPaths');
const { safeOrderField } = require('../../utils/ordering');

// @desc      Get all categories
// @route     GET /api/categories
// @access    Public
const getAllCategories = asyncWrapper(async (req, res, next) => {
  const { useOrdering: orderType } = await loadConfig();
  const safeOrder = safeOrderField(orderType);

  // categories visibility
  const where = req.isAuthenticated ? {} : { isPublic: true };
  const bookmarkInclude = req.isAuthenticated
    ? { model: Bookmark, as: 'bookmarks' }
    : { model: Bookmark, as: 'bookmarks', where: { isPublic: true }, required: false };

  const order =
    safeOrder == 'name'
      ? [
          [Sequelize.fn('lower', Sequelize.col('Category.name')), 'ASC'],
          ['id', 'ASC'],
          [Sequelize.fn('lower', Sequelize.col('bookmarks.name')), 'ASC'],
          [{ model: Bookmark, as: 'bookmarks' }, 'id', 'ASC'],
        ]
      : [
          [safeOrder, 'ASC'],
          ['id', 'ASC'],
          [{ model: Bookmark, as: 'bookmarks' }, safeOrder, 'ASC'],
          [{ model: Bookmark, as: 'bookmarks' }, 'id', 'ASC'],
        ];

  // Note: the `section` column only exists on the tuna-combo fork's schema; on
  // legacy/revamped Flame it doesn't, so we don't filter by it (the old attempt
  // threw on every request and spammed a fallback warning).
  const categories = await Category.findAll({
    include: [bookmarkInclude],
    order,
    where,
  });

  let output;
  if (req.isAuthenticated) {
    output = categories;
  } else {
    // filter out private bookmarks for unauthenticated clients
    output = categories
      .map((c) => c.get({ plain: true }))
      .map((c) => ({
        ...c,
        bookmarks: (c.bookmarks || []).filter((b) => b.isPublic),
      }));
  }

  // MDI paths for the bookmark icons in this response (computed from the
  // filtered output, so guests learn nothing about private bookmarks), so the
  // client can draw them without a follow-up GET /api/icons.
  const icons = iconPathsFor(
    output.flatMap((c) => (c.bookmarks || []).map((b) => b.icon))
  );

  res.status(200).json({
    success: true,
    data: output,
    icons,
  });
});

module.exports = getAllCategories;
