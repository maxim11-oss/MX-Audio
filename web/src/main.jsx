import './migrate.js';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource-variable/fraunces/opsz.css';
import '@fontsource-variable/fraunces/wonk-italic.css';
import '@fontsource-variable/instrument-sans';
import '@fontsource-variable/jetbrains-mono';
import './styles.css';
import './app.css';
import './desktop.css';
import './video.css';
import './offline.css';
import './phone.css';
import App from './App.jsx';
import { applyTheme, currentTheme } from './theme.js';

applyTheme(currentTheme());

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <App />
  </StrictMode>
);
