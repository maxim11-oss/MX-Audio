import { useEffect, useState } from 'react';
import Menu from './Menu.jsx';
import { Icon } from './icons.jsx';
import { MyAvatar } from './MyAvatar.jsx';
import { touchWide } from './tablet.js';
import { PrivateItem } from './PrivateSession.jsx';

// Die Desktop-App (Windows und Linux) hat keine eigene Fensterleiste: Die Leiste oben in der Oberfläche (Pfeile,
// Start, Suche, Konto) ist die einzige, und ganz rechts liegen die Fensterknöpfe (WindowButtons unten). Die
// Befehle dafür reicht preload.cjs als window.mxWindow an main.js weiter; im Browser, am Handy und am Tablet fehlt
// es. Fenster-Zustand: maximiert (anderes Symbol) und Vollbild (dann keine Knöpfe, wie bei Windows selbst).
function useWindowState() {
  const [state, setState] = useState({ maximized: false, fullscreen: false });
  useEffect(() => window.mxWindow?.onState(setState), []);
  return state;
}

// Merkt sich als Klasse "win-overlay" am <html>, ob die Fensterknöpfe zu sehen sind; desktop.css rückt danach die
// Leiste zurecht und lässt rechts Platz für sie (--wco-w).
export function useWindowFrame() {
  const { fullscreen } = useWindowState();
  useEffect(() => {
    if (!window.mxWindow) return undefined;
    const root = document.documentElement;
    root.classList.toggle('win-overlay', !fullscreen);
    return () => root.classList.remove('win-overlay');
  }, [fullscreen]);
}

// Minimieren, Maximieren und Schließen im Stil der Pfeile links: gleicher Kreis, gleiche Strichstärke, gleiches
// Grau. Sie liegen fest oben rechts über allem (auch im großen Player), deshalb eigene Komponente statt Teil der
// Leiste: Ohne Verbindung zu Jellyfin gibt es keine Leiste, die Knöpfe braucht es trotzdem.
export function WindowButtons() {
  const { maximized, fullscreen } = useWindowState();
  const win = window.mxWindow;
  if (!win || fullscreen) return null;
  // Die Befehle kommen über die contextBridge (preload.cjs), und die kopiert jedes Argument ins Hauptprogramm.
  // Direkt als onClick bekämen sie das Klick-Ereignis mit, das sich nicht kopieren lässt („An object could not be
  // cloned“): Der Befehl kam nie an (Maxim 6.12., Linux 0.9.84). Darum ohne Argument aufrufen.
  const button = (label, icon, action) => (
    <button className="icon-btn" onClick={() => action()} aria-label={label} title={label}>
      <Icon name={icon} size={20} />
    </button>
  );
  return (
    <div className="win-btns">
      {button('Minimieren', 'win-min', win.minimize)}
      {button(maximized ? 'Verkleinern' : 'Maximieren', maximized ? 'win-restore' : 'win-max', win.toggleMaximize)}
      {button('Schließen', 'win-close', win.close)}
    </div>
  );
}

const Label = ({ children }) => (
  <span className="menu-label" role="presentation">
    {children}
  </span>
);

// Das Konto ganz rechts in der Leiste, bewusst kurz: Profil, Freunde, Statistik, Einstellungen und die große Bibliothek.
// Freunde führt zur Freundesliste mit den Chats, deshalb zählt dort das Ungelesene. Konto und Server,
// Anfragen und Playlist-Import stehen in den Einstellungen.
// go(id) wechselt den Bereich, profile() zeigt das eigene Profil, friends() die Freundesliste, settings() öffnet die Einstellungen
export function AccountMenu({ name, social, unread = 0, go, profile, friends, settings }) {
  const item = (label, action, extra) => (
    <button key={label} role="menuitem" onClick={action}>
      {label}
      {extra}
    </button>
  );
  return (
    <span className="acct">
      <Menu label="Konto und Menü" icon="artist" className="icon-btn head-menu head-face" face={<MyAvatar name={name} />}>
        <span className="menu-who" role="presentation">
          <strong>{name || 'Jellyfin'}</strong>
          <small>Angemeldet</small>
        </span>
        {item('Profil', profile)}
        {social &&
          item(
            'Freunde',
            friends,
            unread > 0 && (
              <b className="soc-count" aria-label={`${unread} ungelesen`}>
                {unread > 99 ? '99+' : unread}
              </b>
            )
          )}
        <PrivateItem />
        {item('Statistik', () => go('stats'))}
        {item('Einstellungen', settings)}
        {/* Am Tablet steht die Bibliothek als Eintrag links in der Seitenleiste */}
        {!touchWide() && item('Bibliothek', () => go('albums'))}
      </Menu>
      {social && unread > 0 && <i className="soc-dot" role="img" aria-label="Ungelesene Nachrichten" />}
    </span>
  );
}

// Ansicht der Bibliothek links: Kompakt, Liste oder Raster, wie bei Spotify als kleines Menü neben der Sortierung
export const VIEWS = [
  ['compact', 'Kompakt'],
  ['list', 'Liste'],
  ['grid', 'Raster'],
];
export function ViewMenu({ view, onView }) {
  return (
    <Menu label="Ansicht der Bibliothek" icon={view === 'grid' ? 'grid' : view === 'compact' ? 'compact' : 'list'} className="icon-btn lib-view">
      <Label>Ansicht</Label>
      {VIEWS.map(([id, label]) => (
        <button key={id} role="menuitem" className="view-choice" aria-current={view === id ? 'true' : undefined} onClick={() => onView(id)}>
          <Icon name={id === 'grid' ? 'grid' : id === 'compact' ? 'compact' : 'list'} size={16} />
          {label}
          {view === id && <Icon name="check" size={16} />}
        </button>
      ))}
    </Menu>
  );
}
