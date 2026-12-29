const fs = require('fs');
const path = require('path');
const { sequelize } = require('../../db');
const App = require('../../models/App');
const AppCategory = require('../../models/AppCategory');
const Category = require('../../models/Category');
const Bookmark = require('../../models/Bookmark');
const File = require('../File');
const ErrorResponse = require('../ErrorResponse');
const loadConfig = require('../loadConfig');
const themesStore = require('../themesStore');
const queriesStore = require('../queriesStore');
const { invalidateFlameCssCache } = require('../flameCssState');
const { mergeBuiltinThemes } = require('../init/syncBuiltinThemes');
const { themes: builtinThemes } = require('../init/themes.json');
const { SECRET_KEYS } = require('./secrets');
const { buildBackup } = require('./serialize');
const { pickKnownKeys } = require('../../controllers/config/updateConfig');
const { safeOrderField } = require('../ordering');
const { appStatusMonitor } = require('../appStatusMonitor');

const CATEGORY_COLUMNS = [
  'id',
  'name',
  'isPinned',
  'orderId',
  'isPublic',
  'createdAt',
  'updatedAt',
];

const APP_CATEGORY_COLUMNS = [
  'id',
  'name',
  'isPinned',
  'orderId',
  'isPublic',
  'createdAt',
  'updatedAt',
];

const BOOKMARK_COLUMNS = [
  'id',
  'name',
  'url',
  'categoryId',
  'icon',
  'isPublic',
  'orderId',
  'createdAt',
  'updatedAt',
];

const APP_COLUMNS = [
  'id',
  'name',
  'url',
  'icon',
  'isPinned',
  'orderId',
  'isPublic',
  'description',
  'statusCheckEnabled',
  'statusCheckUrl',
  'status',
  'statusCheckedAt',
  'source',
  'categoryId',
  'createdAt',
  'updatedAt',
];

const pickRowColumns = (rows, allowedColumns) =>
  (Array.isArray(rows) ? rows : []).map((row) => {
    const out = {};
    for (const col of allowedColumns) {
      if (row && Object.prototype.hasOwnProperty.call(row, col)) {
        out[col] = row[col];
      }
    }
    return out;
  });

const sanitizeImportedThemes = (themes) =>
  (Array.isArray(themes) ? themes : [])
    .filter((t) => themesStore.isValidThemeEntry(t))
    .map((t) => ({
      name: t.name.trim(),
      colors: {
        primary: t.colors.primary.trim(),
        accent: t.colors.accent.trim(),
        background: t.colors.background.trim(),
      },
      ...(t.isCustom !== undefined ? { isCustom: Boolean(t.isCustom) } : {}),
    }));

const sanitizeImportedQueries = (queries) =>
  (Array.isArray(queries) ? queries : [])
    .filter(
      (q) =>
        q &&
        typeof q === 'object' &&
        typeof q.name === 'string' &&
        (typeof q.prefix === 'string' || typeof q.prefix === 'number') &&
        typeof q.template === 'string'
    )
    .map((q) => ({
      name: q.name,
      prefix: q.prefix,
      template: q.template,
    }));

const CSS_PATH = path.join(__dirname, '../../public/flame.css');
// Startup copies data/flame.css -> public/flame.css (see utils/init/initialFiles.json),
// so imported CSS must also land here or it is reverted on the next restart.
const DATA_CSS_PATH = 'data/flame.css';
const BACKUP_DIR = 'data/backups';

// Persist custom CSS to both the served copy and the data/ copy that survives restarts.
const writeCustomCss = (css) => {
  const content = typeof css === 'string' ? css : '';
  new File(CSS_PATH).write(content, false);
  new File(DATA_CSS_PATH).write(content, false);
  invalidateFlameCssCache();
};

// Snapshot current state to data/backups/pre-import-<timestamp>.json so a bad
// import is recoverable. Returns the file path written.
const writeSafetyBackup = async () => {
  fs.mkdirSync(BACKUP_DIR, { recursive: true, mode: 0o700 });
  const snapshot = await buildBackup();
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const filePath = path.join(BACKUP_DIR, `pre-import-${stamp}.json`);
  fs.writeFileSync(filePath, JSON.stringify(snapshot), { mode: 0o600 });
  fs.chmodSync(filePath, 0o600);
  return filePath;
};

// Merge imported config over current config.json (known keys only, same as
// PUT /api/config), preserving live secrets and internal migration guards.
// Refresh the cache.
const restoreConfig = async (importedConfig = {}) => {
  const current = await loadConfig();
  const merged = { ...current, ...pickKnownKeys(current, importedConfig) };
  if ('useOrdering' in merged) {
    merged.useOrdering = safeOrderField(merged.useOrdering);
  }
  if (
    'defaultTheme' in merged &&
    merged.defaultTheme !== '' &&
    !themesStore.isValidDefaultTheme(merged.defaultTheme)
  ) {
    merged.defaultTheme = current.defaultTheme;
  }
  if ('appliedConfigMigrations' in current) {
    merged.appliedConfigMigrations = current.appliedConfigMigrations;
  }
  for (const key of SECRET_KEYS) merged[key] = current[key];
  new File('data/config.json').write(merged, true, { mode: 0o600 });
  loadConfig.clearCache();
};

// Replace all DB rows + file-backed sources from a validated envelope.
const applyBackup = async (envelope) => {
  const data = envelope.data || {};

  const safetyBackupPath = await writeSafetyBackup();

  // DB: wipe + recreate inside a transaction. Order matters for the FK:
  // bookmarks reference categories.
  // Note: background jobs (runStatusChecks, syncApps) may write App rows during
  // the wipe/recreate window. SQLite serializes the writes (busy_timeout), so the
  // worst case is a benign lost status update that the next job tick reconciles.
  // Two concurrent imports are not guarded against; the later one wins.
  await sequelize.transaction(async (t) => {
    await Bookmark.destroy({ where: {}, transaction: t });
    await Category.destroy({ where: {}, transaction: t });
    await App.destroy({ where: {}, transaction: t });
    await AppCategory.destroy({ where: {}, transaction: t });

    if (data.categories?.length) {
      await Category.bulkCreate(
        pickRowColumns(data.categories, CATEGORY_COLUMNS),
        { fields: CATEGORY_COLUMNS, transaction: t }
      );
    }
    if (data.bookmarks?.length) {
      await Bookmark.bulkCreate(
        pickRowColumns(data.bookmarks, BOOKMARK_COLUMNS),
        { fields: BOOKMARK_COLUMNS, transaction: t }
      );
    }
    if (data.appCategories?.length) {
      await AppCategory.bulkCreate(
        pickRowColumns(data.appCategories, APP_CATEGORY_COLUMNS),
        { fields: APP_CATEGORY_COLUMNS, transaction: t }
      );
    }
    if (data.apps?.length) {
      await App.bulkCreate(pickRowColumns(data.apps, APP_COLUMNS), {
        fields: APP_COLUMNS,
        transaction: t,
      });
    }
  });

  // Files: only after a successful DB commit. These are NOT transactional, so a
  // failure here can leave the DB restored but files partially written. We catch
  // and rethrow with the safety-snapshot path so the operator can recover by
  // hand from data/backups/. (Recovery is manual: re-import the snapshot file.)
  try {
    const mergedThemes = mergeBuiltinThemes(
      sanitizeImportedThemes(data.themes),
      builtinThemes
    );
    new File('data/themes.json').write({ themes: mergedThemes }, true);
    themesStore.clearCache();

    new File('data/customQueries.json').write(
      { queries: sanitizeImportedQueries(data.queries) },
      true
    );
    queriesStore.clearCache();

    writeCustomCss(data.customCss);
    await restoreConfig(data.config);
    appStatusMonitor.invalidateAll({ refresh: true });
  } catch (err) {
    throw new ErrorResponse(
      `Import partially applied: database was restored but writing settings files failed (${err.message}). ` +
        `Your previous data was snapshotted to ${safetyBackupPath} - re-import that file to recover.`,
      500
    );
  }

  return { safetyBackupPath };
};

module.exports = { applyBackup, writeSafetyBackup, restoreConfig, writeCustomCss };
