'use strict';

const parseEnvBoolean = (raw) => {
  if (raw === undefined || raw === null) return null;
  const trimmed = String(raw).trim().toLowerCase();
  if (!trimmed) return null;
  if (trimmed === 'true' || trimmed === '1') return true;
  if (trimmed === 'false' || trimmed === '0') return false;
  return null;
};

const getRequireLoginEnv = (env = process.env) =>
  parseEnvBoolean(env && env.REQUIRE_LOGIN);

const isRequireLoginLocked = (env = process.env) =>
  getRequireLoginEnv(env) !== null;

const resolveRequireLogin = (config, env = process.env) => {
  const envValue = getRequireLoginEnv(env);
  if (envValue !== null) return envValue;
  return Boolean(config && config.requireLogin === true);
};

const getConfiguredUsername = (env = process.env) => {
  if (!env || typeof env.USERNAME !== 'string') return '';
  return env.USERNAME.trim();
};

const isUsernameRequired = (env = process.env) =>
  getConfiguredUsername(env).length > 0;

module.exports = {
  parseEnvBoolean,
  getRequireLoginEnv,
  isRequireLoginLocked,
  resolveRequireLogin,
  getConfiguredUsername,
  isUsernameRequired,
};
