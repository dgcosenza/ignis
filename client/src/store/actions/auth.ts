import { ThemeColors } from '../../interfaces';
import { ActionType } from '../action-types';

export interface SessionBootstrapPayload {
  authenticated: boolean;
  requireLogin: boolean;
  requireLoginLocked: boolean;
  usernameRequired: boolean;
  identifierRequired?: boolean;
  mfaPending?: boolean;
  mfaPasskeyCount?: number;
  expiresAt: number | null;
  customTitle: string;
  authTitle?: string;
  authSubtitle?: string;
  theme: {
    name: string;
    colors: ThemeColors;
  };
}

export interface BootstrapSessionAction {
  type: ActionType.bootstrapSession;
  payload: SessionBootstrapPayload;
}

export interface LoginAction {
  type: ActionType.login;
  payload: {
    expiresAt: number | null;
  };
}

export interface LogoutAction {
  type: ActionType.logout;
}

export interface AutoLoginAction {
  type: ActionType.autoLogin;
  payload: {
    expiresAt: number | null;
  };
}

export interface AuthErrorAction {
  type: ActionType.authError;
}
