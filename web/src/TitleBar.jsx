import { useEffect } from 'react';
import Menu from './Menu.jsx';
import { Icon } from './icons.jsx';
import { MyAvatar } from './MyAvatar.jsx';
import { touchWide } from './tablet.js';

// Die Windows-App hat keine eigene Fensterleiste: Die Leiste oben in der Oberfläche (Pfeile, Start, Suche, Konto)
// ist die einzige, und rechts daneben liegen die Fensterknöpfe von Windows (titleBarOverlay in main.js).
// Diese Funktion merkt sich, ob das gilt, als Klasse "win-overlay" am <html>; desktop.css rückt danach die Leiste
// zurecht und lässt Platz für die Knöpfe (env(titlebar-area-*)). Im Browser, am Handy und am Tablet bleibt die
// Klasse aus. Im Vollbild liefert Windows keine Knöpfe: Dann fällt sie wieder weg.
export function useWindowFrame() {
  useEffect(() => {
    const overlay = navigator.windowControlsOverlay;
    if (!overlay || !/Electron\//.test(navigator.userAgent)) return undefined;
    const root = document.documentElement;
    const apply = () => root.classList.toggle('win-overlay', Boolean(overlay.visible));
    apply();
    overlay.addEventListener('geometrychange', apply);
    return () => {
      overlay.removeEventListener('geometrychange', apply);
      root.classList.remove('win-overlay');
    };
  }, []);
}

const Label = ({ children }) => (
  <span className="menu-label" role="presentation">
    {children}
  </span>
);

// Das Konto ganz rechts in der Leiste, bewusst kurz: Profil, Statistik, Einstellungen und die große Bibliothek.
// Freunde und Chats stehen neben dem eigenen Profil, deshalb zählt dort auch Ungelesenes. Konto und Server,
// Anfragen und Playlist-Import stehen in den Einstellungen.
// go(id) wechselt den Bereich, profile() zeigt das eigene Profil, settings() öffnet die Einstellungen
export function AccountMenu({ name, social, unread = 0, go, profile, settings }) {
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
        {item(
          'Profil',
          profile,
          social && unread > 0 && (
            <b className="soc-count" aria-label={`${unread} ungelesen`}>
              {unread > 99 ? '99+' : unread}
            </b>
          )
        )}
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
