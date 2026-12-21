import { artistsOf } from './artistNames.js';
import { openArtist, openArtistTarget } from './ArtistLinks.jsx';
import { tap } from './haptics.js';
import Menu from './Menu.jsx';
import { openInMusic } from './musicNav.js';
import { usePlayerActions, usePlayerValue } from './player.jsx';
import { ShareItem } from './ShareSheet.jsx';
import './track-menu.css';
import { openCredits } from './credits.jsx';
import { JamMenuItem } from './Jam.jsx';

// Die Einträge zu einem Titel, überall dieselben: Titelliste, Warteschlange, Player-Leiste, rechte Spalte, Suche.
// Sie entstehen erst beim Öffnen des Menüs (Menu.jsx) und lesen ihren Stand darum immer frisch.
//   favorite  'always' oder 'narrow' (Listen, in denen das Herz nur am Handy nicht in der Zeile steht)
//   onNext    ersetzt "Als Nächstes spielen" (in der Warteschlange wird verschoben statt verdoppelt); null blendet aus
//   queue     false blendet "Ans Ende der Warteschlange" aus
//   go        öffnet Album oder Künstler (der große Player schließt sich dabei)
//   children  Einträge, die nur an dieser Stelle gelten (Entfernen, Verschieben)
export function TrackMenuItems({ track, favorite = 'always', onNext, queue = true, go, children }) {
  const { playNext, addToQueue, startRadio, toggleFavorite } = usePlayerActions();
  const liked = usePlayerValue((p) => p.isFavorite(track));
  const artists = artistsOf(track);
  const next = onNext === undefined ? () => playNext([track]) : onNext;
  const open = go || openArtistTarget;
  const album = track.spotifyAlbum
    ? { type: 'spotify-album', id: track.spotifyAlbum, name: track.album, imageId: track.imageId }
    : track.albumId
      ? { type: 'album', id: track.albumId, name: track.album }
      : null;
  return (
    <>
      {!track.local && <button
        role="menuitem"
        className={favorite === 'narrow' ? 'narrow-only' : undefined}
        onClick={() => {
          tap();
          toggleFavorite(track);
        }}
      >
        {liked ? 'Aus den Favoriten entfernen' : 'Zu den Favoriten'}
      </button>}
      {next && <button role="menuitem" onClick={next}>Als Nächstes spielen</button>}
      {queue && <button role="menuitem" onClick={() => addToQueue([track])}>Ans Ende der Warteschlange</button>}
      <JamMenuItem track={track} />
      {/* Playlists und Radio stellt Jellyfin zusammen; Titel von Spotify und lokale Dateien kennt es nicht */}
      {!track.spotify && !track.local && (
        <button role="menuitem" onClick={() => window.dispatchEvent(new CustomEvent('app:add-to-playlist', { detail: [{ id: track.id, name: track.name }] }))}>
          Zur Playlist hinzufügen …
        </button>
      )}
      {children}
      {!track.spotify && !track.local && <button role="menuitem" onClick={() => startRadio(track.id)}>Radio zu diesem Titel</button>}
      {!track.spotify && !track.local && <ShareItem target={{ type: 'track', id: track.id, name: track.name }} />}
      {/* Nur am PC: am Handy stehen die Credits im großen Player als Karte */}
      {!track.spotify && !track.local && <button role="menuitem" className="wide-only" onClick={() => openCredits(track)}>Credits anzeigen</button>}
      {album && (
        <button role="menuitem" onClick={() => (go || openInMusic)(album)}>
          Zum Album
        </button>
      )}
      {artists.length > 1
        ? artists.map((a, i) => (
            <button key={`${i}:${a.name}`} role="menuitem" onClick={() => openArtist(a, open)}>
              Zum Künstler: {a.name}
            </button>
          ))
        : artists.length === 1 && (
            <button role="menuitem" onClick={() => openArtist(artists[0], open)}>
              Zum Künstler
            </button>
          )}
    </>
  );
}

// Nur per Rechtsklick: ein Menü ohne sichtbaren Knopf, für den laufenden Titel und die Karten in der rechten Spalte.
// Das Element darum ruft openContextMenu(e, { atPointer: true }) auf.
export function TrackContextMenu({ track, ...rest }) {
  return (
    <Menu label={`Mehr zu ${track.name}`} className="ctx-only" head={{ imageId: track.imageId, title: track.name, subtitle: track.artist }}>
      <TrackMenuItems track={track} {...rest} />
    </Menu>
  );
}
