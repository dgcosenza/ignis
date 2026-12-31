import { ThemeColors } from '../../interfaces';
import { DEFAULT_MIDNIGHT_COLORS } from '../../utility';
import { Action } from '../actions';
import { ActionType } from '../action-types';

interface AuthState {
  isAuthenticated: boolean;
  expiresAt: number | null;
  checking: boolean;
  sessionReady: boolean;
  requireLogin: boolean;
  requireLoginLocked: boolean;
  usernameRequired: boolean;
  identifierRequired: boolean;
  mfaPending: boolean;
  mfaPasskeyCount: number;
  customTitle: string;
  authTitle: string;
  authSubtitle: string;
  sessionTheme: {
    name: string;
    colors: ThemeColors;
  };
}

const initialState: AuthState = {
  isAuthenticated: false,
  expiresAt: null,
  checking: true,
  sessionReady: false,
  requireLogin: false,
  requireLoginLocked: false,
  usernameRequired: false,
  identifierRequired: false,
  mfaPending: false,
  mfaPasskeyCount: 0,
  customTitle: 'Ignis',
  authTitle: 'Ignis',
  authSubtitle: 'Self-Hosted Startpage',
  sessionTheme: {
    name: 'ignis-midnight',
    colors: { ...DEFAULT_MIDNIGHT_COLORS },
  },
};

export const authReducer = (
  state: AuthState = initialState,
  action: Action
): AuthState => {
  switch (action.type) {
    case ActionType.bootstrapSession:
      return {
        ...state,
        isAuthenticated: action.payload.authenticated,
        expiresAt: action.payload.expiresAt,
        requireLogin: action.payload.requireLogin,
        requireLoginLocked: action.payload.requireLoginLocked,
        usernameRequired: action.payload.usernameRequired,
        identifierRequired: Boolean(
          action.payload.identifierRequired ?? action.payload.usernameRequired
        ),
        mfaPending: Boolean(action.payload.mfaPending),
        mfaPasskeyCount: action.payload.mfaPasskeyCount ?? 0,
        customTitle:
          action.payload.authTitle || action.payload.customTitle || 'Ignis',
        authTitle:
          action.payload.authTitle || action.payload.customTitle || 'Ignis',
        authSubtitle:
          action.payload.authSubtitle || 'Self-Hosted Startpage',
        sessionTheme: action.payload.theme,
        checking: false,
        sessionReady: true,
      };

    case ActionType.login:
      return {
        ...state,
        expiresAt: action.payload.expiresAt,
        isAuthenticated: true,
        mfaPending: false,
        mfaPasskeyCount: 0,
        checking: false,
        sessionReady: true,
      };

    case ActionType.logout:
      return {
        ...state,
        expiresAt: null,
        isAuthenticated: false,
        mfaPending: false,
        mfaPasskeyCount: 0,
        checking: false,
      };

    case ActionType.autoLogin:
      return {
        ...state,
        expiresAt: action.payload.expiresAt,
        isAuthenticated: true,
        mfaPending: false,
        mfaPasskeyCount: 0,
        checking: false,
        sessionReady: true,
      };

    case ActionType.authError:
      return {
        ...state,
        expiresAt: null,
        isAuthenticated: false,
        checking: false,
        sessionReady: true,
      };

    case ActionType.updateConfig:
      if (
        !state.requireLoginLocked &&
        typeof action.payload.requireLogin === 'boolean'
      ) {
        return {
          ...state,
          requireLogin: action.payload.requireLogin,
          customTitle: action.payload.customTitle || state.customTitle,
        };
      }
      return {
        ...state,
        customTitle: action.payload.customTitle || state.customTitle,
      };

    default:
      return state;
  }
};
