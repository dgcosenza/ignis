import type { ThemeColors } from '../interfaces';

export interface DerivedThemeTokens {
  isDark: boolean;
  surface: string;
  surface2: string;
  border: string;
  borderHover: string;
  muted: string;
  infoFg: string;
  onAccent: string;
  accentSoft: string;
  accentGlow: string;
  shadow: string;
  okFg: string;
  failFg: string;
  statusOnlineFg: string;
  statusOnlineBg: string;
  statusOfflineFg: string;
  statusOfflineBg: string;
  statusCheckingFg: string;
  statusCheckingBg: string;
}

type RGB = [number, number, number];
type HSL = [number, number, number];

export const DEFAULT_MIDNIGHT_COLORS: ThemeColors = {
  background: '#0B1020',
  primary: '#E6EDF7',
  accent: '#60A5FA',
};

export const MIDNIGHT_THEME_PALETTES: Record<string, ThemeColors> = {
  'ignis-midnight': {
    background: '#0B1020',
    primary: '#E6EDF7',
    accent: '#60A5FA',
  },
  'fnx-catalog': {
    background: '#0B1020',
    primary: '#E6EDF7',
    accent: '#60A5FA',
  },
  'midnight-arctic': {
    background: '#08151D',
    primary: '#E5F3F9',
    accent: '#38BDF8',
  },
  'midnight-jade': {
    background: '#081617',
    primary: '#E4F4F4',
    accent: '#2DD4BF',
  },
  'midnight-emerald': {
    background: '#071612',
    primary: '#E4F5EE',
    accent: '#34D399',
  },
  'midnight-amber': {
    background: '#171208',
    primary: '#F6F0E2',
    accent: '#FBBF24',
  },
  'midnight-ember': {
    background: '#1A0E0B',
    primary: '#F7ECE6',
    accent: '#FB923C',
  },
  'midnight-crimson': {
    background: '#1B0B12',
    primary: '#F8E9EE',
    accent: '#FB7185',
  },
  'midnight-amethyst': {
    background: '#130C21',
    primary: '#EFEAF9',
    accent: '#C084FC',
  },
  'midnight-nord': {
    background: '#141A24',
    primary: '#ECEFF4',
    accent: '#88C0D0',
  },
  'midnight-obsidian': {
    background: '#101216',
    primary: '#ECEFF4',
    accent: '#A1B0C8',
  },
};

const DISPLAY_NAMES: Record<string, string> = {
  'ignis-midnight': 'Midnight Sapphire',
  'fnx-catalog': 'Midnight Sapphire',
  'midnight-arctic': 'Midnight Arctic',
  'midnight-jade': 'Midnight Jade',
  'midnight-emerald': 'Midnight Emerald',
  'midnight-amber': 'Midnight Amber',
  'midnight-ember': 'Midnight Ember',
  'midnight-crimson': 'Midnight Crimson',
  'midnight-amethyst': 'Midnight Amethyst',
  'midnight-nord': 'Midnight Nord',
  'midnight-obsidian': 'Midnight Obsidian',
  onedark: 'One Dark',
  blackboard: 'Blackboard',
  gazette: 'Gazette',
  espresso: 'Espresso',
  cab: 'Cab',
  cloud: 'Cloud',
  lime: 'Lime',
  white: 'White',
  tron: 'Tron',
  blues: 'Blues',
  passion: 'Passion',
  chalk: 'Chalk',
  paper: 'Paper',
  neon: 'Neon',
  pumpkin: 'Pumpkin',
  mint: 'Mint',
};

const clamp = (value: number, min: number, max: number): number =>
  Math.min(max, Math.max(min, value));

const parseColorToRgb = (input: string | undefined, fallback: RGB): RGB => {
  if (!input) return fallback;
  const trimmed = input.trim();

  if (trimmed.startsWith('#')) {
    const raw = trimmed.slice(1);
    if (/^[0-9a-fA-F]{3}$/.test(raw)) {
      return [
        parseInt(raw[0] + raw[0], 16),
        parseInt(raw[1] + raw[1], 16),
        parseInt(raw[2] + raw[2], 16),
      ];
    }
    if (/^[0-9a-fA-F]{6}$/.test(raw) || /^[0-9a-fA-F]{8}$/.test(raw)) {
      return [
        parseInt(raw.slice(0, 2), 16),
        parseInt(raw.slice(2, 4), 16),
        parseInt(raw.slice(4, 6), 16),
      ];
    }
  }

  const rgbMatch = trimmed.match(
    /^rgba?\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})/i
  );
  if (rgbMatch) {
    return [
      clamp(Number(rgbMatch[1]), 0, 255),
      clamp(Number(rgbMatch[2]), 0, 255),
      clamp(Number(rgbMatch[3]), 0, 255),
    ];
  }

  return fallback;
};

const rgbToHex = ([r, g, b]: RGB): string => {
  const toByte = (v: number) =>
    Math.round(clamp(v, 0, 255))
      .toString(16)
      .padStart(2, '0')
      .toUpperCase();
  return `#${toByte(r)}${toByte(g)}${toByte(b)}`;
};

const rgbToHsl = ([r, g, b]: RGB): HSL => {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const l = (max + min) / 2;

  if (max === min) {
    return [0, 0, l * 100];
  }

  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h = 0;

  if (max === rn) {
    h = (gn - bn) / d + (gn < bn ? 6 : 0);
  } else if (max === gn) {
    h = (bn - rn) / d + 2;
  } else {
    h = (rn - gn) / d + 4;
  }

  return [(h / 6) * 360, s * 100, l * 100];
};

const hslToRgb = (h: number, s: number, l: number): RGB => {
  const hn = (((h % 360) + 360) % 360) / 360;
  const sn = clamp(s, 0, 100) / 100;
  const ln = clamp(l, 0, 100) / 100;

  if (sn === 0) {
    const gray = Math.round(ln * 255);
    return [gray, gray, gray];
  }

  const q = ln < 0.5 ? ln * (1 + sn) : ln + sn - ln * sn;
  const p = 2 * ln - q;
  const hueToChannel = (t: number): number => {
    let tt = t;
    if (tt < 0) tt += 1;
    if (tt > 1) tt -= 1;
    if (tt < 1 / 6) return p + (q - p) * 6 * tt;
    if (tt < 1 / 2) return q;
    if (tt < 2 / 3) return p + (q - p) * (2 / 3 - tt) * 6;
    return p;
  };

  return [
    Math.round(hueToChannel(hn + 1 / 3) * 255),
    Math.round(hueToChannel(hn) * 255),
    Math.round(hueToChannel(hn - 1 / 3) * 255),
  ];
};

const mixRgb = (a: RGB, b: RGB, t: number): RGB => [
  Math.round(a[0] * (1 - t) + b[0] * t),
  Math.round(a[1] * (1 - t) + b[1] * t),
  Math.round(a[2] * (1 - t) + b[2] * t),
];

const compositeOver = (fg: RGB, bg: RGB, alpha: number): RGB =>
  mixRgb(bg, fg, clamp(alpha, 0, 1));

const relLuminance = ([r, g, b]: RGB): number => {
  const linearize = (v: number): number => {
    const n = v / 255;
    return n <= 0.03928 ? n / 12.92 : Math.pow((n + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * linearize(r) + 0.7152 * linearize(g) + 0.0722 * linearize(b);
};

const contrastRatio = (c1: RGB, c2: RGB): number => {
  const l1 = relLuminance(c1);
  const l2 = relLuminance(c2);
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
};

const hueDiff = (h1: number, h2: number): number =>
  ((((h2 - h1 + 180) % 360) + 360) % 360) - 180;

const blendHue = (h1: number, h2: number, t: number): number =>
  (((h1 + hueDiff(h1, h2) * t) % 360) + 360) % 360;

const ensureContrast = (
  fg: RGB,
  backgrounds: RGB[],
  minRatio: number,
  target: RGB
): RGB => {
  if (backgrounds.every((bg) => contrastRatio(fg, bg) >= minRatio)) {
    return fg;
  }

  let lo = 0;
  let hi = 1;
  let best = target;

  for (let i = 0; i < 20; i++) {
    const mid = (lo + hi) / 2;
    const candidate = mixRgb(fg, target, mid);
    if (backgrounds.every((bg) => contrastRatio(candidate, bg) >= minRatio)) {
      best = candidate;
      hi = mid;
    } else {
      lo = mid;
    }
  }

  return best;
};

export const deriveThemeTokens = (colors: ThemeColors): DerivedThemeTokens => {
  const bg = parseColorToRgb(colors.background, [11, 16, 32]);
  const pri = parseColorToRgb(colors.primary, [230, 237, 247]);
  const acc = parseColorToRgb(colors.accent, [96, 165, 250]);

  const bgLum = relLuminance(bg);
  const isDark = bgLum < 0.25;

  const [bh, bs, bl] = rgbToHsl(bg);
  const [ph, ps, pl] = rgbToHsl(pri);
  const [ah, as, al] = rgbToHsl(acc);
  const bgChroma = (Math.max(...bg) - Math.min(...bg)) / 255;

  let surface: RGB;
  let surface2: RGB;
  let border: RGB;
  let borderHover: RGB;
  let muted: RGB;
  let infoFg: RGB;
  let okFg: string;
  let failFg: string;
  let shadow: string;

  if (isDark) {
    const hDiffAbs = Math.abs(hueDiff(bh, ah));
    let surfH: number;
    let surfS: number;
    let bordH: number;
    let bordS: number;

    if (bs < 6) {
      // Neutral dark backgrounds stay crisp neutral charcoal/gray
      surfH = bh;
      surfS = bs;
      bordH = bh;
      bordS = bs;
    } else if (hDiffAbs < 60) {
      // Analogous palette (all Midnight themes, tron, blues): cohesive tinted surfaces
      surfH = blendHue(bh, ah, 0.2);
      surfS = clamp(bs * 0.92, 8, 52);
      bordH = blendHue(bh, ah, 0.28);
      bordS = clamp(bs * 0.83, 10, 46);
    } else {
      // Non-analogous dark themes (onedark, lime, chalk, pumpkin, neon, mint):
      // preserve the background's own hue rather than tinting cards toward accent
      surfH = bh;
      surfS = clamp(bs * 0.92, 4, 48);
      bordH = bh;
      bordS = clamp(bs * 0.85, 6, 44);
    }

    const surfL = Math.min(bl + 4.3, 30);
    const surf2L = Math.min(bl + 8.6, 36);
    const bordL = Math.min(bl + 15.88, 44);
    const bordHoverL = Math.min(bl + 25.49, 54);

    surface = hslToRgb(surfH, surfS, surfL);
    surface2 = hslToRgb(surfH, surfS, surf2L);
    border = hslToRgb(bordH, bordS, bordL);
    borderHover = hslToRgb(bordH, Math.max(0, bordS * 0.96), bordHoverL);

    const mutedH =
      ps >= 6 && surfS >= 6
        ? blendHue(ph, surfH, 0.5)
        : surfS >= 6
          ? surfH
          : ph;
    const mutedS =
      ps >= 6 ? Math.min(ps * 0.563, 34) : Math.min(surfS * 0.65, 22);
    const mutedL = Math.max(pl - 26.67, 60);
    const mutedBase = hslToRgb(mutedH, mutedS, mutedL);
    muted = ensureContrast(mutedBase, [surface, bg], 5.2, pri);
    muted = ensureContrast(muted, [bg], 5.5, pri);

    const infoS = as >= 10 ? Math.min(96.4, as * 1.027) : as;
    const infoL = Math.min(84, Math.max(al + 10.4, 72));
    const infoBase = hslToRgb(ah, infoS, infoL);
    infoFg = ensureContrast(
      infoBase,
      [surface2, surface, bg],
      6.5,
      [255, 255, 255]
    );

    okFg = '#4ADE80';
    failFg = '#F87171';
    shadow = '0 8px 24px rgba(0, 0, 0, 0.36)';
  } else {
    if (bl >= 98 && bgChroma < 0.02) {
      // Pure white background: subtle gray elevated cards
      surface = [246, 248, 250];
      surface2 = [238, 241, 246];
      border = [212, 218, 226];
      borderHover = [176, 186, 200];
    } else if (bgChroma >= 0.25) {
      // Saturated light theme (e.g. cab): lightened surface + darkened border
      surface = hslToRgb(bh, Math.min(bs * 0.85, 90), Math.min(bl + 16, 92));
      surface2 = hslToRgb(bh, Math.min(bs * 0.8, 85), Math.min(bl + 24, 96));
      border = hslToRgb(bh, Math.min(bs * 0.65, 65), Math.max(bl - 18, 28));
      borderHover = hslToRgb(bh, Math.min(bs * 0.65, 65), Math.max(bl - 28, 20));
    } else {
      // Off-white light themes (gazette, cloud, paper, passion):
      // crisp white cards + darkened tinted border
      const hasBgTint = bgChroma >= 0.01;
      const borderH = hasBgTint ? bh : as >= 10 ? ah : 215;
      const borderS = hasBgTint
        ? clamp(bs * 0.45, 16, 34)
        : as >= 10
          ? Math.min(as * 0.28, 20)
          : 10;

      surface = [255, 255, 255];
      surface2 = hslToRgb(
        bh,
        hasBgTint ? Math.min(bs, 35) : 0,
        Math.max(bl - 4, 88)
      );
      border = hslToRgb(borderH, borderS, Math.max(bl - 15, 76));
      borderHover = hslToRgb(
        borderH,
        Math.min(borderS * 1.2, 42),
        Math.max(bl - 26, 60)
      );
    }

    const mutedBase = mixRgb(pri, bg, 0.36);
    muted = ensureContrast(mutedBase, [surface, bg], 5.2, pri);
    muted = ensureContrast(muted, [bg], 5.5, pri);

    const infoBase = mixRgb(acc, pri, 0.35);
    infoFg = ensureContrast(
      infoBase,
      [surface2, surface, bg],
      6.5,
      [15, 23, 42]
    );

    okFg = '#15803D';
    failFg = '#DC2626';
    shadow = '0 6px 18px rgba(15, 23, 42, 0.10)';
  }

  const darkInk: RGB = [11, 16, 32];
  const lightInk: RGB = [255, 255, 255];
  const onAccent =
    contrastRatio(darkInk, acc) >= contrastRatio(lightInk, acc)
      ? darkInk
      : lightInk;

  // Derive WCAG AA+ (>= 4.5:1) status pill tokens across all dark and light themes.
  const statusTarget: RGB = isDark ? [255, 255, 255] : [15, 23, 42];
  const statusAlpha = isDark ? 0.16 : 0.12;
  const onlineBase: RGB = isDark ? [52, 211, 153] : [4, 120, 87];
  const offlineBase: RGB = isDark ? [251, 113, 133] : [190, 18, 60];
  const checkingBase: RGB = isDark ? [251, 191, 36] : [180, 83, 9];

  const statusOnlineFg = ensureContrast(
    onlineBase,
    [
      compositeOver(onlineBase, surface, statusAlpha),
      compositeOver(onlineBase, surface2, statusAlpha),
    ],
    4.5,
    statusTarget
  );
  const statusOfflineFg = ensureContrast(
    offlineBase,
    [
      compositeOver(offlineBase, surface, statusAlpha),
      compositeOver(offlineBase, surface2, statusAlpha),
    ],
    4.5,
    statusTarget
  );
  const statusCheckingFg = ensureContrast(
    checkingBase,
    [
      compositeOver(checkingBase, surface, statusAlpha),
      compositeOver(checkingBase, surface2, statusAlpha),
    ],
    4.5,
    statusTarget
  );

  return {
    isDark,
    surface: rgbToHex(surface),
    surface2: rgbToHex(surface2),
    border: rgbToHex(border),
    borderHover: rgbToHex(borderHover),
    muted: rgbToHex(muted),
    infoFg: rgbToHex(infoFg),
    onAccent: rgbToHex(onAccent),
    accentSoft: `rgba(${acc[0]}, ${acc[1]}, ${acc[2]}, 0.14)`,
    accentGlow: `rgba(${acc[0]}, ${acc[1]}, ${acc[2]}, 0.22)`,
    shadow,
    okFg,
    failFg,
    statusOnlineFg: rgbToHex(statusOnlineFg),
    statusOnlineBg: `rgba(${onlineBase[0]}, ${onlineBase[1]}, ${onlineBase[2]}, ${statusAlpha})`,
    statusOfflineFg: rgbToHex(statusOfflineFg),
    statusOfflineBg: `rgba(${offlineBase[0]}, ${offlineBase[1]}, ${offlineBase[2]}, ${statusAlpha})`,
    statusCheckingFg: rgbToHex(statusCheckingFg),
    statusCheckingBg: `rgba(${checkingBase[0]}, ${checkingBase[1]}, ${checkingBase[2]}, ${statusAlpha})`,
  };
};

export const applyTheme = (colors: ThemeColors): DerivedThemeTokens => {
  const safeColors: ThemeColors = {
    background: colors?.background || DEFAULT_MIDNIGHT_COLORS.background,
    primary: colors?.primary || DEFAULT_MIDNIGHT_COLORS.primary,
    accent: colors?.accent || DEFAULT_MIDNIGHT_COLORS.accent,
  };
  const tokens = deriveThemeTokens(safeColors);

  const vars: Record<string, string> = {
    '--color-background': safeColors.background,
    '--color-primary': safeColors.primary,
    '--color-accent': safeColors.accent,
    '--ignis-surface': tokens.surface,
    '--ignis-surface-2': tokens.surface2,
    '--ignis-border': tokens.border,
    '--ignis-border-hover': tokens.borderHover,
    '--ignis-muted': tokens.muted,
    '--ignis-info-fg': tokens.infoFg,
    '--ignis-on-accent': tokens.onAccent,
    '--ignis-accent-soft': tokens.accentSoft,
    '--ignis-accent-glow': tokens.accentGlow,
    '--ignis-shadow': tokens.shadow,
    '--ignis-ok-fg': tokens.okFg,
    '--ignis-fail-fg': tokens.failFg,
    '--ignis-status-online-fg': tokens.statusOnlineFg,
    '--ignis-status-online-bg': tokens.statusOnlineBg,
    '--ignis-status-offline-fg': tokens.statusOfflineFg,
    '--ignis-status-offline-bg': tokens.statusOfflineBg,
    '--ignis-status-checking-fg': tokens.statusCheckingFg,
    '--ignis-status-checking-bg': tokens.statusCheckingBg,
  };

  if (typeof document !== 'undefined') {
    const root = document.documentElement;
    const mode = tokens.isDark ? 'dark' : 'light';

    for (const [key, value] of Object.entries(vars)) {
      root.style.setProperty(key, value);
      if (document.body) {
        document.body.style.setProperty(key, value);
      }
    }

    root.dataset.themeMode = mode;
    root.style.colorScheme = mode;

    if (document.body) {
      document.body.removeAttribute('data-theme-preset');
    }

    let meta = document.querySelector<HTMLMetaElement>(
      'meta[name="theme-color"]'
    );
    if (!meta && document.head) {
      meta = document.createElement('meta');
      meta.name = 'theme-color';
      document.head.appendChild(meta);
    }
    if (meta) {
      meta.content = safeColors.background;
    }
  }

  return tokens;
};

export const isMidnightTheme = (name: string): boolean => {
  const normalized = name.trim().toLowerCase();
  return normalized === 'ignis-midnight' || normalized.startsWith('midnight-');
};

export const formatThemeName = (slug: string): string => {
  const trimmed = slug.trim();
  if (!trimmed) return '';
  const lower = trimmed.toLowerCase();
  if (DISPLAY_NAMES[lower]) {
    return DISPLAY_NAMES[lower];
  }

  return trimmed
    .split(/[-_\s]+/)
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');
};
