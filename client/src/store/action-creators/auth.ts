import { Dispatch } from 'redux';
import { ApiResponse } from '../../interfaces';
import { ActionType } from '../action-types';
import {
  AuthErrorAction,
  BootstrapSessionAction,
  LoginAction,
  LogoutAction,
  SessionBootstrapPayload,
} from '../actions/auth';
import { State } from '../reducers';
import { http, HttpError } from '../../utility/http';
import { clearLegacyAuthStorage } from '../../utility/applyAuth';
import { DEFAULT_MIDNIGHT_COLORS } from '../../utility/themeTokens';
import { getAppCategories, getApps, getAppStatuses } from './app';
import { getCategories } from './bookmark';
import { fetchQueries, getConfig } from './config';
import { setTheme } from './theme';

export interface LoginResult {
  ok: boolean;
  error?: string;
  retryAfter?: number | null;
}

const formatLoginError = (err: unknown): { message: string; retryAfter: number | null } => {
  const apiError = err as HttpError<{ error?: string; retryAfter?: number }>;
  const status = apiError?.response?.status;
  const retryAfter =
    apiError?.response?.retryAfter ??
    (typeof apiError?.response?.data?.retryAfter === 'number'
      ? apiError.response.data.retryAfter
      : null);

  if (status === 429) {
    if (retryAfter && retryAfter >= 60) {
      const minutes = Math.ceil(retryAfter / 60);
      return {
        message: `Too many failed login attempts. Try again in ${minutes} ${
          minutes === 1 ? 'minute' : 'minutes'
        }.`,
        retryAfter,
      };
    }
    if (retryAfter && retryAfter > 0) {
      return {
        message: `Too many failed login attempts. Try again in ${retryAfter} seconds.`,
        retryAfter,
      };
    }
    return {
      message: 'Too many failed login attempts. Please try again later.',
      retryAfter: null,
    };
  }

  const serverMsg = apiError?.response?.data?.error;
  if (typeof serverMsg === 'string' && serverMsg.trim()) {
    return { message: serverMsg, retryAfter: null };
  }

  return {
    message: 'Unable to sign in right now. Please try again.',
    retryAfter: null,
  };
};

export const bootstrapSession =
  () => async (dispatch: Dispatch<BootstrapSessionAction>) => {
    clearLegacyAuthStorage();

    try {
      const res = await http.get<ApiResponse<SessionBootstrapPayload>>(
        '/api/auth/session'
      );
      const session = res.data.data;

      dispatch({
        type: ActionType.bootstrapSession,
        payload: session,
      });

      if (session.customTitle) {
        document.title = session.customTitle;
      }

      if (!localStorage.theme && session.theme?.colors) {
        dispatch<any>(setTheme(session.theme.colors, false));
      }

      if (session.authenticated || !session.requireLogin) {
        dispatch<any>(getConfig());
        dispatch<any>(fetchQueries());
      }
    } catch {
      dispatch({
        type: ActionType.bootstrapSession,
        payload: {
          authenticated: false,
          requireLogin: true,
          requireLoginLocked: false,
          usernameRequired: false,
          expiresAt: null,
          customTitle: 'Ignis',
          theme: {
            name: 'ignis-midnight',
            colors: { ...DEFAULT_MIDNIGHT_COLORS },
          },
        },
      });
    }
  };

export const login =
  (formData: { username?: string; password: string; duration: string }) =>
  async (dispatch: Dispatch<LoginAction>): Promise<LoginResult> => {
    clearLegacyAuthStorage();

    try {
      const payload: { username?: string; password: string; duration: string } = {
        password: formData.password,
        duration: formData.duration,
      };
      if (formData.username !== undefined) {
        payload.username = formData.username;
      }

      const res = await http.post<
        ApiResponse<{ authenticated: boolean; expiresAt: number | null }>
      >('/api/auth/login', payload);

      const expiresAt = res.data.data?.expiresAt ?? null;

      // Load full authenticated config before revealing dashboard/settings so
      // admin-only fields (weather key, Pi-hole, calendars) are populated.
      await dispatch<any>(getConfig());

      dispatch({
        type: ActionType.login,
        payload: { expiresAt },
      });

      dispatch<any>(fetchQueries());
      dispatch<any>(getApps());
      dispatch<any>(getAppStatuses());
      dispatch<any>(getAppCategories());
      dispatch<any>(getCategories());

      return { ok: true };
    } catch (err) {
      const { message, retryAfter } = formatLoginError(err);
      dispatch<any>(authError(err, false));
      return { ok: false, error: message, retryAfter };
    }
  };

export const logout =
  () => async (dispatch: Dispatch<LogoutAction>, getState: () => State) => {
    clearLegacyAuthStorage();

    try {
      await http.post('/api/auth/logout');
    } catch {
      // Clear local session state even if the network request fails.
    }

    const requireLogin = getState().auth.requireLogin;

    dispatch({
      type: ActionType.logout,
    });

    if (!requireLogin) {
      // Public dashboard mode: reload guest-visible items.
      dispatch<any>(getConfig());
      dispatch<any>(fetchQueries());
      dispatch<any>(getApps());
      dispatch<any>(getAppCategories());
      dispatch<any>(getCategories());
    }
  };

export const autoLogin = () => bootstrapSession();

export const authError =
  (error: unknown, showNotification: boolean) =>
  (dispatch: Dispatch<AuthErrorAction>, getState: () => State) => {
    const apiError = error as HttpError;

    dispatch({ type: ActionType.authError });

    if (showNotification) {
      dispatch<any>({
        type: ActionType.createNotification,
        payload: {
          title: 'Error',
          message:
            apiError.response?.data?.error || 'Authentication failed.',
        },
      });
    }

    if (!getState().auth.requireLogin) {
      dispatch<any>(getApps());
      dispatch<any>(getAppCategories());
      dispatch<any>(getCategories());
    }
  };
