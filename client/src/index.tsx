import React from 'react';
import { createRoot } from 'react-dom/client';
import { Provider } from 'react-redux';
import { store } from './store/store';
import { applyTheme, DEFAULT_MIDNIGHT_COLORS } from './utility/themeTokens';
import { parsePABToTheme } from './utility/parseTheme';

// CSS
import './index.css';

// Components
import { App } from './App';

// Apply saved theme tokens synchronously before first paint to avoid flash
applyTheme(
  localStorage.theme
    ? parsePABToTheme(localStorage.theme)
    : DEFAULT_MIDNIGHT_COLORS
);

const container = document.getElementById('root');
const root = createRoot(container!);

root.render(
  <React.StrictMode>
    <Provider store={store}>
      <App />
    </Provider>
  </React.StrictMode>
);
