const initConfig = require('./initConfig');
const initFiles = require('./initFiles');
const normalizeTheme = require('./normalizeTheme');
const { syncBuiltinThemes } = require('./syncBuiltinThemes');

const initApp = async () => {
  await initFiles();
  await syncBuiltinThemes();
  await initConfig();
  await normalizeTheme();
};

module.exports = initApp;
