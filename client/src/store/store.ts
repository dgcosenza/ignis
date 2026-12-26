import { createStore, applyMiddleware } from 'redux';
import { composeWithDevTools } from '@redux-devtools/extension';
import { thunk } from 'redux-thunk';
import { reducers } from './reducers';

const middleware = applyMiddleware(thunk);
const enhancer = import.meta.env.DEV
  ? composeWithDevTools(middleware)
  : middleware;

export const store = createStore(reducers, {}, enhancer);
