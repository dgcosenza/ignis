import { ActionType } from '../action-types';
import { App, AppCategory, AppStatusResponse } from '../../interfaces';

export interface GetAppStatusesSuccessAction {
  type: ActionType.getAppStatusesSuccess;
  payload: AppStatusResponse;
}

export interface GetAppsAction<T> {
  type:
    | ActionType.getApps
    | ActionType.getAppsSuccess
    | ActionType.getAppsError;
  payload: T;
}
export interface PinAppAction {
  type: ActionType.pinApp;
  payload: App;
}

export interface AddAppAction {
  type: ActionType.addAppSuccess;
  payload: App;
}
export interface DeleteAppAction {
  type: ActionType.deleteApp;
  payload: number;
}

export interface UpdateAppAction {
  type: ActionType.updateApp;
  payload: App;
}

export interface ReorderAppsAction {
  type: ActionType.reorderApps;
  payload: App[];
}

export interface SortAppsAction {
  type: ActionType.sortApps;
  payload: string;
}

export interface SetEditAppAction {
  type: ActionType.setEditApp;
  payload: App | null;
}

export interface GetAppCategoriesAction<T> {
  type:
    | ActionType.getAppCategories
    | ActionType.getAppCategoriesSuccess
    | ActionType.getAppCategoriesError;
  payload: T;
}

export interface AddAppCategoryAction {
  type: ActionType.addAppCategory;
  payload: AppCategory;
}

export interface PinAppCategoryAction {
  type: ActionType.pinAppCategory;
  payload: AppCategory;
}

export interface DeleteAppCategoryAction {
  type: ActionType.deleteAppCategory;
  payload: number;
}

export interface UpdateAppCategoryAction {
  type: ActionType.updateAppCategory;
  payload: AppCategory;
}

export interface ReorderAppCategoriesAction {
  type: ActionType.reorderAppCategories;
  payload: AppCategory[];
}

export interface SortAppCategoriesAction {
  type: ActionType.sortAppCategories;
  payload: string;
}

export interface SetEditAppCategoryAction {
  type: ActionType.setEditAppCategory;
  payload: AppCategory | null;
}
