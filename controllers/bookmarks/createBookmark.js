const fs = require('fs');
const asyncWrapper = require('../../middleware/asyncWrapper');
const Bookmark = require('../../models/Bookmark');
const ErrorResponse = require('../../utils/ErrorResponse');
const { isDangerousUrl } = require('../../utils/urlSafety');

const cleanupUploadedFile = (file) => {
  if (file && file.path) {
    fs.promises.unlink(file.path).catch(() => {});
  }
};

const ALLOWED_BOOKMARK_FIELDS = [
  'name',
  'url',
  'categoryId',
  'icon',
  'isPublic',
  'orderId',
];

const pickFields = (src, allowed) =>
  Object.fromEntries(
    Object.entries(src || {}).filter(([k]) => allowed.includes(k))
  );

// @desc      Create new bookmark
// @route     POST /api/bookmarks
// @access    Private
const createBookmark = asyncWrapper(async (req, res, next) => {
  let bookmark;

  if (isDangerousUrl(req.body?.url) || isDangerousUrl(req.body?.icon)) {
    cleanupUploadedFile(req.file);
    return next(new ErrorResponse('Invalid URL scheme', 400));
  }

  const parsedCategoryId = Number(req.body?.categoryId);
  if (!Number.isInteger(parsedCategoryId) || parsedCategoryId < 1) {
    cleanupUploadedFile(req.file);
    return next(new ErrorResponse('Invalid categoryId', 400));
  }

  let body = {
    ...pickFields(req.body, ALLOWED_BOOKMARK_FIELDS),
    categoryId: parsedCategoryId,
  };

  if (body.icon) {
    body.icon = body.icon.trim();
  }

  if (req.file) {
    body.icon = req.file.filename;
  }

  bookmark = await Bookmark.create(body);

  res.status(201).json({
    success: true,
    data: bookmark,
  });
});

module.exports = createBookmark;
