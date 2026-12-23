// Kopf der Musikseite: am PC die Leiste oben (Pfeile, Start, Suche, Konto), am Handy der Kopf im Inhalt.
import { Icon } from '../../icons.jsx';
import Menu from '../../Menu.jsx';
import { ProfileButton } from '../PhoneMenu.jsx';
import { wantOwnProfile } from '../../social.js';
import { touchWide } from '../../tablet.js';
import { AccountMenu } from '../../TitleBar.jsx';
import { openUpload } from '../../Upload.jsx';
import { isNative } from '../../api.js';
import { openImport } from './lazy.js';
import { newPlaylist } from './PlaylistDialogs.jsx';
import { PHONE_TITLES } from './nav.js';
import { newFolder } from './FolderDialogs.jsx';
import { useFoldersAvailable } from '../../library.js';

export function MusicHead({
  narrow, view, searching, stack, back, setQuery, setTerm, go, here, status, setMenuOpen, showSearch, searchRef, query,
  requesting, tab, social, unreadTotal, setSettingsSection, setSettingsOpen, inShelf, mayUpload,
}) {
  const folders = useFoldersAvailable();
  return (
    <header className={narrow ? 'music-head' : 'music-head top-head'}>
      {/* Am PC wie bei Spotify: links zurück und vor, in der Mitte Start und die Suche */}
      {!narrow && (
        <div className="top-arrows">
          <button
            className="icon-btn"
            onClick={() => {
              // Aus der Suche führt der Pfeil zurück zur Ansicht davor, sonst eine Ebene hinaus
              if (searching) {
                setQuery('');
                setTerm('');
              } else back();
            }}
            disabled={!stack.length && !searching}
            aria-label="Zurück"
            title="Zurück"
          >
            <Icon name="back" size={20} />
          </button>
          {/* Am Touch-Tablet und in der App gibt es kein Vor: Der Verlauf kennt dort nur Zurück (siehe popstate in useBackStack.js) */}
          {!(isNative || touchWide()) && (
            <button className="icon-btn top-forward" onClick={() => window.history.forward()} aria-label="Vor" title="Vor">
              <Icon name="back" size={20} />
            </button>
          )}
        </div>
      )}
      {!narrow && (
        <button className="icon-btn top-home" onClick={() => go('discover')} aria-current={here === 'discover' && !searching && !view ? 'page' : undefined} aria-label="Start" title="Start">
          <Icon name="start" size={22} />
        </button>
      )}
      {narrow && !(view && !searching) && <ProfileButton name={status.userName} onClick={() => setMenuOpen(true)} />}
      {narrow && view && !searching && (
        <button className="secondary" onClick={back} aria-label="Zurück">
          <Icon name="back" size={16} /> <span className="back-label">Zurück</span>
        </button>
      )}
      {/* Auf dem Handy steht das Suchfeld nur in der Suche und bei den Anfragen, sonst der Name des Bereichs */}
      {narrow && !showSearch && (view && !searching ? <span className="head-space" /> : <span className="head-title" aria-hidden="true">{PHONE_TITLES[tab]}</span>)}
      {showSearch && (
      <label className="search">
        <Icon name="search" size={narrow ? 18 : 22} />
        <input
          ref={searchRef}
          className="bare"
          type="search" spellCheck={false} autoCorrect="off" autoCapitalize="off"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              setQuery('');
              e.currentTarget.blur();
            }
          }}
          placeholder={narrow ? (requesting ? 'Zum Anfragen suchen' : 'Suchen') : requesting ? 'Künstler oder Album zum Anfragen suchen' : tab === 'spotify' ? 'Bei Spotify suchen' : 'Alben, Künstler, Titel suchen'}
          aria-label={requesting ? 'Musik zum Anfragen suchen' : 'Musik durchsuchen'}
        />
        <kbd className="wide-only">/</kbd>
      </label>
      )}
      {/* Am PC oben rechts das Konto: Profil, Freunde, Statistik, Einstellungen und die große Bibliothek */}
      {!narrow && (
        <AccountMenu
          name={status.userName}
          social={social === true}
          unread={unreadTotal}
          go={go}
          // Ohne Vergleichsdienst gibt es keine Profilseite, dann der Bereich Profil in den Einstellungen
          profile={() => {
            if (social === true) {
              wantOwnProfile();
              go('friends');
            } else {
              setSettingsSection('profile');
              setSettingsOpen(true);
            }
          }}
          friends={() => go('friends')}
          settings={() => {
            setSettingsSection(null);
            setSettingsOpen(true);
          }}
        />
      )}
      {/* Auf dem Handy gibt es keine Seitenleiste: Einstellungen und Menü stehen neben der Suche */}
      {narrow && (
        <>
          {!showSearch && !(view && !searching) && (
            <button className="icon-btn" onClick={() => window.dispatchEvent(new Event(inShelf ? 'app:lib-search' : 'app:palette'))} aria-label={inShelf ? 'In Bibliothek suchen' : 'Schnellsuche'}>
              <Icon name="search" size={24} />
            </button>
          )}
          {tab === 'library' && !view && !searching && (
            <Menu label="Neu" face={<Icon name="plus" size={24} />}>
              <button
                role="menuitem"
                onClick={() => newPlaylist()}
              >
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
          )}
        </>
      )}
    </header>
  );
}
