import { Dispatch } from 'redux';
import {
  AddThemeAction,
  DeleteThemeAction,
  EditThemeAction,
  FetchThemesAction,
  SetThemeAction,
  UpdateThemeAction,
} from '../actions/theme';
import { ActionType } from '../action-types';
import { Theme, ApiResponse, ThemeColors } from '../../interfaces';
import { applyAuth, parseThemeToPAB } from '../../utility';
import { http, HttpError } from '../../utility/http';

export const setTheme =
  (colors: ThemeColors, remeberTheme: boolean = true) =>
  (dispatch: Dispatch<SetThemeAction>) => {
    if (remeberTheme) {
      localStorage.setItem('theme', parseThemeToPAB(colors));
    }

    for (const [key, value] of Object.entries(colors)) {
      document.body.style.setProperty(`--color-${key}`, value);
    }

    const isMidnight =
      colors.background?.toLowerCase() === '#0b1020' &&
      colors.accent?.toLowerCase() === '#60a5fa';
    if (isMidnight) {
      document.body.setAttribute('data-theme-preset', 'ignis-midnight');
    } else {
      document.body.removeAttribute('data-theme-preset');
    }

    dispatch({
      type: ActionType.setTheme,
      payload: colors,
    });
  };

export const fetchThemes =
  () => async (dispatch: Dispatch<FetchThemesAction>) => {
    try {
      const res = await http.get<ApiResponse<Theme[]>>('/api/themes');

      dispatch({
        type: ActionType.fetchThemes,
        payload: res.data.data,
      });
    } catch (err) {
      console.log(err);
    }
  };

export const addTheme =
  (theme: Theme) => async (dispatch: Dispatch<AddThemeAction>) => {
    try {
      const res = await http.post<ApiResponse<Theme>>('/api/themes', theme, {
        headers: applyAuth(),
      });

      dispatch({
        type: ActionType.addTheme,
        payload: res.data.data,
      });

      dispatch<any>({
        type: ActionType.createNotification,
        payload: {
          title: 'Success',
          message: 'Theme added',
        },
      });
    } catch (err) {
      const error = err as HttpError<{ error: string }>;

      dispatch<any>({
        type: ActionType.createNotification,
        payload: {
          title: 'Error',
          message: error.response?.data.error,
        },
      });
    }
  };

export const deleteTheme =
  (name: string) => async (dispatch: Dispatch<DeleteThemeAction>) => {
    try {
      const res = await http.delete<ApiResponse<Theme[]>>(
        `/api/themes/${encodeURIComponent(name)}`,
        { headers: applyAuth() }
      );

      dispatch({
        type: ActionType.deleteTheme,
        payload: res.data.data,
      });

      dispatch<any>({
        type: ActionType.createNotification,
        payload: {
          title: 'Success',
          message: 'Theme deleted',
        },
      });
    } catch (err) {
      console.log(err);
    }
  };

export const editTheme =
  (theme: Theme | null) => (dispatch: Dispatch<EditThemeAction>) => {
    dispatch({
      type: ActionType.editTheme,
      payload: theme,
    });
  };

export const updateTheme =
  (theme: Theme, originalName: string) =>
  async (dispatch: Dispatch<UpdateThemeAction>) => {
    try {
      const res = await http.put<ApiResponse<Theme[]>>(
        `/api/themes/${encodeURIComponent(originalName)}`,
        theme,
        { headers: applyAuth() }
      );

      dispatch({
        type: ActionType.updateTheme,
        payload: res.data.data,
      });
    } catch (err) {
      console.log(err);
    }
  };
