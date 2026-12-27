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
  if ('appliedConfigMigrations' in current) {
    merged.appliedConfigMigrations = current.appliedConfigMigrations;
  }
  for (const key of SECRET_KEYS) merged[key] = current[key];
  new File('data/config.json').write(merged, true, { mode: 0o600 });
  loadConfig.setCache(merged);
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
      await Category.bulkCreate(data.categories, { transaction: t });
    }
    if (data.bookmarks?.length) {
      await Bookmark.bulkCreate(data.bookmarks, { transaction: t });
    }
    if (data.appCategories?.length) {
      await AppCategory.bulkCreate(data.appCategories, { transaction: t });
    }
    if (data.apps?.length) {
      await App.bulkCreate(data.apps, { transaction: t });
    }
  });

  // Files: only after a successful DB commit. These are NOT transactional, so a
  // failure here can leave the DB restored but files partially written. We catch
  // and rethrow with the safety-snapshot path so the operator can recover by
  // hand from data/backups/. (Recovery is manual: re-import the snapshot file.)
  try {
    const mergedThemes = mergeBuiltinThemes(data.themes || [], builtinThemes);
    new File('data/themes.json').write({ themes: mergedThemes }, true);
    themesStore.clearCache();

    new File('data/customQueries.json').write(
      { queries: data.queries || [] },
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
