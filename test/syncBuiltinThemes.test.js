'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const builtinFile = require('../utils/init/themes.json');
const initialFiles = require('../utils/init/initialFiles.json');
const {
  mergeBuiltinThemes,
  syncBuiltinThemes,
} = require('../utils/init/syncBuiltinThemes');
const themesStore = require('../utils/themesStore');
const createFile = require('../utils/init/createFile');
const normalizeTheme = require('../utils/init/normalizeTheme');
const loadConfig = require('../utils/loadConfig');

const MIDNIGHT_NAMES = [
  'ignis-midnight',
  'midnight-arctic',
  'midnight-jade',
  'midnight-emerald',
  'midnight-amber',
  'midnight-ember',
  'midnight-crimson',
  'midnight-amethyst',
  'midnight-nord',
  'midnight-obsidian',
];

const hexToLuminance = (hex) => {
  const clean = hex.replace('#', '');
  const rgb = [0, 2, 4].map((i) => {
    const v = parseInt(clean.slice(i, i + 2), 16) / 255;
    return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2];
};

const contrastRatio = (hexA, hexB) => {
  const l1 = hexToLuminance(hexA);
  const l2 = hexToLuminance(hexB);
  const bright = Math.max(l1, l2);
  const dark = Math.min(l1, l2);
  return (bright + 0.05) / (dark + 0.05);
};

test('themes.json has 10 Midnight themes at top, fnx-catalog alias, and 16 classic themes', () => {
  const { themes } = builtinFile;
  assert.equal(themes.length, 27);
  assert.deepEqual(
    themes.slice(0, 10).map((t) => t.name),
    MIDNIGHT_NAMES
  );
  assert.equal(themes[10].name, 'fnx-catalog');
  for (const theme of themes) {
    assert.equal(theme.isCustom, false);
  }
  for (const theme of themes.slice(0, 10)) {
    const primaryContrast = contrastRatio(
      theme.colors.primary,
      theme.colors.background
    );
    const accentContrast = contrastRatio(
      theme.colors.accent,
      theme.colors.background
    );
    assert.ok(
      primaryContrast >= 6.3,
      `${theme.name} primary contrast ${primaryContrast.toFixed(2)} < 6.30`
    );
    assert.ok(
      accentContrast >= 6.3,
      `${theme.name} accent contrast ${accentContrast.toFixed(2)} < 6.30`
    );
  }
});

test('initialFiles.json does not duplicate themes.json', () => {
  assert.equal(
    initialFiles.files.some((f) => f.name === 'themes.json'),
    false
  );
});

test('mergeBuiltinThemes preserves custom themes without overwriting or duplicating colliding names', () => {
  const userCatalog = {
    name: 'fnx-catalog',
    colors: { background: '#000000', primary: '#FFFFFF', accent: '#FF0000' },
    isCustom: true,
  };
  const userOther = {
    name: 'my-custom',
    colors: { background: '#111111', primary: '#EEEEEE', accent: '#00FF00' },
    isCustom: true,
  };
  const staleBuiltin = {
    name: 'ignis-midnight',
    colors: { background: '#000000', primary: '#111111', accent: '#222222' },
    isCustom: false,
  };
  const legacyBuiltin = {
    name: 'legacy-non-custom',
    colors: { background: '#121212', primary: '#FAFAFA', accent: '#33AAFF' },
    isCustom: false,
  };

  const merged = mergeBuiltinThemes(
    [staleBuiltin, userCatalog, legacyBuiltin, userOther],
    builtinFile.themes
  );

  // Colliding custom fnx-catalog must appear exactly once, untouched, in custom order.
  const catalogMatches = merged.filter((t) => t.name === 'fnx-catalog');
  assert.equal(catalogMatches.length, 1);
  assert.deepEqual(catalogMatches[0], userCatalog);

  // Built-in palette is refreshed and placed first in canonical order.
  assert.equal(merged[0].name, 'ignis-midnight');
  assert.deepEqual(merged[0].colors, builtinFile.themes[0].colors);
  assert.equal(merged[0].isCustom, false);

  // Legacy non-custom theme is preserved before custom themes.
  const legacyIdx = merged.findIndex((t) => t.name === 'legacy-non-custom');
  const firstCustomIdx = merged.findIndex((t) => t.isCustom === true);
  assert.ok(legacyIdx > -1 && legacyIdx < firstCustomIdx);

  // Custom themes remain at the end in their original relative order.
  assert.deepEqual(
    merged.filter((t) => t.isCustom === true),
    [userCatalog, userOther]
  );

  // Merging a second time is strictly idempotent.
  const mergedAgain = mergeBuiltinThemes(merged, builtinFile.themes);
  assert.deepEqual(mergedAgain, merged);
});

test('syncBuiltinThemes creates missing file, skips rewrite when unchanged, and clears cache', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ignis-themes-sync-'));
  const dataPath = path.join(dir, 'themes.json');
  try {
    themesStore.setCache([{ name: 'stale-cache', colors: {}, isCustom: false }]);
    const first = await syncBuiltinThemes({ dataPath });
    assert.equal(first.written, true);
    assert.equal(first.themes.length, 27);
    assert.ok(fs.existsSync(dataPath));

    const stat1 = fs.statSync(dataPath);
    const second = await syncBuiltinThemes({ dataPath });
    assert.equal(second.written, false);
    const stat2 = fs.statSync(dataPath);
    assert.equal(stat2.mtimeMs, stat1.mtimeMs);

    // Simulate an existing install with a custom fnx-catalog and outdated built-ins.
    const customFnx = {
      name: 'fnx-catalog',
      colors: { background: '#010203', primary: '#F1F2F3', accent: '#123456' },
      isCustom: true,
    };
    fs.writeFileSync(
      dataPath,
      JSON.stringify({
        themes: [
          {
            name: 'tron',
            colors: { background: '#000', primary: '#fff', accent: '#0ff' },
            isCustom: false,
          },
          customFnx,
        ],
      })
    );

    const upgraded = await syncBuiltinThemes({ dataPath });
    assert.equal(upgraded.written, true);
    const onDisk = JSON.parse(fs.readFileSync(dataPath, 'utf8')).themes;
    assert.equal(onDisk.filter((t) => t.name === 'fnx-catalog').length, 1);
    assert.deepEqual(
      onDisk.find((t) => t.name === 'fnx-catalog'),
      customFnx
    );
    assert.equal(onDisk[0].name, 'ignis-midnight');
    assert.equal(onDisk[9].name, 'midnight-obsidian');
  } finally {
    themesStore.clearCache();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('createFile skips copyFileSync when srcPath and destPath resolve to the same path', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ignis-createfile-'));
  const relDir = path.relative(path.join(__dirname, '../utils/init'), dir);
  const filePath = path.join(dir, 'same.json');
  fs.writeFileSync(filePath, '{"queries":[]}');
  const copySpy = t.mock.method(fs, 'copyFileSync');
  try {
    await createFile({
      name: 'same.json',
      msg: { found: 'found', created: 'created' },
      paths: { src: relDir, dest: relDir },
      template: { queries: [] },
      isJSON: true,
    });
    assert.equal(copySpy.mock.callCount(), 0);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('normalizeTheme short-circuits PAB strings and writes 0600 + clears cache when normalizing', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ignis-normtheme-'));
  const origCwd = process.cwd();
  try {
    fs.mkdirSync(path.join(dir, 'data'), { recursive: true });
    process.chdir(dir);

    // Already normalized PAB string: must not rewrite file.
    const cfgPath = path.join(dir, 'data', 'config.json');
    fs.writeFileSync(
      cfgPath,
      JSON.stringify({ defaultTheme: '#E6EDF7;#60A5FA;#0B1020' }),
      { mode: 0o644 }
    );
    const beforeStat = fs.statSync(cfgPath);
    await normalizeTheme();
    assert.equal(fs.statSync(cfgPath).mode & 0o777, beforeStat.mode & 0o777);

    // Theme name string: normalizes to PAB, enforces 0600, clears loadConfig cache.
    fs.writeFileSync(
      cfgPath,
      JSON.stringify({ defaultTheme: 'midnight-arctic' }),
      { mode: 0o644 }
    );
    loadConfig.setCache({ defaultTheme: 'stale-cache' });
    await normalizeTheme();

    const stat = fs.statSync(cfgPath);
    assert.equal(stat.mode & 0o777, 0o600);
    const written = JSON.parse(fs.readFileSync(cfgPath, 'utf8'));
    assert.equal(written.defaultTheme, '#E5F3F9;#38BDF8;#08151D');

    const fresh = await loadConfig();
    assert.equal(fresh.defaultTheme, '#E5F3F9;#38BDF8;#08151D');
  } finally {
    process.chdir(origCwd);
    loadConfig.clearCache();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
