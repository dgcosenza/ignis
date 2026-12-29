const { isDangerousUrl } = require('../urlSafety');
const { isValidThemeEntry } = require('../themesStore');
const { isValidDockerHost } = require('../../controllers/apps/docker/useDocker');

const SCHEMA_VERSION = 1;

// Validate a parsed backup envelope. Pure - no I/O. Returns { ok: true } or
// { ok: false, error }.
const validateBackup = (obj) => {
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) {
    return { ok: false, error: 'Not a valid Ignis/Flame backup file.' };
  }
  if (obj.flameBackup !== true && obj.ignisBackup !== true) {
    return { ok: false, error: 'This file is not a valid Ignis/Flame backup.' };
  }
  if (obj.schemaVersion !== SCHEMA_VERSION) {
    return {
      ok: false,
      error: `Unsupported backup version (${obj.schemaVersion}). This Ignis release expects version ${SCHEMA_VERSION}.`,
    };
  }
  if (!obj.data || typeof obj.data !== 'object' || Array.isArray(obj.data)) {
    return { ok: false, error: 'Backup is missing its data section.' };
  }
  if (
    obj.data.config !== undefined &&
    (obj.data.config === null ||
      typeof obj.data.config !== 'object' ||
      Array.isArray(obj.data.config))
  ) {
    return { ok: false, error: 'Backup field "config" must be an object.' };
  }
  if (obj.data.config && isDangerousUrl(obj.data.config.updateUrl)) {
    return {
      ok: false,
      error: 'Backup config contains an unsafe updateUrl scheme.',
    };
  }
  if (
    obj.data.config &&
    obj.data.config.dockerHost !== undefined &&
    obj.data.config.dockerHost !== '' &&
    (typeof obj.data.config.dockerHost !== 'string' ||
      !isValidDockerHost(obj.data.config.dockerHost))
  ) {
    return {
      ok: false,
      error: 'Backup config contains an invalid dockerHost.',
    };
  }
  for (const key of ['apps', 'appCategories', 'categories', 'bookmarks']) {
    if (obj.data[key] !== undefined && !Array.isArray(obj.data[key])) {
      return { ok: false, error: `Backup field "${key}" must be a list.` };
    }
  }
  for (const key of ['apps', 'bookmarks']) {
    for (const item of obj.data[key] || []) {
      if (
        item &&
        (isDangerousUrl(item.url) ||
          isDangerousUrl(item.icon) ||
          (key === 'apps' && isDangerousUrl(item.statusCheckUrl)))
      ) {
        return {
          ok: false,
          error: `Backup contains an item in "${key}" with an unsafe URL scheme.`,
        };
      }
    }
  }
  if (obj.data.themes !== undefined) {
    if (!Array.isArray(obj.data.themes)) {
      return { ok: false, error: 'Backup field "themes" must be a list.' };
    }
    for (const theme of obj.data.themes) {
      if (!isValidThemeEntry(theme)) {
        return {
          ok: false,
          error: 'Backup contains an invalid theme entry.',
        };
      }
    }
  }
  if (obj.data.queries !== undefined && !Array.isArray(obj.data.queries)) {
    return { ok: false, error: 'Backup field "queries" must be a list.' };
  }
  for (const query of obj.data.queries || []) {
    if (query && isDangerousUrl(query.template)) {
      return {
        ok: false,
        error: 'Backup contains a custom search query with an unsafe URL scheme.',
      };
    }
  }
  return { ok: true };
};

module.exports = { SCHEMA_VERSION, validateBackup };
