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
  mfaRequired?: boolean;
  passkeyCount?: number;
  lockedOut?: boolean;
  error?: string;
  retryAfter?: number | null;
}

const formatLoginError = (
  err: unknown
): { message: string; retryAfter: number | null; lockedOut: boolean } => {
  const apiError = err as HttpError<{
    error?: string;
    retryAfter?: number;
    lockedOut?: boolean;
  }>;
  const status = apiError?.response?.status;
  const lockedOut = Boolean(apiError?.response?.data?.lockedOut);
  const retryAfter =
    apiError?.response?.retryAfter ??
    (typeof apiError?.response?.data?.retryAfter === 'number'
      ? apiError.response.data.retryAfter
      : null);

  if (status === 429) {
    if (lockedOut && typeof apiError?.response?.data?.error === 'string') {
      return {
        message: apiError.response.data.error,
        retryAfter,
        lockedOut: true,
      };
    }
    if (retryAfter && retryAfter >= 60) {
      const minutes = Math.ceil(retryAfter / 60);
      return {
        message: `Too many failed login attempts. Try again in ${minutes} ${
          minutes === 1 ? 'minute' : 'minutes'
        }.`,
        retryAfter,
        lockedOut,
      };
    }
    if (retryAfter && retryAfter > 0) {
      return {
        message: `Too many failed login attempts. Try again in ${retryAfter} seconds.`,
        retryAfter,
        lockedOut,
      };
    }
    return {
      message: 'Too many failed login attempts. Please try again later.',
      retryAfter: null,
      lockedOut,
    };
  }

  const serverMsg = apiError?.response?.data?.error;
  if (typeof serverMsg === 'string' && serverMsg.trim()) {
    return { message: serverMsg, retryAfter: null, lockedOut };
  }

  return {
    message: 'Unable to sign in right now. Please try again.',
    retryAfter: null,
    lockedOut,
  };
};

const hydrateAuthenticatedDashboard = async (
  dispatch: Dispatch<any>,
  expiresAt: number | null
) => {
  // Load full authenticated config before revealing dashboard/settings so
  // admin-only fields (weather key, Pi-hole, calendars) are populated.
  await dispatch(getConfig());

  dispatch({
    type: ActionType.login,
    payload: { expiresAt },
  });

  dispatch(fetchQueries());
  dispatch(getApps());
  dispatch(getAppStatuses());
  dispatch(getAppCategories());
  dispatch(getCategories());
};

export const completeAuthenticatedSession =
  (expiresAt: number | null) => async (dispatch: Dispatch<LoginAction>) => {
    clearLegacyAuthStorage();
    await hydrateAuthenticatedDashboard(dispatch, expiresAt);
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

      const resolvedTitle = session.authTitle || session.customTitle;
      if (resolvedTitle) {
        document.title = resolvedTitle;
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
          identifierRequired: false,
          mfaPending: false,
          mfaPasskeyCount: 0,
          expiresAt: null,
          customTitle: 'Ignis',
          authTitle: 'Ignis',
          authSubtitle: 'Self-Hosted Startpage',
          theme: {
            name: 'ignis-midnight',
            colors: { ...DEFAULT_MIDNIGHT_COLORS },
          },
        },
      });
    }
  };

export const login =
  (formData: {
    identifier?: string;
    username?: string;
    password: string;
    duration: string;
  }) =>
  async (dispatch: Dispatch<LoginAction>): Promise<LoginResult> => {
    clearLegacyAuthStorage();

    try {
      const rawIdentifier =
        formData.identifier !== undefined
          ? formData.identifier
          : formData.username;
      const payload: {
        identifier?: string;
        username?: string;
        password: string;
        duration: string;
      } = {
        password: formData.password,
        duration: formData.duration,
      };
      if (rawIdentifier !== undefined && rawIdentifier.trim() !== '') {
        payload.identifier = rawIdentifier.trim();
        payload.username = rawIdentifier.trim();
      }

      const res = await http.post<
        ApiResponse<{
          authenticated: boolean;
          mfaRequired?: boolean;
          passkeyCount?: number;
          expiresAt: number | null;
        }>
      >('/api/auth/login', payload);

      const data = res.data.data;
      if (data?.mfaRequired) {
        return {
          ok: false,
          mfaRequired: true,
          passkeyCount: data.passkeyCount ?? 0,
        };
      }

      await hydrateAuthenticatedDashboard(dispatch, data?.expiresAt ?? null);
      return { ok: true };
    } catch (err) {
      const { message, retryAfter, lockedOut } = formatLoginError(err);
      dispatch<any>(authError(err, false));
      return { ok: false, error: message, retryAfter, lockedOut };
    }
  };

export const verifyMfa =
  (code: string) =>
  async (dispatch: Dispatch<LoginAction>): Promise<LoginResult> => {
    try {
      const res = await http.post<
        ApiResponse<{ authenticated: boolean; expiresAt: number | null }>
      >('/api/auth/mfa', { code });

      const data = res.data.data;
      if (data?.authenticated) {
        await hydrateAuthenticatedDashboard(dispatch, data.expiresAt ?? null);
        return { ok: true };
      }
      return { ok: false, error: 'Verification failed. Please try again.' };
    } catch (err) {
      const { message, retryAfter, lockedOut } = formatLoginError(err);
      return { ok: false, error: message, retryAfter, lockedOut };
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
