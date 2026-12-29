const { isDangerousUrl } = require('../urlSafety');
const { isValidThemeEntry, isValidDefaultTheme } = require('../themesStore');
const { isValidDockerHost } = require('../../controllers/apps/docker/useDocker');

const SCHEMA_VERSION = 1;
const MAX_BACKUP_DEPTH = 12;
const MAX_CUSTOM_CSS_BYTES = 256 * 1024;
const COLLECTION_LIMITS = {
  apps: 5000,
  bookmarks: 5000,
  appCategories: 1000,
  categories: 1000,
  themes: 500,
  queries: 500,
};
const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

const isPlainObject = (val) =>
  val !== null && typeof val === 'object' && !Array.isArray(val);

const checkTreeSafety = (root) => {
  const stack = [{ value: root, depth: 0 }];
  while (stack.length > 0) {
    const { value, depth } = stack.pop();
    if (depth > MAX_BACKUP_DEPTH) {
      return { ok: false, error: 'Backup structure exceeds maximum nesting depth.' };
    }
    if (value === null || typeof value !== 'object') continue;
    if (Array.isArray(value)) {
      for (let i = 0; i < value.length; i += 1) {
        const el = value[i];
        if (el !== null && typeof el === 'object') {
          stack.push({ value: el, depth: depth + 1 });
        }
      }
      continue;
    }
    for (const key of Object.keys(value)) {
      if (FORBIDDEN_KEYS.has(key)) {
        return { ok: false, error: `Backup contains forbidden property "${key}".` };
      }
      const child = value[key];
      if (child !== null && typeof child === 'object') {
        stack.push({ value: child, depth: depth + 1 });
      }
    }
  }
  return { ok: true };
};

// Validate a parsed backup envelope. Pure - no I/O. Returns { ok: true } or
// { ok: false, error }.
const validateBackup = (obj) => {
  if (!isPlainObject(obj)) {
    return { ok: false, error: 'Not a valid Ignis/Flame backup file.' };
  }
  const treeCheck = checkTreeSafety(obj);
  if (!treeCheck.ok) {
    return treeCheck;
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
  if (!isPlainObject(obj.data)) {
    return { ok: false, error: 'Backup is missing its data section.' };
  }
  if (obj.data.config !== undefined && !isPlainObject(obj.data.config)) {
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
  if (
    obj.data.config &&
    obj.data.config.defaultTheme !== undefined &&
    obj.data.config.defaultTheme !== '' &&
    !isValidDefaultTheme(obj.data.config.defaultTheme)
  ) {
    return {
      ok: false,
      error: 'Backup config contains an invalid defaultTheme.',
    };
  }
  if (obj.data.customCss !== undefined) {
    if (typeof obj.data.customCss !== 'string') {
      return { ok: false, error: 'Backup field "customCss" must be a string.' };
    }
    if (Buffer.byteLength(obj.data.customCss, 'utf8') > MAX_CUSTOM_CSS_BYTES) {
      return {
        ok: false,
        error: 'Backup field "customCss" exceeds the maximum allowed size.',
      };
    }
  }
  for (const key of ['apps', 'appCategories', 'categories', 'bookmarks']) {
    if (obj.data[key] !== undefined) {
      if (!Array.isArray(obj.data[key])) {
        return { ok: false, error: `Backup field "${key}" must be a list.` };
      }
      if (obj.data[key].length > COLLECTION_LIMITS[key]) {
        return {
          ok: false,
          error: `Backup field "${key}" exceeds the maximum allowed count.`,
        };
      }
      for (const item of obj.data[key]) {
        if (!isPlainObject(item)) {
          return {
            ok: false,
            error: `Backup field "${key}" contains a malformed entry.`,
          };
        }
      }
    }
  }
  for (const key of ['apps', 'bookmarks']) {
    for (const item of obj.data[key] || []) {
      if (
        isDangerousUrl(item.url) ||
        isDangerousUrl(item.icon) ||
        (key === 'apps' && isDangerousUrl(item.statusCheckUrl))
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
    if (obj.data.themes.length > COLLECTION_LIMITS.themes) {
      return {
        ok: false,
        error: 'Backup field "themes" exceeds the maximum allowed count.',
      };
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
  if (obj.data.queries !== undefined) {
    if (!Array.isArray(obj.data.queries)) {
      return { ok: false, error: 'Backup field "queries" must be a list.' };
    }
    if (obj.data.queries.length > COLLECTION_LIMITS.queries) {
      return {
        ok: false,
        error: 'Backup field "queries" exceeds the maximum allowed count.',
      };
    }
    for (const query of obj.data.queries) {
      if (
        !isPlainObject(query) ||
        typeof query.name !== 'string' ||
        (typeof query.prefix !== 'string' && typeof query.prefix !== 'number') ||
        typeof query.template !== 'string'
      ) {
        return {
          ok: false,
          error: 'Backup contains an invalid custom search query entry.',
        };
      }
      if (isDangerousUrl(query.template)) {
        return {
          ok: false,
          error: 'Backup contains a custom search query with an unsafe URL scheme.',
        };
      }
    }
  }
  return { ok: true };
};

module.exports = {
  SCHEMA_VERSION,
  MAX_BACKUP_DEPTH,
  MAX_CUSTOM_CSS_BYTES,
  COLLECTION_LIMITS,
  validateBackup,
};
