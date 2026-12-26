const fs = require('fs');
const asyncWrapper = require('../../middleware/asyncWrapper');
const Bookmark = require('../../models/Bookmark');
const Category = require('../../models/Category');
const ErrorResponse = require('../../utils/ErrorResponse');
const { isDangerousUrl } = require('../../utils/urlSafety');
const { parseStrictInteger } = require('../../utils/validateReorder');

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
  let body = pickFields(req.body, ALLOWED_BOOKMARK_FIELDS);

  if (typeof body.name !== 'string' || !body.name.trim()) {
    cleanupUploadedFile(req.file);
    return next(new ErrorResponse('Bookmark name is required', 400));
  }
  if (typeof body.url !== 'string' || !body.url.trim()) {
    cleanupUploadedFile(req.file);
    return next(new ErrorResponse('Bookmark url is required', 400));
  }
  body.name = body.name.trim();
  body.url = body.url.trim();

  if (
    'icon' in body &&
    body.icon !== undefined &&
    typeof body.icon !== 'string'
  ) {
    cleanupUploadedFile(req.file);
    return next(new ErrorResponse('Bookmark icon must be a string', 400));
  }

  if (isDangerousUrl(body.url) || isDangerousUrl(body.icon)) {
    cleanupUploadedFile(req.file);
    return next(new ErrorResponse('Invalid URL scheme', 400));
  }

  const parsedCategoryId = parseStrictInteger(req.body?.categoryId);
  if (parsedCategoryId === null || parsedCategoryId < 1) {
    cleanupUploadedFile(req.file);
    return next(new ErrorResponse('Invalid categoryId', 400));
  }

  const category = await Category.findByPk(parsedCategoryId);
  if (!category) {
    cleanupUploadedFile(req.file);
    return next(
      new ErrorResponse(
        `Category with id of ${parsedCategoryId} was not found`,
        400
      )
    );
  }

  body.categoryId = parsedCategoryId;

  if (typeof body.icon === 'string') {
    body.icon = body.icon.trim();
  }

  if (req.file) {
    body.icon = req.file.filename;
  }

  let bookmark;
  try {
    bookmark = await Bookmark.create(body);
  } catch (err) {
    cleanupUploadedFile(req.file);
    throw err;
  }

  res.status(201).json({
    success: true,
    data: bookmark,
  });
});

module.exports = createBookmark;
