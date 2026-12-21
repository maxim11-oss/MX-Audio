// Die Seitenleiste am PC und Tablet: oben Start, darunter die ganze Bibliothek als Liste.
import { Icon } from '../../icons.jsx';
import Menu from '../../Menu.jsx';
import ErrorBoundary from '../../ErrorBoundary.jsx';
import { openUpload } from '../../Upload.jsx';
import { openImport } from './lazy.js';
import { LibraryPane } from './panes.js';
import { newPlaylist } from './PlaylistDialogs.jsx';
import { newFolder } from './FolderDialogs.jsx';
import { useFoldersAvailable } from '../../library.js';

export function SideNav({ tab, view, searching, locked, sidebar, toggleSidebar, chooseFromNav, mayUpload, open }) {
  const folders = useFoldersAvailable();
  return (
    <nav
      className={sidebar === 'hidden' && !locked ? 'side-nav collapsed' : 'side-nav'}
      aria-label="Bereiche"
    >
      {/* Wie bei Spotify: oben Start, darunter die ganze Bibliothek als Liste. Statistik, Anfragen und die
          großen Ansichten stehen im Menü oben rechts (Strg+1 … 9 gehen weiter). */}
      {/* Am Tablet öffnet dieser Eintrag die Seite „Bibliothek“ mit den Filtern (eigene Bibliothek, wie am Handy) */}
      {locked && (
        <button className="side-link" aria-current={tab === 'library' && !view && !searching ? 'page' : undefined} onClick={() => chooseFromNav('library')}>
          <Icon name="musik" size={22} />
          <span>Bibliothek</span>
        </button>
      )}
      <section className="side-library" aria-label="Deine Bibliothek">
        <header className="side-library-head">
          {/* Am PC klappt der Titel der Bibliothek die Leiste ein und aus (Strg+B); am Tablet ist sie fest ausgeklappt */}
          {locked ? (
            <div className="side-library-title">
              <h2>Deine Bibliothek</h2>
            </div>
          ) : (
            <button
              className="side-library-title"
              onClick={toggleSidebar}
              aria-pressed={sidebar === 'shown'}
              aria-label={sidebar === 'shown' ? 'Bibliothek einklappen' : 'Bibliothek ausklappen'}
              title={sidebar === 'shown' ? 'Bibliothek einklappen (Strg+B)' : 'Bibliothek ausklappen (Strg+B)'}
            >
              <Icon name="sidebar" size={20} />
              <h2>Deine Bibliothek</h2>
            </button>
          )}
          <Menu label="Playlist erstellen oder importieren" icon="plus" text="Erstellen" className="create-btn">
            <button role="menuitem" onClick={() => newPlaylist()}>
              Neue Playlist
            </button>
            {folders && (
              <button role="menuitem" onClick={() => newFolder()}>
                Neuer Ordner
              </button>
            )}
            <button role="menuitem" onClick={openImport}>
              Playlist importieren
            </button>
            {mayUpload && (
              <button role="menuitem" onClick={openUpload}>
                Titel hochladen
              </button>
            )}
          </Menu>
        </header>
        <ErrorBoundary name="Bibliothek">
          <LibraryPane side open={open} current={view ? (view.type === 'downloads' || view.type === 'local' ? view.type : view.id) : undefined} />
        </ErrorBoundary>
      </section>
    </nav>
  );
}
