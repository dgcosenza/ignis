const fs = require('fs');
const asyncWrapper = require('../../middleware/asyncWrapper');
const ErrorResponse = require('../../utils/ErrorResponse');
const Bookmark = require('../../models/Bookmark');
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

  if (isDangerousUrl(req.body?.url) || isDangerousUrl(req.body?.icon)) {
    cleanupUploadedFile(req.file);
    return next(new ErrorResponse('Invalid URL scheme', 400));
  }

  let body = pickFields(req.body, ALLOWED_BOOKMARK_FIELDS);

  if ('categoryId' in body && body.categoryId !== undefined) {
    const parsedCategoryId = Number(body.categoryId);
    if (!Number.isInteger(parsedCategoryId) || parsedCategoryId < 1) {
      cleanupUploadedFile(req.file);
      return next(new ErrorResponse('Invalid categoryId', 400));
    }
    body.categoryId = parsedCategoryId;
  }

  if (body.icon) {
    body.icon = body.icon.trim();
  }

  if (req.file) {
    body.icon = req.file.filename;
  }

  bookmark = await bookmark.update(body);

  res.status(200).json({
    success: true,
    data: bookmark,
  });
});

module.exports = updateBookmark;
