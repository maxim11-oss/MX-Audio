import './migrate.js';
import { installMouseNav } from './mouseNav.js';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './fonts.css';
import './styles.css';
import './app.css';
import './desktop.css';
import './video.css';
import './offline.css';
import './phone.css';
import './motion-phone.css';
import './player-motion.css';
import './detail-desktop.css';
import './home-search.css';
import './search-artist.css';
import './gestures.css';
import './player-clean.css';
import './polish-phone.css';
import './playlists.css';
import './playlist-edit.css';
import './spotify-desktop.css';
import './devices.css';
import './tablet.css';
import './social.css';
import './library-view.css';
import './tablet-polish.css';
import './size-shell.css';
import './size-library.css';
import './size-detail.css';
import './size-color.css';
import './menu-clean.css';
import './queue-sheet.css';
import './library-phone.css';
// Der große Player („Läuft gerade“, .np-*): alle seine Regeln, siehe Kopf von player.css. Die Stelle in der Reihenfolge
// ist Absicht (an ihr lag die letzte Player-Schicht); davor und danach stehen Stylesheets, mit denen er sich die
// Elemente teilt (Reihenfolge nur ändern, wenn man die berechneten Stile vorher und nachher vergleicht: test/ui/styleSnapshot.mjs)
import './player.css';
import './player-phone.css';
import './player-wide.css';
import './player-tablet.css';
import './player-pc.css';
import './shuffle-toggle.css';
import './edge-to-edge.css';
import './finish.css';
import './press.css';
import './calm-touch.css';
// Mehr Wumms (17.12.2026): zuletzt, damit es die Werte davor übertrifft
import './wumms.css';
// Licht, Tiefe und Bewegung der App-Hülle (21.12.2026); danach die einzelnen Bereiche, damit ihre Regeln gewinnen
import './konzept/plus.css';
import './konzept/licht.css';
import './konzept/platte.css';
import './start-plus.css';
import './freunde-plus.css';
import './songtext-plus.css';
import './kuenstler-plus.css';
import './bibliothek-plus.css';
import './queue-drag.css';
import './back-motion.css';
import App from './App.jsx';
import ErrorBoundary from './ErrorBoundary.jsx';
import { installErrorLog } from './errorLog.js';
import { startSnapshot } from './snapshot.js';
import { applyAccent, applyTheme, currentAccent, currentTheme } from './theme.js';

// Touch-Gerät (Android-App oder Finger als Haupteingabe): tablet.css gilt nur mit dieser Klasse am <html>
const coarse = window.matchMedia('(pointer: coarse)');
// In der Entwicklungsfassung lässt sich das Tablet mit localStorage['musikapp.forceTablet']='1' nachstellen
const forced = () => {
  try {
    return import.meta.env.DEV && localStorage.getItem('musikapp.forceTablet') === '1';
  } catch {
    return false;
  }
};
// Android-App: kein Zwei-Finger-Zoom der Oberfläche (im Browser und am PC bleibt der Viewport unverändert)
if (window.Capacitor?.isNativePlatform?.()) {
  document.querySelector('meta[name="viewport"]')?.setAttribute('content', 'width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no, viewport-fit=cover');
}
const markTouch = () => document.documentElement.classList.toggle('touch', Boolean(window.Capacitor?.isNativePlatform?.()) || coarse.matches || forced());
markTouch();
coarse.addEventListener('change', markTouch);

// Vorschau mit Maus und Handy mit Finger nutzen bei gleicher Breite dasselbe Druckfeedback.
const phoneWidth = window.matchMedia('(max-width: 760px)');
const markPhoneWidth = () => document.documentElement.classList.toggle('phone-width', phoneWidth.matches);
markPhoneWidth();
phoneWidth.addEventListener('change', markPhoneWidth);

// Modale Dialoge können :focus-visible beim automatischen Fokussieren vom vorigen Element erben.
window.addEventListener('pointerdown', () => {
  document.documentElement.dataset.input = 'pointer';
}, true);
window.addEventListener('keydown', (event) => {
  // Tippen im bereits per Zeiger gewählten Suchfeld ändert die Art der Fokussierung erst beim Tabben.
  if (event.key !== 'Tab' && event.target instanceof HTMLInputElement && event.target.type === 'search') return;
  delete document.documentElement.dataset.input;
}, true);

applyTheme(currentTheme());
applyAccent(currentAccent());
installErrorLog();

// Android-App: Der Server-Teil (native/server.js, samt Social) lädt beim ersten api()-Aufruf nach (api.js). Damit das
// nicht erst dann beginnt, startet das Laden schon jetzt, parallel zum ersten Zeichnen der Oberfläche.
// Dieselbe Bedingung und derselbe Import wie in api.js; der Browser lädt die Datei nur einmal.
if (window.Capacitor?.isNativePlatform?.()) import('./native/server.js').catch(() => {});
// Widgets auf dem Startbildschirm: Zahlen hinreichen und Antippen annehmen
if (window.Capacitor?.isNativePlatform?.()) import('./native/statsWidget.js').catch(() => {});

// Abbild der Startseite vom letzten Mal (index.html) abgeben, sobald der erste Bildschirm steht; neues Abbild speichern
startSnapshot();

// Desktop-App: Maus-Zurück und -Vor zählen je Druck einmal (mouseNav.js); im Browser blättert der Browser selbst
if (window.mxWindow) installMouseNav();

// Die äußerste Absicherung: Geht in der ganzen App etwas schief, steht der Fehlertext da, statt dass alles schwarz wird
createRoot(document.getElementById('root')).render(
  <StrictMode>
    <ErrorBoundary name="App" variant="root">
      <App />
    </ErrorBoundary>
  </StrictMode>
);
