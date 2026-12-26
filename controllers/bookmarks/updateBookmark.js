const fs = require('fs');
const asyncWrapper = require('../../middleware/asyncWrapper');
const ErrorResponse = require('../../utils/ErrorResponse');
const Bookmark = require('../../models/Bookmark');
const Category = require('../../models/Category');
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

// @desc      Update bookmark
// @route     PUT /api/bookmarks/:id
// @access    Private
const updateBookmark = asyncWrapper(async (req, res, next) => {
  let bookmark = await Bookmark.findOne({
    where: { id: req.params.id },
  });

  if (!bookmark) {
    cleanupUploadedFile(req.file);
    return next(
      new ErrorResponse(
        `Bookmark with id of ${req.params.id} was not found`,
        404
      )
    );
  }

  let body = pickFields(req.body, ALLOWED_BOOKMARK_FIELDS);

  if ('name' in body) {
    if (typeof body.name !== 'string' || !body.name.trim()) {
      cleanupUploadedFile(req.file);
      return next(new ErrorResponse('Bookmark name cannot be empty', 400));
    }
    body.name = body.name.trim();
  }

  if ('url' in body) {
    if (typeof body.url !== 'string' || !body.url.trim()) {
      cleanupUploadedFile(req.file);
      return next(new ErrorResponse('Bookmark url cannot be empty', 400));
    }
    body.url = body.url.trim();
  }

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

  if ('categoryId' in body && body.categoryId !== undefined) {
    const parsedCategoryId = parseStrictInteger(body.categoryId);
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
  }

  if (typeof body.icon === 'string') {
    body.icon = body.icon.trim();
  }

  if (req.file) {
    body.icon = req.file.filename;
  }

  try {
    bookmark = await bookmark.update(body);
  } catch (err) {
    cleanupUploadedFile(req.file);
    throw err;
  }

  res.status(200).json({
    success: true,
    data: bookmark,
  });
});

module.exports = updateBookmark;
