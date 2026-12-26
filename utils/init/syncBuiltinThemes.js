const path = require('path');
const { mkdir, readFile, writeFile } = require('fs/promises');
const themesStore = require('../themesStore');

// Merge built-in themes with existing themes idempotently:
// - User custom themes (isCustom === true) are preserved untouched in original
//   order and never overwritten or duplicated by a same-named built-in theme.
// - Non-conflicting built-in themes are placed first in canonical order from
//   utils/init/themes.json (updating built-in palettes on upgrade).
// - Any legacy non-custom themes not in builtinThemes are preserved in place
//   between built-in themes and custom themes.
const mergeBuiltinThemes = (existingThemes, builtinThemes) => {
  const existing = Array.isArray(existingThemes) ? existingThemes : [];
  const builtins = Array.isArray(builtinThemes) ? builtinThemes : [];

  const customThemes = existing.filter(
    (t) => t && typeof t === 'object' && t.isCustom === true
  );
  const customNames = new Set(customThemes.map((t) => t.name));

  const builtinNames = new Set();
  const mergedBuiltins = [];

  for (const theme of builtins) {
    if (!theme || typeof theme !== 'object' || typeof theme.name !== 'string') {
      continue;
    }
    if (builtinNames.has(theme.name)) continue;
    builtinNames.add(theme.name);
    if (customNames.has(theme.name)) continue;
    mergedBuiltins.push({
      name: theme.name,
      colors: { ...theme.colors },
      isCustom: false,
    });
  }

  const seenLegacy = new Set();
  const legacyNonCustom = [];
  for (const theme of existing) {
    if (!theme || typeof theme !== 'object' || theme.isCustom === true) {
      continue;
    }
    if (typeof theme.name !== 'string') continue;
    if (
      builtinNames.has(theme.name) ||
      customNames.has(theme.name) ||
      seenLegacy.has(theme.name)
    ) {
      continue;
    }
    seenLegacy.add(theme.name);
    legacyNonCustom.push({
      ...theme,
      colors: theme.colors ? { ...theme.colors } : theme.colors,
    });
  }

  return [...mergedBuiltins, ...legacyNonCustom, ...customThemes];
};

const syncBuiltinThemes = async ({
  dataPath = 'data/themes.json',
  builtinPath = path.join(__dirname, 'themes.json'),
} = {}) => {
  const builtinRaw = await readFile(builtinPath, 'utf8');
  const builtinParsed = JSON.parse(builtinRaw);
  const builtinThemes = Array.isArray(builtinParsed && builtinParsed.themes)
    ? builtinParsed.themes
    : [];

  let existing = null;
  try {
    const raw = await readFile(dataPath, 'utf8');
    const parsed = JSON.parse(raw);
    existing = Array.isArray(parsed && parsed.themes) ? parsed.themes : [];
  } catch (err) {
    if (!err || err.code !== 'ENOENT') {
      throw err;
    }
  }

  const merged = mergeBuiltinThemes(existing || [], builtinThemes);
  const changed =
    existing === null || JSON.stringify(merged) !== JSON.stringify(existing);

  if (changed) {
    await mkdir(path.dirname(dataPath), { recursive: true });
    await writeFile(dataPath, JSON.stringify({ themes: merged }));
    themesStore.clearCache();
  }

  return { written: changed, themes: merged };
};

module.exports = {
  mergeBuiltinThemes,
  syncBuiltinThemes,
};
