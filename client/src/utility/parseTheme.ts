import { ThemeColors } from '../interfaces';
import {
  DEFAULT_MIDNIGHT_COLORS,
  MIDNIGHT_THEME_PALETTES,
} from './themeTokens';

export const DEFAULT_THEME_PAB = '#E6EDF7;#60A5FA;#0B1020';

// Parse theme in PAB (primary;accent;background) format to theme colors object.
// Falls back cleanly for named Midnight slugs or incomplete values.
export const parsePABToTheme = (themeStr: string): ThemeColors => {
  if (!themeStr) {
    return { ...DEFAULT_MIDNIGHT_COLORS };
  }

  const parts = themeStr.split(';').map((part) => part.trim());
  if (parts.length === 3 && parts[0] && parts[1] && parts[2]) {
    return {
      primary: parts[0],
      accent: parts[1],
      background: parts[2],
    };
  }

  const preset = MIDNIGHT_THEME_PALETTES[themeStr.trim().toLowerCase()];
  if (preset) {
    return { ...preset };
  }

  return { ...DEFAULT_MIDNIGHT_COLORS };
};

export const parseThemeToPAB = ({
  primary: p,
  accent: a,
  background: b,
}: ThemeColors): string => {
  return `${p};${a};${b}`;
};
