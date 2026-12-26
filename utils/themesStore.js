const path = require('path');
const { mkdir, readFile, writeFile } = require('fs/promises');

const DEFAULT_THEMES_PATH = 'data/themes.json';

const COLOR_RE = /^(#[0-9a-fA-F]{3,8}|(?:rgb|hsl)a?\([0-9.,%\s/+-]+\)|[a-zA-Z]{1,32})$/;
const INVALID_NAME_RE = /[\/\\\x00-\x1f\x7f]/;
const MAX_THEME_NAME_LENGTH = 64;

const isValidColor = (c) => typeof c === 'string' && COLOR_RE.test(c.trim());

const isValidThemeName = (name) => {
  if (typeof name !== 'string') return false;
  const trimmed = name.trim();
  return (
    trimmed.length > 0 &&
    trimmed.length <= MAX_THEME_NAME_LENGTH &&
    !INVALID_NAME_RE.test(trimmed)
  );
};

const isValidThemeEntry = (entry) => {
  if (!entry || typeof entry !== 'object' || Array.isArray(entry)) return false;
  if (!isValidThemeName(entry.name)) return false;
  const { colors } = entry;
  if (!colors || typeof colors !== 'object' || Array.isArray(colors)) return false;
  return (
    isValidColor(colors.primary) &&
    isValidColor(colors.accent) &&
    isValidColor(colors.background)
  );
};

const isValidDefaultTheme = (value) => {
  if (typeof value !== 'string') return false;
  const trimmed = value.trim();
  if (!trimmed) return false;
  if (trimmed.includes(';')) {
    const parts = trimmed.split(';');
    return parts.length === 3 && parts.every((part) => isValidColor(part));
  }
  return isValidThemeName(trimmed);
};

const cloneThemes = (themes) =>
  themes.map((t) => ({
    ...t,
    colors: t && t.colors ? { ...t.colors } : t && t.colors,
  }));

let cachedThemes = null;

const readThemes = async (filePath = DEFAULT_THEMES_PATH) => {
  const isDefault = filePath === DEFAULT_THEMES_PATH;
  if (isDefault && cachedThemes !== null) {
    return cloneThemes(cachedThemes);
  }

  let parsed;
  try {
    const raw = await readFile(filePath, 'utf8');
    parsed = JSON.parse(raw);
  } catch (err) {
    if (err && err.code === 'ENOENT') {
      return [];
    }
    throw err;
  }

  const themes = Array.isArray(parsed && parsed.themes) ? parsed.themes : [];
  if (isDefault) {
    cachedThemes = cloneThemes(themes);
  }
  return cloneThemes(themes);
};

const writeThemes = async (themes, filePath = DEFAULT_THEMES_PATH) => {
  const list = Array.isArray(themes) ? themes : [];
  await mkdir(path.dirname(filePath), { recursive: true });
  await writeFile(filePath, JSON.stringify({ themes: list }));
  if (filePath === DEFAULT_THEMES_PATH) {
    cachedThemes = cloneThemes(list);
  }
};

const setCache = (themes) => {
  cachedThemes = Array.isArray(themes) ? cloneThemes(themes) : null;
};

const clearCache = () => {
  cachedThemes = null;
};

module.exports = {
  DEFAULT_THEMES_PATH,
  COLOR_RE,
  MAX_THEME_NAME_LENGTH,
  isValidColor,
  isValidThemeName,
  isValidThemeEntry,
  isValidDefaultTheme,
  readThemes,
  writeThemes,
  setCache,
  clearCache,
};
