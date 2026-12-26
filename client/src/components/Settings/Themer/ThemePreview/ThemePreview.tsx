import { useMemo } from 'react';

// Redux
import { useDispatch, useSelector } from 'react-redux';
import { bindActionCreators } from 'redux';
import { actionCreators } from '../../../../store';
import { State } from '../../../../store/reducers';

// Other
import { Theme } from '../../../../interfaces/Theme';
import { deriveThemeTokens, formatThemeName } from '../../../../utility';
import classes from './ThemePreview.module.css';

interface Props {
  theme: Theme;
}

const normalizeColor = (value: string | undefined): string =>
  (value || '').trim().toLowerCase();

export const ThemePreview = ({
  theme: { colors, name, isCustom },
}: Props): JSX.Element => {
  const activeColors = useSelector(
    (state: State) => state.theme.activeTheme.colors
  );
  const { setTheme } = bindActionCreators(actionCreators, useDispatch());

  const tokens = useMemo(
    () => deriveThemeTokens(colors),
    [colors.background, colors.primary, colors.accent]
  );

  const isActive =
    normalizeColor(activeColors.background) ===
      normalizeColor(colors.background) &&
    normalizeColor(activeColors.primary) === normalizeColor(colors.primary) &&
    normalizeColor(activeColors.accent) === normalizeColor(colors.accent);

  const displayName = isCustom ? name : formatThemeName(name);

  return (
    <button
      type="button"
      className={
        isActive
          ? `${classes.ThemePreview} ${classes.ThemePreviewActive}`
          : classes.ThemePreview
      }
      aria-pressed={isActive}
      onClick={() => setTheme(colors)}
    >
      <div
        className={classes.Canvas}
        style={{
          backgroundColor: colors.background,
          borderColor: tokens.border,
        }}
        aria-hidden="true"
      >
        <div
          className={classes.MiniCard}
          style={{
            backgroundColor: tokens.surface,
            borderColor: tokens.border,
          }}
        >
          <span
            className={classes.MiniIconPill}
            style={{
              backgroundColor: tokens.accentSoft,
              borderColor: tokens.border,
            }}
          >
            <span
              className={classes.MiniIconGlyph}
              style={{ backgroundColor: colors.accent }}
            />
          </span>
          <span className={classes.MiniLines}>
            <span
              className={classes.MiniLinePrimary}
              style={{ backgroundColor: colors.primary }}
            />
            <span
              className={classes.MiniLineMuted}
              style={{ backgroundColor: tokens.muted }}
            />
          </span>
        </div>
      </div>

      <div className={classes.Meta}>
        <div className={classes.TitleRow}>
          <span className={classes.Name}>{displayName}</span>
          {isActive && (
            <span
              className={classes.ActiveBadge}
              style={{
                backgroundColor: colors.accent,
                color: tokens.onAccent,
              }}
            >
              Active
            </span>
          )}
        </div>
        <div className={classes.Dots} aria-hidden="true">
          <span
            className={classes.Dot}
            style={{ backgroundColor: colors.background }}
          />
          <span
            className={classes.Dot}
            style={{ backgroundColor: colors.primary }}
          />
          <span
            className={classes.Dot}
            style={{ backgroundColor: colors.accent }}
          />
        </div>
      </div>
    </button>
  );
};
