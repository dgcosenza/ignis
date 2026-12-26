const fs = require('fs');
const asyncWrapper = require('../../middleware/asyncWrapper');
const App = require('../../models/App');
const AppCategory = require('../../models/AppCategory');
const ErrorResponse = require('../../utils/ErrorResponse');
const { isDangerousUrl } = require('../../utils/urlSafety');
const runStatusChecks = require('../../utils/runStatusChecks');

const cleanupUploadedFile = (file) => {
  if (file && file.path) {
    fs.promises.unlink(file.path).catch(() => {});
  }
};

const ALLOWED_APP_FIELDS = [
  'name',
  'url',
  'icon',
  'isPinned',
  'orderId',
  'isPublic',
  'description',
  'statusCheckEnabled',
  'statusCheckUrl',
  'categoryId',
];

const pickFields = (src, allowed) =>
  Object.fromEntries(
    Object.entries(src || {}).filter(([k]) => allowed.includes(k))
  );

const normalizeCategoryId = async (raw) => {
  if (raw === undefined) return { provided: false };
  if (
    raw === null ||
    raw === '' ||
    raw === 'null' ||
    raw === 0 ||
    raw === '0' ||
    raw === -1 ||
    raw === '-1'
  ) {
    return { provided: true, value: null };
  }
  const parsed = Number(raw);
  if (!Number.isInteger(parsed) || parsed < 1) {
    return { provided: true, error: 'Invalid categoryId' };
  }
  const category = await AppCategory.findByPk(parsed);
  if (!category) {
    return {
      provided: true,
      error: `App category with id of ${parsed} was not found`,
    };
  }
  return { provided: true, value: parsed };
};

// Accept the value the form sends in any shape (boolean, 1/0 number, '1'/'0' string).
const isTruthyFlag = (v) => v === true || v === 1 || v === '1';

// @desc      Update app
// @route     PUT /api/apps/:id
// @access    Public
const updateApp = asyncWrapper(async (req, res, next) => {
  let app = await App.findOne({
    where: { id: req.params.id },
  });

  if (!app) {
    cleanupUploadedFile(req.file);
    return next(
      new ErrorResponse(
        `App with the id of ${req.params.id} was not found`,
        404
      )
    );
  }

  let body = pickFields(req.body, ALLOWED_APP_FIELDS);

  if (
    isDangerousUrl(body.url) ||
    isDangerousUrl(body.statusCheckUrl) ||
    isDangerousUrl(body.icon)
  ) {
    cleanupUploadedFile(req.file);
    return next(new ErrorResponse('Invalid URL scheme', 400));
  }

  const normalizedCat = await normalizeCategoryId(body.categoryId);
  if (normalizedCat.error) {
    cleanupUploadedFile(req.file);
    return next(new ErrorResponse(normalizedCat.error, 400));
  }
  if (normalizedCat.provided) {
    body.categoryId = normalizedCat.value;
  }

  if (body.icon) {
    body.icon = body.icon.trim();
  }

  if (req.file) {
    body.icon = req.file.filename;
  }

  // If the health check is being turned off, clear stale status so no dot lingers.
  if ('statusCheckEnabled' in body && !isTruthyFlag(body.statusCheckEnabled)) {
    body.status = null;
    body.statusCheckedAt = null;
  }

  app = await app.update(body);

  // If enabled, probe immediately (fire-and-forget) so the dot populates promptly
  // instead of waiting for the next scheduled tick.
  if (app.statusCheckEnabled) {
    runStatusChecks.checkOne(app);
  }

  res.status(200).json({
    success: true,
    data: app,
  });
});

module.exports = updateApp;
