import { App, AppCategory } from '../../interfaces';

import {
  AddThemeAction,
  DeleteThemeAction,
  EditThemeAction,
  FetchThemesAction,
  SetThemeAction,
  UpdateThemeAction,
} from './theme';

import {
  AddQueryAction,
  DeleteQueryAction,
  FetchQueriesAction,
  GetConfigAction,
  UpdateConfigAction,
  UpdateQueryAction,
} from './config';

import {
  ClearNotificationAction,
  CreateNotificationAction,
} from './notification';

import {
  GetAppsAction,
  GetAppStatusesSuccessAction,
  PinAppAction,
  AddAppAction,
  DeleteAppAction,
  UpdateAppAction,
  ReorderAppsAction,
  SortAppsAction,
  SetEditAppAction,
  GetAppCategoriesAction,
  AddAppCategoryAction,
  PinAppCategoryAction,
  DeleteAppCategoryAction,
  UpdateAppCategoryAction,
  ReorderAppCategoriesAction,
  SortAppCategoriesAction,
  SetEditAppCategoryAction,
} from './app';

import {
  GetCategoriesAction,
  AddCategoryAction,
  PinCategoryAction,
  DeleteCategoryAction,
  UpdateCategoryAction,
  SortCategoriesAction,
  ReorderCategoriesAction,
  AddBookmarkAction,
  DeleteBookmarkAction,
  UpdateBookmarkAction,
  SetEditCategoryAction,
  SetEditBookmarkAction,
  ReorderBookmarksAction,
  SortBookmarksAction,
} from './bookmark';

import {
  AuthErrorAction,
  AutoLoginAction,
  BootstrapSessionAction,
  LoginAction,
  LogoutAction,
} from './auth';

export type Action =
  // Theme
  | SetThemeAction
  | FetchThemesAction
  | AddThemeAction
  | DeleteThemeAction
  | UpdateThemeAction
  | EditThemeAction
  // Config
  | GetConfigAction
  | UpdateConfigAction
  | AddQueryAction
  | DeleteQueryAction
  | FetchQueriesAction
  | UpdateQueryAction
  // Notifications
  | CreateNotificationAction
  | ClearNotificationAction
  // Apps
  | GetAppsAction<undefined | App[]>
  | GetAppStatusesSuccessAction
  | PinAppAction
  | AddAppAction
  | DeleteAppAction
  | UpdateAppAction
  | ReorderAppsAction
  | SortAppsAction
  | SetEditAppAction
  // App Categories
  | GetAppCategoriesAction<undefined | AppCategory[]>
  | AddAppCategoryAction
  | PinAppCategoryAction
  | DeleteAppCategoryAction
  | UpdateAppCategoryAction
  | ReorderAppCategoriesAction
  | SortAppCategoriesAction
  | SetEditAppCategoryAction
  // Categories
  | GetCategoriesAction<any>
  | AddCategoryAction
  | PinCategoryAction
  | DeleteCategoryAction
  | UpdateCategoryAction
  | SortCategoriesAction
  | ReorderCategoriesAction
  | SetEditCategoryAction
  // Bookmarks
  | AddBookmarkAction
  | DeleteBookmarkAction
  | UpdateBookmarkAction
  | SetEditBookmarkAction
  | ReorderBookmarksAction
  | SortBookmarksAction
  // Auth
  | BootstrapSessionAction
  | LoginAction
  | LogoutAction
  | AutoLoginAction
  | AuthErrorAction;
