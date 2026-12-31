'use strict';

const asyncWrapper = require('../../middleware/asyncWrapper');
const loadConfig = require('../../utils/loadConfig');
const themesStore = require('../../utils/themesStore');
const builtinThemesData = require('../../utils/init/themes.json');
const {
  isRequireLoginLocked,
  resolveRequireLogin,
  isUsernameRequired,
  resolveAuthTitle,
  resolveAuthSubtitle,
} = require('../../utils/authConfig');
const {
  getEffectiveEmail,
  getMfaPending,
  listPasskeys,
} = require('../../utils/authSecurityStore');

const DEFAULT_THEME = {
  name: 'ignis-midnight',
  colors: {
    background: '#0B1020',
    primary: '#E6EDF7',
    accent: '#60A5FA',
  },
};

const normalizeColorKey = (colors) =>
  `${String(colors.primary || '').trim().toLowerCase()};${String(
    colors.accent || ''
  )
    .trim()
    .toLowerCase()};${String(colors.background || '').trim().toLowerCase()}`;

const resolveDisplayTheme = async (defaultTheme) => {
  const raw = typeof defaultTheme === 'string' ? defaultTheme.trim() : '';
  if (!raw) return DEFAULT_THEME;

  let allThemes = [];
  try {
    allThemes = await themesStore.readThemes();
  } catch {
    allThemes = [];
  }
  const builtins = Array.isArray(builtinThemesData && builtinThemesData.themes)
    ? builtinThemesData.themes
    : [];
  const catalog = allThemes.length > 0 ? allThemes : builtins;

  if (raw.includes(';')) {
    const parts = raw.split(';').map((p) => p.trim());
    if (parts.length === 3 && parts.every((p) => themesStore.isValidColor(p))) {
      const colors = {
        primary: parts[0],
        accent: parts[1],
        background: parts[2],
      };
      const key = normalizeColorKey(colors);
      const matched = catalog.find(
        (t) => t && t.colors && normalizeColorKey(t.colors) === key
      );
      return {
        name: matched ? matched.name : 'custom',
        colors,
      };
    }
    return DEFAULT_THEME;
  }

  const byName =
    catalog.find(
      (t) =>
        t &&
        typeof t.name === 'string' &&
        t.name.toLowerCase() === raw.toLowerCase()
    ) ||
    builtins.find(
      (t) =>
        t &&
        typeof t.name === 'string' &&
        t.name.toLowerCase() === raw.toLowerCase()
    );

  if (byName && byName.colors) {
    return {
      name: byName.name,
      colors: {
        background: byName.colors.background,
        primary: byName.colors.primary,
        accent: byName.colors.accent,
      },
    };
  }

  return DEFAULT_THEME;
};

// @desc      Bootstrap auth session state and non-sensitive display metadata
// @route     GET /api/auth/session
// @access    Public (always returns HTTP 200 to prevent console 401 noise)
const session = asyncWrapper(async (req, res) => {
  let config = {};
  try {
    config = await loadConfig();
  } catch {
    config = {};
  }

  const requireLogin = resolveRequireLogin(config);
  const requireLoginLocked = isRequireLoginLocked();
  const usernameRequired = isUsernameRequired();
  let effectiveEmail = '';
  try {
    effectiveEmail = await getEffectiveEmail();
  } catch {
    effectiveEmail = '';
  }
  const identifierRequired = usernameRequired || effectiveEmail.length > 0;

  const customTitle = resolveAuthTitle(config);
  const authTitle = customTitle;
  const authSubtitle = resolveAuthSubtitle();
  const theme = await resolveDisplayTheme(config.defaultTheme);

  const authenticated = req.isAuthenticated === true;
  const expiresAt =
    authenticated &&
    req.authPayload &&
    typeof req.authPayload.exp === 'number'
      ? req.authPayload.exp
      : null;

  let mfaPending = false;
  let mfaPasskeyCount = 0;
  if (!authenticated && req.isMfaPending && req.mfaAuthPayload?.jti) {
    try {
      const pendingRec = await getMfaPending(req.mfaAuthPayload.jti);
      if (pendingRec) {
        mfaPending = true;
        const passkeys = await listPasskeys();
        mfaPasskeyCount = passkeys.length;
      }
    } catch {
      mfaPending = false;
    }
  }

  res.setHeader('Cache-Control', 'no-store');
  res.status(200).json({
    success: true,
    data: {
      authenticated,
      requireLogin,
      requireLoginLocked,
      usernameRequired,
      identifierRequired,
      mfaPending,
      ...(mfaPending ? { mfaPasskeyCount } : {}),
      expiresAt,
      customTitle,
      authTitle,
      authSubtitle,
      theme,
    },
  });
});

session.resolveDisplayTheme = resolveDisplayTheme;
session.DEFAULT_THEME = DEFAULT_THEME;

module.exports = session;
