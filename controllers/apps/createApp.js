const fs = require('fs');
const asyncWrapper = require('../../middleware/asyncWrapper');
const App = require('../../models/App');
const AppCategory = require('../../models/AppCategory');
const ErrorResponse = require('../../utils/ErrorResponse');
const { isDangerousUrl } = require('../../utils/urlSafety');
const loadConfig = require('../../utils/loadConfig');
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

// @desc      Create new app
// @route     POST /api/apps
// @access    Public
const createApp = asyncWrapper(async (req, res, next) => {
  const { pinAppsByDefault } = await loadConfig();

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

  const app = await App.create({
    ...body,
    isPinned: pinAppsByDefault,
  });

  // If created with a health check on, probe immediately (fire-and-forget).
  if (app.statusCheckEnabled) {
    runStatusChecks.checkOne(app);
  }

  res.status(201).json({
    success: true,
    data: app,
  });
});

module.exports = createApp;
