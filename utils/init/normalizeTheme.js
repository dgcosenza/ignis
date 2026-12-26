const fs = require('fs');
const path = require('path');
const { readFile, writeFile } = require('fs/promises');
const loadConfig = require('../loadConfig');

const normalizeTheme = async () => {
  // open main config file
  const configFile = await readFile('data/config.json', 'utf8');
  const config = JSON.parse(configFile);

  if (
    typeof config.defaultTheme !== 'string' ||
    config.defaultTheme.includes(';')
  ) {
    return;
  }

  // open default themes file
  const themesFile = await readFile(path.join(__dirname, 'themes.json'), 'utf8');
  const { themes } = JSON.parse(themesFile);

  // find theme
  const theme = themes.find((t) => t.name === config.defaultTheme);

  if (theme) {
    // save theme in new format
    // PAB - primary;accent;background
    const { primary: p, accent: a, background: b } = theme.colors;
    const normalizedTheme = `${p};${a};${b}`;

    await writeFile(
      'data/config.json',
      JSON.stringify({ ...config, defaultTheme: normalizedTheme }),
      { mode: 0o600 }
    );
    fs.chmodSync('data/config.json', 0o600);
    loadConfig.clearCache();
  }
};

module.exports = normalizeTheme;
