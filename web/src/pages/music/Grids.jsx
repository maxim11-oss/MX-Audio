// Raster mit Alben und Künstlern, dazu Hilfen rund um Künstler
import { memo, useRef, useState } from 'react';
import { fromAlbum } from '../../playsFrom.js';
import { jf } from '../../api.js';
import { Icon } from '../../icons.jsx';
import { Cover } from '../../Cover.jsx';
import Menu, { openContextMenu } from '../../Menu.jsx';
import { toTrack, usePlayerActions, usePlayerValue } from '../../player.jsx';
import { openArtist } from '../../ArtistLinks.jsx';
import { fetchAllPages } from '../../jfPages.js';
import { orderArtistTracks } from '../../artistPlay.js';
import { notice } from '../../toast.js';
import { isPinned, togglePin, usePins } from '../../pins.js';
import { inLibrary, toggleLibrary, useLibrary } from '../../library.js';
import { TRACK_SORT, imageOf } from './shared.jsx';
import { useChunked } from './loading.jsx';

// Menü der Kachel (Rechtsklick, Menütaste, Shift+F10): dieselben Einträge wie bei LibRow. Die Einträge entstehen erst
// beim Öffnen (Menu.jsx), darum kostet das Abonnieren von Pins und Bibliothek hier nur das geöffnete Menü etwas.
function AlbumMenuItems({ album, host }) {
  const pins = usePins();
  const inside = inLibrary(useLibrary(), album.Id);
  const entry = { type: 'album', id: album.Id, name: album.Name, imageId: imageOf(album), sub: ['Album', album.AlbumArtist].filter(Boolean).join(' · ') };
  const pinned = isPinned(pins, album.Id);
  const artist = album.AlbumArtists?.[0];
  return (
    <>
      <button role="menuitem" onClick={() => host.current.play(album)}>Abspielen</button>
      <button role="menuitem" onClick={() => host.current.queue(album, 'next')}>Als Nächstes spielen</button>
      <button role="menuitem" onClick={() => host.current.queue(album, 'end')}>Zur Warteschlange hinzufügen</button>
      <button role="menuitem" onClick={() => notice(toggleLibrary(entry) ? 'Zur Bibliothek hinzugefügt' : 'Aus der Bibliothek entfernt')}>
        {inside ? 'Aus der Bibliothek entfernen' : 'Zur Bibliothek hinzufügen'}
      </button>
      <button role="menuitem" onClick={() => togglePin(entry)}>{pinned ? 'Lösen' : 'Anheften'}</button>
      {(artist?.Id || album.AlbumArtist) && (
        <button role="menuitem" onClick={() => openArtist(artist?.Id ? { id: artist.Id, name: artist.Name } : { name: album.AlbumArtist })}>
          Zum Künstler
        </button>
      )}
    </>
  );
}

// swipe: auf dem Handy eine Reihe zum Wischen statt eines Rasters (Startseite, "Mehr von …")
// rows: als Liste mit kleinem Cover (Bibliothek auf dem Handy, wenn so gewählt)
// Jede Karte ist für sich gemerkt: Wechselt der Titel oder wird pausiert, zeichnet sich nur die Karte neu, deren
// Anzeige sich ändert (state: 'busy' oder 'failed' beim Abspielknopf). Die Handler holt sie bei Bedarf aus host.
const AlbumCard = memo(function AlbumCard({ album, current, playing, state, size, host }) {
  return (
    <div
      className="card-wrap album-card"
      onContextMenu={(e) => {
        if (!openContextMenu(e, { atPointer: true })) e.preventDefault();
      }}
    >
      <button className="card" onClick={(e) => host.current.open({ type: 'album', id: album.Id, name: album.Name, imageId: imageOf(album) }, e.currentTarget.querySelector('.cover'))}>
        <span className="card-art">
          <Cover id={imageOf(album)} size={size} />
          {current && (
            <span className={playing ? 'eq card-eq' : 'eq card-eq still'} role="img" aria-label="läuft gerade">
              <i />
              <i />
              <i />
            </span>
          )}
        </span>
        <strong>{album.Name}</strong>
        <small>{[album.AlbumArtist, album.ProductionYear].filter(Boolean).join(' · ')}</small>
      </button>
      <button
        className={state ? `card-play ${state}` : 'card-play'}
        onClick={() => host.current.play(album)}
        disabled={state === 'busy'}
        aria-label={state === 'failed' ? `${album.Name}: Abspielen hat nicht geklappt, erneut versuchen` : `${album.Name} abspielen`}
      >
        <Icon name="play" size={18} />
      </button>
      <Menu label={`Mehr zu ${album.Name}`} className="icon-btn card-menu" head={{ imageId: imageOf(album), title: album.Name, subtitle: album.AlbumArtist }}>
        <AlbumMenuItems album={album} host={host} />
      </Menu>
    </div>
  );
});

export function AlbumGrid({ albums, open, swipe, rows }) {
  // Nur was die Karten brauchen: Die Reihe zeichnet nicht bei jeder Änderung am Player neu
  const albumId = usePlayerValue((p) => p.track?.albumId);
  const playing = usePlayerValue((p) => p.playing);
  const { playTracks, playNext, addToQueue } = usePlayerActions();
  // Welcher Abspielknopf gerade arbeitet oder zuletzt gescheitert ist
  const [playState, setPlayState] = useState(null);
  const host = useRef(null);
  host.current = {
    open,
    play: async (album) => {
      setPlayState({ id: album.Id });
      try {
        const data = await jf('Items', { parentId: album.Id, includeItemTypes: 'Audio', sortBy: 'ParentIndexNumber,IndexNumber,SortName' });
        playTracks(data.Items.map(toTrack), 0, { from: fromAlbum(album.Id, album.Name) });
        setPlayState(null);
      } catch {
        // Ohne Antwort bleibt alles, wie es war; das Album lässt sich weiter öffnen
        setPlayState({ id: album.Id, failed: true });
      }
    },
    // Aus dem Menü: alle Titel hinter den laufenden stellen oder ans Ende der Warteschlange
    queue: async (album, where) => {
      try {
        const data = await jf('Items', { parentId: album.Id, includeItemTypes: 'Audio', sortBy: TRACK_SORT });
        const tracks = data.Items.map(toTrack);
        if (!tracks.length) return notice('Hier ist nichts zum Abspielen.');
        (where === 'next' ? playNext : addToQueue)(tracks);
        notice(where === 'next' ? 'Als Nächstes eingereiht' : 'Zur Warteschlange hinzugefügt');
      } catch {
        notice('Das hat nicht geklappt.');
      }
      return undefined;
    },
  };
  return (
    <div className={swipe ? 'grid swipe' : rows ? 'grid rows' : 'grid'}>
      {albums.map((album) => {
        const current = albumId === album.Id;
        const state = playState?.id === album.Id ? (playState.failed ? 'failed' : 'busy') : null;
        return <AlbumCard key={album.Id} album={album} current={current} playing={current && playing} state={state} size={rows ? 128 : 360} host={host} />;
      })}
    </div>
  );
}

export function ArtistGrid({ artists, open }) {
  const { shown, more } = useChunked(artists);
  return (
    <>
      <div className="grid round">
        {shown.map((artist) => (
          <button key={artist.Id} className="card" onClick={(e) => open({ type: 'artist', id: artist.Id, name: artist.Name, imageId: imageOf(artist) }, e.currentTarget.querySelector('.cover'))}>
            <Cover id={imageOf(artist)} size={360} />
            <strong>{artist.Name}</strong>
            {artist.oftWith && <small>Oft mit {artist.oftWith}</small>}
          </button>
        ))}
      </div>
      {more}
    </>
  );
}

// Alle Titel eines Künstlers (seitenweise, ohne Grenze), nach Erscheinungsjahr des Albums, Disc und Titelnummer.
// years (wahlweise): Album-Id → Jahr; sonst gilt das Jahr des Titels.
export async function allArtistSongs(artistId, years) {
  const all = await fetchAllPages((params) => jf('Items', params), { albumArtistIds: artistId, includeItemTypes: 'Audio', recursive: true, sortBy: 'Album,' + TRACK_SORT });
  return { ...all, Items: orderArtistTracks(all.Items, years) };
}

// Reihe mit runden Künstlerbildern zum seitlichen Wischen (auch auf der Künstlerseite: Ähnliche Künstler)
export function ArtistRow({ artists, open }) {
  return (
    <div className="grid round swipe">
      {artists.map((artist) => (
        <button key={artist.Id} className="card" onClick={(e) => open({ type: 'artist', id: artist.Id, name: artist.Name, imageId: imageOf(artist) }, e.currentTarget.querySelector('.cover'))}>
          <Cover id={imageOf(artist)} size={360} />
          <strong>{artist.Name}</strong>
          {artist.oftWith && <small>Oft mit {artist.oftWith}</small>}
        </button>
      ))}
    </div>
  );
}
