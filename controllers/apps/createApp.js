const fs = require('fs');
const asyncWrapper = require('../../middleware/asyncWrapper');
const App = require('../../models/App');
const AppCategory = require('../../models/AppCategory');
const ErrorResponse = require('../../utils/ErrorResponse');
const { isDangerousUrl } = require('../../utils/urlSafety');
const loadConfig = require('../../utils/loadConfig');
const runStatusChecks = require('../../utils/runStatusChecks');
const { appStatusMonitor } = require('../../utils/appStatusMonitor');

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
// @access    Private
const createApp = asyncWrapper(async (req, res, next) => {
  const { pinAppsByDefault } = await loadConfig();

  let body = pickFields(req.body, ALLOWED_APP_FIELDS);

  if (typeof body.name !== 'string' || !body.name.trim()) {
    cleanupUploadedFile(req.file);
    return next(new ErrorResponse('App name is required', 400));
  }
  if (typeof body.url !== 'string' || !body.url.trim()) {
    cleanupUploadedFile(req.file);
    return next(new ErrorResponse('App url is required', 400));
  }
  body.name = body.name.trim();
  body.url = body.url.trim();

  if (
    'icon' in body &&
    body.icon !== undefined &&
    typeof body.icon !== 'string'
  ) {
    cleanupUploadedFile(req.file);
    return next(new ErrorResponse('App icon must be a string', 400));
  }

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

  if (typeof body.icon === 'string') {
    body.icon = body.icon.trim();
  }

  if (req.file) {
    body.icon = req.file.filename;
  }

  let app;
  try {
    app = await App.create({
      ...body,
      isPinned: pinAppsByDefault,
    });
  } catch (err) {
    cleanupUploadedFile(req.file);
    throw err;
  }

  // If created with a health check on, probe immediately (fire-and-forget).
  if (app.statusCheckEnabled) {
    runStatusChecks.checkOne(app);
  }
  appStatusMonitor.refreshApp(app).catch(() => {});

  res.status(201).json({
    success: true,
    data: app,
  });
});

module.exports = createApp;
