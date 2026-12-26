const asyncWrapper = require('../../middleware/asyncWrapper');
const ErrorResponse = require('../../utils/ErrorResponse');
const Bookmark = require('../../models/Bookmark');
const { sequelize } = require('../../db');
const { normalizeReorderEntries } = require('../../utils/validateReorder');

// @desc      Reorder bookmarks
// @route     PUT /api/bookmarks/0/reorder
// @access    Private
const reorderBookmarks = asyncWrapper(async (req, res, next) => {
  const bookmarks = req.body?.bookmarks;
  if (!Array.isArray(bookmarks)) {
    return next(new ErrorResponse('bookmarks must be an array', 400));
  }
  const normalized = normalizeReorderEntries(bookmarks);
  if (!normalized) {
    return next(
      new ErrorResponse('Each entry must include integer id and orderId', 400)
    );
  }

  // One transaction, sequential updates: SQLite has a single writer, so this is
  // faster than parallel UPDATEs and all-or-nothing.
  await sequelize.transaction(async (t) => {
    for (const { id, orderId } of normalized) {
      await Bookmark.update({ orderId }, { where: { id }, transaction: t });
    }
  });

  res.status(200).json({
    success: true,
    data: {},
  });
});

module.exports = reorderBookmarks;
