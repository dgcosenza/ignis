import { App, AppCategory, NewApp, NewAppCategory } from '../../interfaces';

export const newAppTemplate: NewApp = {
  name: '',
  url: '',
  icon: '',
  isPublic: true,
  description: '',
  statusCheckEnabled: false,
  statusCheckUrl: '',
  categoryId: null,
};

export const appTemplate: App = {
  ...newAppTemplate,
  isPinned: false,
  orderId: 0,
  id: -1,
  createdAt: new Date(),
  updatedAt: new Date(),
};

export const newAppCategoryTemplate: NewAppCategory = {
  name: '',
  isPublic: true,
};

export const appCategoryTemplate: AppCategory = {
  ...newAppCategoryTemplate,
  id: -1,
  isPinned: true,
  orderId: 0,
  createdAt: new Date(),
  updatedAt: new Date(),
};
