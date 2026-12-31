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

const normalizeEmail = (raw) => {
  if (typeof raw !== 'string') return '';
  return raw.trim().toLowerCase();
};

// Bounded linear-time email validation (no nested quantifiers / ReDoS risk).
const isValidEmail = (raw) => {
  const email = normalizeEmail(raw);
  if (!email || email.length > 254) return false;
  if (/\s/.test(email)) return false;
  const atIdx = email.indexOf('@');
  if (atIdx <= 0 || atIdx !== email.lastIndexOf('@')) return false;
  const local = email.slice(0, atIdx);
  const domain = email.slice(atIdx + 1);
  if (local.length > 64 || domain.length < 3 || domain.length > 253) {
    return false;
  }
  if (!domain.includes('.') || domain.startsWith('.') || domain.endsWith('.')) {
    return false;
  }
  return !domain.includes('..');
};

const getConfiguredEmailEnv = (env = process.env) => {
  if (!env) return '';
  const candidates = [env.LOGIN_EMAIL, env.IGNIS_EMAIL];
  for (const raw of candidates) {
    const normalized = normalizeEmail(raw);
    if (normalized && isValidEmail(normalized)) {
      return normalized;
    }
  }
  return '';
};

const UI_SESSION_DURATIONS = ['1d', '7d', '14d', '30d'];
const DEFAULT_LOGIN_DURATION = '7d';

module.exports = {
  parseEnvBoolean,
  getRequireLoginEnv,
  isRequireLoginLocked,
  resolveRequireLogin,
  getConfiguredUsername,
  isUsernameRequired,
  normalizeEmail,
  isValidEmail,
  getConfiguredEmailEnv,
  UI_SESSION_DURATIONS,
  DEFAULT_LOGIN_DURATION,
};
