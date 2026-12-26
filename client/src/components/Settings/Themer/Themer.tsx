import {
  ChangeEvent,
  FormEvent,
  Fragment,
  useEffect,
  useMemo,
  useState,
} from 'react';

// Redux
import { useDispatch, useSelector } from 'react-redux';
import { bindActionCreators } from 'redux';
import { actionCreators } from '../../../store';
import { State } from '../../../store/reducers';

// Typescript
import { Theme, ThemeSettingsForm } from '../../../interfaces';

// Components
import { Button, InputGroup, SettingsHeadline, Spinner } from '../../UI';
import { ThemeBuilder } from './ThemeBuilder/ThemeBuilder';
import { ThemeGrid } from './ThemeGrid/ThemeGrid';

// Other
import {
  formatThemeName,
  inputHandler,
  isMidnightTheme,
  parsePABToTheme,
  parseThemeToPAB,
  themeSettingsTemplate,
} from '../../../utility';

export const Themer = (): JSX.Element => {
  const isAuthenticated = useSelector(
    (state: State) => state.auth.isAuthenticated
  );
  const loading = useSelector((state: State) => state.config.loading);
  const config = useSelector((state: State) => state.config.config);
  const themes = useSelector((state: State) => state.theme.themes);
  const userThemes = useSelector((state: State) => state.theme.userThemes);

  const dispatch = useDispatch();
  const { updateConfig, fetchThemes } = bindActionCreators(
    actionCreators,
    dispatch
  );

  // Initial state
  const [formData, setFormData] = useState<ThemeSettingsForm>(
    themeSettingsTemplate
  );

  // Fetch built-in and custom themes lazily when Themer mounts
  useEffect(() => {
    if (!themes.length) {
      fetchThemes();
    }
  }, []);

  // Partition built-in themes into Midnight Collection and Classic Themes,
  // hiding the duplicate non-custom fnx-catalog alias card while keeping compat.
  const { midnightThemes, classicThemes } = useMemo(() => {
    const visibleBuiltins = themes.filter(
      (t) => t.isCustom || t.name.toLowerCase() !== 'fnx-catalog'
    );
    const midnight: Theme[] = [];
    const classic: Theme[] = [];

    for (const theme of visibleBuiltins) {
      if (isMidnightTheme(theme.name)) {
        midnight.push(theme);
      } else {
        classic.push(theme);
      }
    }

    return { midnightThemes: midnight, classicThemes: classic };
  }, [themes]);

  // Sync config.defaultTheme into the exact PAB option value used by <select>
  useEffect(() => {
    const raw = (config.defaultTheme || '').trim();
    const allOptions = [...midnightThemes, ...classicThemes, ...userThemes];
    let resolved = raw || themeSettingsTemplate.defaultTheme;

    if (allOptions.length > 0 && raw) {
      const normalizedRaw = raw.toLowerCase();
      const targetSlug =
        normalizedRaw === 'fnx-catalog' ? 'ignis-midnight' : normalizedRaw;

      const bySlug = allOptions.find(
        (t) => t.name.toLowerCase() === targetSlug
      );
      if (bySlug) {
        resolved = parseThemeToPAB(bySlug.colors);
      } else {
        const byPab = allOptions.find(
          (t) => parseThemeToPAB(t.colors).toLowerCase() === normalizedRaw
        );
        if (byPab) {
          resolved = parseThemeToPAB(byPab.colors);
        }
      }
    } else if (raw && !raw.includes(';')) {
      resolved = parseThemeToPAB(parsePABToTheme(raw));
    }

    setFormData({
      defaultTheme: resolved,
    });
  }, [loading, config.defaultTheme, midnightThemes, classicThemes, userThemes]);

  // Form handler
  const formSubmitHandler = async (e: FormEvent) => {
    e.preventDefault();

    // Save settings
    await updateConfig({ ...formData });
  };

  // Input handler
  const inputChangeHandler = (
    e: ChangeEvent<HTMLInputElement | HTMLSelectElement>,
    options?: { isNumber?: boolean; isBool?: boolean }
  ) => {
    inputHandler<ThemeSettingsForm>({
      e,
      options,
      setStateHandler: setFormData,
      state: formData,
    });
  };

  const customThemesEl = (
    <Fragment>
      <SettingsHeadline text="User Themes" />
      <ThemeBuilder themes={userThemes} />
    </Fragment>
  );

  return (
    <Fragment>
      <SettingsHeadline text="Midnight Collection" />
      {!themes.length ? <Spinner /> : <ThemeGrid themes={midnightThemes} />}

      {classicThemes.length > 0 && (
        <Fragment>
          <SettingsHeadline text="Classic Themes" />
          <ThemeGrid themes={classicThemes} />
        </Fragment>
      )}

      {!userThemes.length ? isAuthenticated && customThemesEl : customThemesEl}

      {isAuthenticated && (
        <form onSubmit={formSubmitHandler}>
          <SettingsHeadline text="Other settings" />
          <InputGroup>
            <label htmlFor="defaultTheme">Default theme for new users</label>
            <select
              id="defaultTheme"
              name="defaultTheme"
              value={formData.defaultTheme}
              onChange={(e) => inputChangeHandler(e)}
            >
              {midnightThemes.length > 0 && (
                <optgroup label="Midnight Collection">
                  {midnightThemes.map((theme: Theme) => (
                    <option
                      key={theme.name}
                      value={parseThemeToPAB(theme.colors)}
                    >
                      {formatThemeName(theme.name)}
                    </option>
                  ))}
                </optgroup>
              )}
              {classicThemes.length > 0 && (
                <optgroup label="Classic Themes">
                  {classicThemes.map((theme: Theme) => (
                    <option
                      key={theme.name}
                      value={parseThemeToPAB(theme.colors)}
                    >
                      {formatThemeName(theme.name)}
                    </option>
                  ))}
                </optgroup>
              )}
              {userThemes.length > 0 && (
                <optgroup label="User Themes">
                  {userThemes.map((theme: Theme) => (
                    <option
                      key={`custom-${theme.name}`}
                      value={parseThemeToPAB(theme.colors)}
                    >
                      {theme.name}
                    </option>
                  ))}
                </optgroup>
              )}
            </select>
          </InputGroup>

          <Button>Save changes</Button>
        </form>
      )}
    </Fragment>
  );
};
