import { ActionType } from '../action-types';
import { Action } from '../actions/index';
import { App, AppCategory, AppStatusEntry } from '../../interfaces';
import { reuseData, sortData } from '../../utility';

interface AppsState {
  loading: boolean;
  apps: App[];
  errors: string | undefined;
  appInUpdate: App | null;
  appCategoriesLoading: boolean;
  appCategories: AppCategory[];
  appCategoryInEdit: AppCategory | null;
  appStatuses: Record<string, AppStatusEntry>;
  appStatusesLoaded: boolean;
  appStatusesCheckedAt: string | null;
  appStatusesEnabled: boolean;
  appStatusesEnabledLocked: boolean;
  appStatusesIntervalSec: number;
  appStatusesIntervalLocked: boolean;
}

const initialState: AppsState = {
  loading: true,
  apps: [],
  errors: undefined,
  appInUpdate: null,
  appCategoriesLoading: true,
  appCategories: [],
  appCategoryInEdit: null,
  appStatuses: {},
  appStatusesLoaded: false,
  appStatusesCheckedAt: null,
  appStatusesEnabled: true,
  appStatusesEnabledLocked: false,
  appStatusesIntervalSec: 60,
  appStatusesIntervalLocked: false,
};

const mergeStatusesPreservingRefs = (
  prev: Record<string, AppStatusEntry>,
  next: Record<string, AppStatusEntry>
): Record<string, AppStatusEntry> => {
  const merged: Record<string, AppStatusEntry> = {};
  for (const [id, entry] of Object.entries(next || {})) {
    const existing = prev[id];
    if (
      existing &&
      existing.online === entry.online &&
      existing.statusCode === entry.statusCode &&
      existing.latencyMs === entry.latencyMs &&
      existing.reason === entry.reason
    ) {
      merged[id] = existing;
    } else {
      merged[id] = entry;
    }
  }
  return merged;
};

export const appsReducer = (
  state: AppsState = initialState,
  action: Action
): AppsState => {
  switch (action.type) {
    case ActionType.getApps: {
      // `loading` only covers the first load. A refresh (the admin poll, a
      // return to the tab) keeps the grid on screen instead of swapping it for
      // a spinner and remounting every card.
      return {
        ...state,
        errors: undefined,
      };
    }

    case ActionType.getAppsSuccess: {
      return {
        ...state,
        loading: false,
        apps: reuseData(state.apps, action.payload || []),
      };
    }

    case ActionType.pinApp: {
      const appIdx = state.apps.findIndex(
        (app) => app.id === action.payload.id
      );

      return {
        ...state,
        apps: [
          ...state.apps.slice(0, appIdx),
          action.payload,
          ...state.apps.slice(appIdx + 1),
        ],
      };
    }

    case ActionType.addAppSuccess: {
      return {
        ...state,
        apps: [...state.apps, action.payload],
      };
    }

    case ActionType.getAppStatusesSuccess: {
      return {
        ...state,
        appStatuses: mergeStatusesPreservingRefs(
          state.appStatuses,
          action.payload.statuses || {}
        ),
        appStatusesLoaded: true,
        appStatusesCheckedAt: action.payload.checkedAt ?? null,
        appStatusesEnabled: action.payload.enabled,
        appStatusesEnabledLocked: Boolean(action.payload.enabledLocked),
        appStatusesIntervalSec: action.payload.intervalSec || 60,
        appStatusesIntervalLocked: Boolean(action.payload.intervalLocked),
      };
    }

    case ActionType.deleteApp: {
      const nextStatuses = { ...state.appStatuses };
      delete nextStatuses[String(action.payload)];
      return {
        ...state,
        apps: [...state.apps].filter((app) => app.id !== action.payload),
        appStatuses: nextStatuses,
      };
    }

    case ActionType.updateApp: {
      const appIdx = state.apps.findIndex(
        (app) => app.id === action.payload.id
      );

      return {
        ...state,
        apps: [
          ...state.apps.slice(0, appIdx),
          action.payload,
          ...state.apps.slice(appIdx + 1),
        ],
      };
    }

    case ActionType.reorderApps: {
      return {
        ...state,
        apps: action.payload,
      };
    }

    case ActionType.sortApps: {
      return {
        ...state,
        apps: sortData<App>(state.apps, action.payload),
      };
    }

    case ActionType.setEditApp: {
      return {
        ...state,
        appInUpdate: action.payload,
      };
    }

    case ActionType.getAppCategories: {
      return {
        ...state,
        errors: undefined,
      };
    }

    case ActionType.getAppCategoriesSuccess: {
      return {
        ...state,
        appCategoriesLoading: false,
        appCategories: reuseData(state.appCategories, action.payload || []),
      };
    }

    case ActionType.getAppCategoriesError: {
      return {
        ...state,
        appCategoriesLoading: false,
      };
    }

    case ActionType.addAppCategory: {
      return {
        ...state,
        appCategories: [...state.appCategories, action.payload],
      };
    }

    case ActionType.pinAppCategory:
    case ActionType.updateAppCategory: {
      const catIdx = state.appCategories.findIndex(
        (cat) => cat.id === action.payload.id
      );
      if (catIdx < 0) return state;

      return {
        ...state,
        appCategories: [
          ...state.appCategories.slice(0, catIdx),
          action.payload,
          ...state.appCategories.slice(catIdx + 1),
        ],
      };
    }

    case ActionType.deleteAppCategory: {
      return {
        ...state,
        appCategories: state.appCategories.filter(
          (cat) => cat.id !== action.payload
        ),
        apps: state.apps.map((app) =>
          app.categoryId === action.payload ? { ...app, categoryId: null } : app
        ),
      };
    }

    case ActionType.reorderAppCategories: {
      return {
        ...state,
        appCategories: action.payload,
      };
    }

    case ActionType.sortAppCategories: {
      return {
        ...state,
        appCategories: sortData<AppCategory>(
          state.appCategories,
          action.payload
        ),
      };
    }

    case ActionType.setEditAppCategory: {
      return {
        ...state,
        appCategoryInEdit: action.payload,
      };
    }

    case ActionType.logout: {
      return {
        ...initialState,
      };
    }

    default:
      return state;
  }
};
