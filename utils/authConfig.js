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
const DEFAULT_AUTH_TITLE = 'Ignis';
const DEFAULT_AUTH_SUBTITLE = 'Self-Hosted Startpage';
const MAX_BRANDING_TITLE_LEN = 100;
const MAX_BRANDING_SUBTITLE_LEN = 160;

const sanitizeBrandingText = (raw, maxLen) => {
  if (typeof raw !== 'string') return '';
  // Strip ASCII control characters and collapse surrounding whitespace safely.
  const cleaned = raw.replace(/[\u0000-\u001F\u007F]+/g, ' ').trim();
  if (!cleaned) return '';
  return cleaned.slice(0, maxLen);
};

const getConfiguredAuthTitle = (env = process.env) => {
  if (!env) return '';
  return (
    sanitizeBrandingText(env.AUTH_TITLE, MAX_BRANDING_TITLE_LEN) ||
    sanitizeBrandingText(env.LOGIN_TITLE, MAX_BRANDING_TITLE_LEN)
  );
};

const getConfiguredAuthSubtitle = (env = process.env) => {
  if (!env) return '';
  return (
    sanitizeBrandingText(env.AUTH_SUBTITLE, MAX_BRANDING_SUBTITLE_LEN) ||
    sanitizeBrandingText(env.LOGIN_SUBTITLE, MAX_BRANDING_SUBTITLE_LEN)
  );
};

const resolveAuthTitle = (config, env = process.env) => {
  const fromEnv = getConfiguredAuthTitle(env);
  if (fromEnv) return fromEnv;
  const fromConfig = sanitizeBrandingText(
    config && config.customTitle,
    MAX_BRANDING_TITLE_LEN
  );
  return fromConfig || DEFAULT_AUTH_TITLE;
};

const resolveAuthSubtitle = (env = process.env) => {
  const fromEnv = getConfiguredAuthSubtitle(env);
  return fromEnv || DEFAULT_AUTH_SUBTITLE;
};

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
  getConfiguredAuthTitle,
  getConfiguredAuthSubtitle,
  resolveAuthTitle,
  resolveAuthSubtitle,
  DEFAULT_AUTH_TITLE,
  DEFAULT_AUTH_SUBTITLE,
  UI_SESSION_DURATIONS,
  DEFAULT_LOGIN_DURATION,
};
