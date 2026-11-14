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
import './motion-phone.css';
import './player-motion.css';
import './player-depth.css';
import './detail-desktop.css';
import './home-search.css';
import './search-artist.css';
import './gestures.css';
import './player-clean.css';
import './player-live.css';
import './polish-phone.css';
import './playlists.css';
import './playlist-edit.css';
import './spotify-desktop.css';
import './devices.css';
import App from './App.jsx';
import { applyAccent, applyTheme, currentAccent, currentTheme } from './theme.js';

applyTheme(currentTheme());
applyAccent(currentAccent());

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <App />
  </StrictMode>
);
