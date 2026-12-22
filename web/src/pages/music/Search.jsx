// Suche und Suchstart
import { Suspense, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { fromEntry } from '../../playsFrom.js';
import { api, jf } from '../../api.js';
import { fillRecent, missingIds } from '../../recentFill.js';
import { Icon } from '../../icons.jsx';
import { Cover } from '../../Cover.jsx';
import { openContextMenu } from '../../Menu.jsx';
import { GenreTiles, Shelf } from '../../HomeShelf.jsx';
import { toTrack, usePlayerActions } from '../../player.jsx';
import { TrackContextMenu } from '../../TrackMenu.jsx';
import { artistParts, singleArtists } from '../../artistNames.js';
import { topResult } from '../../searchRank.js';
import { fuzzySearchScore, searchName } from '../../searchText.js';
import { PlaylistArt } from '../../playlistArt.jsx';
import { TrackList } from './TrackList.jsx';
import { PlayButtons } from './PlayButtons.jsx';
import { useTint } from '../../tint.js';
import { TRACK_SORT, imageOf, Status } from './shared.jsx';
import { useLoad } from './loading.jsx';
import { AlbumGrid, ArtistGrid, allArtistSongs, ArtistRow } from './Grids.jsx';
import { SpotifySearch } from './lazy.js';

// Führt von der Suche in der eigenen Bibliothek zum Anfragen bei Lidarr
function RequestHint({ onRequest }) {
  return (
    <p className="request-hint">
      Nicht dabei?{' '}
      <button className="link" onClick={onRequest}>
        Bei Lidarr anfragen
      </button>
    </p>
  );
}

// Was die Spotify-Ansichten aus diesem Bereich mitbenutzen
export const SPOTIFY_UI = { TrackList, PlayButtons, Status };

// spotifyFirst: aus dem Bereich Spotify heraus gesucht, stehen dessen Treffer vor denen der eigenen Bibliothek
// Zuletzt gesucht: was aus einer Suche heraus geöffnet wurde (Album, Künstler, Playlist), sonst der Suchbegriff.
// Höchstens zehn Einträge, der neueste zuerst; liegt nur im Speicher dieses Geräts.
const RECENT_KEY = 'musikapp.recentSearch';
const RECENT_TYPES = { album: 'Album', artist: 'Künstler', playlist: 'Playlist', genre: 'Genre' };
function readRecent() {
  try {
    const list = JSON.parse(localStorage.getItem(RECENT_KEY) || '[]');
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}
function writeRecent(list) {
  try {
    localStorage.setItem(RECENT_KEY, JSON.stringify(list));
  } catch {
    // Ohne Speicher gibt es keine Liste der letzten Suchen
  }
}
export function rememberSearch(term, view) {
  const entry = RECENT_TYPES[view?.type] ? { type: view.type, id: view.id, name: view.name, imageId: view.imageId || null } : { term };
  const same = (e) => (entry.term ? e.term?.toLowerCase() === entry.term.toLowerCase() : e.id === entry.id);
  writeRecent([entry, ...readRecent().filter((e) => !same(e))].slice(0, 10));
}

// Der Bereich Suche auf dem Handy, bevor etwas eingetippt ist: oben die letzten Suchen, darunter alle Genres
export function SearchHome({ open, onTerm }) {
  const [recent, setRecent] = useState(readRecent);
  const genres = useLoad(() => jf('MusicGenres', { sortBy: 'SortName', fields: 'ItemCounts' }), []);
  // Beim Zurückkommen in die Suche steht der eben geöffnete Treffer schon oben
  useEffect(() => {
    const refresh = () => setRecent(readRecent());
    window.addEventListener('popstate', refresh);
    return () => window.removeEventListener('popstate', refresh);
  }, []);
  // Fehlende Namen und Bilder einmal aus Jellyfin nachtragen und gleich mit speichern
  const missing = missingIds(recent).join(',');
  useEffect(() => {
    if (!missing) return undefined;
    let alive = true;
    jf('Items', { ids: missing })
      .then((data) => {
        if (!alive) return;
        const next = fillRecent(readRecent(), data?.Items || []);
        setRecent(next);
        writeRecent(next);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [missing]);
  const drop = (entry) => {
    const next = recent.filter((e) => e !== entry);
    setRecent(next);
    writeRecent(next);
  };
  const clearAll = () => {
    setRecent([]);
    writeRecent([]);
  };
  return (
    <>
      {recent.length > 0 && (
        <>
          <div className="search-recent-head">
            <h2 className="section-title">Zuletzt gesucht</h2>
            <button className="ghost" onClick={clearAll}>
              Alle löschen
            </button>
          </div>
          <ul className="search-recent">
            {recent.map((entry) => (
              <li key={entry.term ? `t-${entry.term}` : `${entry.type}-${entry.id}`}>
                <button
                  className={entry.type === 'artist' ? 'search-recent-item round' : 'search-recent-item'}
                  onClick={() => (entry.term ? onTerm(entry.term) : open({ type: entry.type, id: entry.id, name: entry.name, imageId: entry.imageId }))}
                >
                  {entry.term ? (
                    <span className="search-recent-icon">
                      <Icon name="search" size={18} />
                    </span>
                  ) : (
                    <Cover id={entry.imageId} size={120} />
                  )}
                  <span className="track-title">
                    <strong>{entry.term || entry.name}</strong>
                    <small>{entry.term ? 'Suche' : RECENT_TYPES[entry.type]}</small>
                  </span>
                </button>
                <button className="icon-btn" onClick={() => drop(entry)} aria-label={`${entry.term || entry.name} aus der Liste entfernen`}>
                  <Icon name="close" size={16} />
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
      {/* Ohne Genres in Jellyfin keine Überschrift über leerer Fläche; ohne letzte Suchen steht dann ein Satz da */}
      {genres.data?.Items.length === 0 ? (
        !recent.length && <p className="widget-note">Such nach Alben, Künstlern und Titeln.</p>
      ) : (
        <>
          <h2 className="section-title">Alle durchsuchen</h2>
          {genres.data ? <GenreTiles genres={genres.data.Items} open={open} /> : <Status error={genres.error} shape="grid" />}
        </>
      )}
    </>
  );
}

// Suche (Handy und PC): oben Filter-Chips, in "Alle" das Top-Ergebnis, vier Songs und je eine Reihe zum Wischen
const SEARCH_CHIPS = [
  ['songs', 'Titel'],
  ['albums', 'Alben'],
  ['artists', 'Künstler'],
  ['playlists', 'Playlists'],
];

// Die Farbe des Covers auf der Karte des Top-Ergebnisses. Wechselt der Treffer beim Tippen, bleibt die alte Farbe
// darunter liegen, bis die neue da ist: kein grauer Blitz dazwischen.
function HitTone({ imageId }) {
  const tint = useTint(imageId);
  const [tones, setTones] = useState({ now: tint, before: null });
  if (tint && tint !== tones.now) setTones({ now: tint, before: tones.now });
  // Ein Treffer ohne Bild hat keine Farbe
  if (!imageId) return null;
  return (
    <>
      {tones.before && <span className="top-result-tone" style={{ background: tones.before }} />}
      {tones.now && <span key={tones.now} className="top-result-tone fresh" style={{ background: tones.now }} />}
    </>
  );
}

// Das große Top-Ergebnis: Antippen öffnet, der grüne Knopf rechts unten spielt (wie die Abspielknöpfe sonst)
function TopResult({ hit, term, songs, open }) {
  const player = usePlayerActions();
  const [state, setState] = useState(null);
  const { kind, item } = hit;
  useEffect(() => setState(null), [item.Id]);
  const track = kind === 'song' ? toTrack(item) : null;
  const imageId = kind === 'song' ? track.imageId : imageOf(item);
  const sub = {
    artist: 'Künstler',
    album: ['Album', item.AlbumArtist].filter(Boolean).join(' · '),
    song: ['Titel', track?.artist].filter(Boolean).join(' · '),
    playlist: 'Playlist',
  }[kind];
  const onOpen = (e) => {
    const from = e.currentTarget.querySelector('.cover');
    if (kind === 'artist' || kind === 'album' || kind === 'playlist') open({ type: kind, id: item.Id, name: item.Name, imageId }, from);
    else if (track.albumId) open({ type: 'album', id: track.albumId, name: item.Album, imageId }, from);
  };
  const play = async () => {
    setState('busy');
    try {
      if (kind === 'song') {
        player.playTracks(songs.map(toTrack), Math.max(0, songs.indexOf(item)), { from: { label: 'Aus der Suche', name: term } });
      } else {
        const data =
          kind === 'artist'
            ? await allArtistSongs(item.Id)
            : kind === 'album'
              ? await jf('Items', { parentId: item.Id, includeItemTypes: 'Audio', sortBy: TRACK_SORT })
              : await jf(`Playlists/${item.Id}/Items`, { limit: 5000 });
        player.playTracks(data.Items.map(toTrack), 0, { from: fromEntry({ type: kind, id: item.Id, name: item.Name }) });
      }
      setState(null);
    } catch {
      setState('failed');
    }
  };
  return (
    <div
      className={kind === 'artist' ? 'top-result round' : 'top-result'}
      onContextMenu={track ? (e) => openContextMenu(e, { atPointer: true }) : undefined}
    >
      {track && <TrackContextMenu track={track} />}
      <button className="top-result-main" onClick={onOpen}>
        <HitTone imageId={imageId} />
        <Cover id={imageId} size={300} />
        <strong>{item.Name}</strong>
        <small>{sub}</small>
      </button>
      <button
        className={state ? `top-result-play ${state}` : 'top-result-play'}
        onClick={play}
        disabled={state === 'busy'}
        aria-label={state === 'failed' ? `${item.Name}: Abspielen hat nicht geklappt, erneut versuchen` : `${item.Name} abspielen`}
      >
        <Icon name="play" size={22} />
      </button>
    </div>
  );
}

function PlaylistRow({ lists, open }) {
  return (
    <div className="grid swipe">
      {lists.map((list) => (
        <button key={list.Id} className="card" onClick={(e) => open({ type: 'playlist', id: list.Id, name: list.Name, imageId: imageOf(list) }, e.currentTarget.querySelector('.cover'))}>
          <PlaylistArt id={list.Id} imageId={imageOf(list)} size={360} />
          <strong>{list.Name}</strong>
          {list.ChildCount != null && <small>{list.ChildCount} Titel</small>}
        </button>
      ))}
    </div>
  );
}

// In "Alle" ein Regal mit Überschrift, in einer gewählten Art nur die Liste
const Block = ({ all, title, children }) => (all ? <Shelf title={title}>{children}</Shelf> : children);

// Alles, was die Suche zu einem Begriff zeigt: Alben, Songs, Künstler, Playlists, Vorschläge
async function searchAll(term) {
  let [albums, songs, albumArtists, playlists, guests] = await Promise.all([
    jf('Items', { searchTerm: term, includeItemTypes: 'MusicAlbum', recursive: true, limit: 12 }),
    jf('Items', { searchTerm: term, includeItemTypes: 'Audio', recursive: true, limit: 30 }),
    jf('Artists/AlbumArtists', { searchTerm: term, limit: 12 }),
    jf('Items', { searchTerm: term, includeItemTypes: 'Playlist', recursive: true, fields: 'ChildCount', limit: 12 }).catch(() => ({ Items: [] })),
    // Alle Künstler mit dem Namen, auch ohne eigenes Album: damit sind Sammeleinträge ("A, B") sicher erkennbar
    jf('Items', { searchTerm: term, includeItemTypes: 'MusicArtist', recursive: true, limit: 60 }).catch(() => ({ Items: [] })),
  ]);
  // Treffer von Jellyfin sofort behalten. Nur bei einer leeren Suche den Katalog heranziehen.
  let fuzzy = false;
  if (![albums, songs, albumArtists, playlists, guests].some((group) => group.Items.length) && searchName(term).compact.length >= 2) {
    const near = await api(`/music/search/fallback?${new URLSearchParams({ q: term })}`).catch(() => null);
    if (near) {
      ({ albums, songs, artists: albumArtists, playlists } = near);
      fuzzy = true;
    }
  }
  // Nie ein Sammeleintrag ("Kanye West, Ty Dolla $ign"): nur Einzelkünstler, dazu Vorschläge (oft zusammen)
  const { artists, suggested } = await singleArtists({ term, artists: [...albumArtists.Items, ...guests.Items], songs: songs.Items, lookup: jf, score: fuzzy ? fuzzySearchScore : undefined }).catch(() => ({ artists: albumArtists.Items.filter((a) => artistParts(a.Name).length < 2), suggested: [] }));
  // Jellyfin sucht Titel nur nach ihrem Namen: "kanye" fand nur "… (feat. Kanye West)". Ist das Top-Ergebnis ein
  // Künstler, kommen wie bei Spotify seine meistgehörten Songs zuerst und seine Alben dazu
  const hit = topResult(term, { artists, albums: albums.Items, songs: songs.Items, playlists: playlists.Items }, fuzzy);
  if (hit?.kind === 'artist') {
    const [own, ownAlbums] = await Promise.all([
      jf('Items', { artistIds: hit.item.Id, includeItemTypes: 'Audio', recursive: true, sortBy: 'PlayCount,SortName', sortOrder: 'Descending', limit: 10 }).catch(() => ({ Items: [] })),
      jf('Items', { albumArtistIds: hit.item.Id, includeItemTypes: 'MusicAlbum', recursive: true, sortBy: 'ProductionYear,SortName', sortOrder: 'Descending', limit: 12 }).catch(() => ({ Items: [] })),
    ]);
    const merge = (first, rest) => [...first, ...rest.filter((item) => !first.some((f) => f.Id === item.Id))];
    albums = { Items: merge(albums.Items, ownAlbums.Items) };
    songs = { Items: merge(own.Items, songs.Items) };
  }
  return { results: [albums, songs, { Items: artists.slice(0, 16) }, playlists, { Items: suggested }], fuzzy };
}

// Die letzten Suchen mit Ergebnis und gewähltem Chip: Wer einen Treffer öffnet und zurückgeht, sieht sofort
// dieselben Ergebnisse am selben Chip (die Ebene scrollt dann an ihre alte Stelle), statt 1,6 s Platzhalter und "Alle"
const searchSeen = new Map();
const SEARCH_SEEN = 6;
function seeSearch(term, change) {
  const entry = { ...searchSeen.get(term), ...change };
  searchSeen.delete(term);
  searchSeen.set(term, entry);
  if (searchSeen.size > SEARCH_SEEN) searchSeen.delete(searchSeen.keys().next().value);
}

// Beim ersten Laden steht schon da, was gleich kommt: Chips, Top-Ergebnis, Titelzeilen
function SearchSkeleton() {
  return (
    <>
      <p className="sr-only" role="status">
        Lädt …
      </p>
      <div className="sp-wait" aria-hidden="true">
        <div className="sp-wait-chips">
          <i />
          <i />
          <i />
          <i />
        </div>
        <div className="sp-wait-top">
          <div className="sp-wait-card">
            <i />
            <b />
            <b />
          </div>
          <div className="sp-wait-rows">
            {[0, 1, 2, 3].map((n) => (
              <span key={n}>
                <i />
                <b />
                <b />
              </span>
            ))}
          </div>
        </div>
      </div>
    </>
  );
}

// Nichts gefunden: sagen, was los ist, und den nächsten Schritt anbieten
function SearchEmpty({ term, onRequest }) {
  return (
    <div className="sp-none">
      <h2>In deiner Bibliothek gibt es nichts zu „{term}“.</h2>
      <p>Schau nach der Schreibweise oder frag die Musik für den Server an.</p>
      <button className="secondary" onClick={onRequest}>
        Bei Lidarr anfragen
      </button>
    </div>
  );
}

// Ansage am Ende der Treffer: Dauert die nächste Antwort länger, werden die alten blasser. Dafür trägt die Ansicht darum
// (.pane) so lange die Klasse sp-waits (start-plus.css); Music.jsx ändert die Klassen dieser Ansicht nie.
function SearchBusy() {
  const mark = useRef(null);
  useLayoutEffect(() => {
    const pane = mark.current.parentElement;
    pane.classList.add('sp-waits');
    return () => pane.classList.remove('sp-waits');
  }, []);
  return (
    <p ref={mark} className="sr-only" role="status">
      Sucht …
    </p>
  );
}

export function Search({ term: typed, open, onRequest, spotifyFirst }) {
  const { data: loaded, error } = useLoad(
    async () => {
      // Der Begriff bleibt am Ergebnis: So ist immer klar, wozu die gezeigten Treffer gehören
      const result = { ...(await searchAll(typed)), term: typed };
      seeSearch(typed, { data: result });
      return result;
    },
    [typed],
    undefined,
    0,
    () => searchSeen.get(typed)?.data
  );
  // Beim Weitertippen bleiben die letzten Treffer stehen, bis die neuen da sind (kein Flackern über Platzhalter)
  const [last, setLast] = useState(null);
  if (loaded && loaded !== last) setLast(loaded);
  const data = loaded || (error ? null : last);
  const waiting = Boolean(data) && data.term !== typed;
  // Alles Folgende beschreibt die gezeigten Treffer, nicht das, was gerade getippt wird
  const term = data ? data.term : typed;
  // Der gewählte Chip gehört zu seinem Suchbegriff; ein neuer beginnt bei „Alle“ (oder beim gemerkten Chip)
  const [picked, setPicked] = useState(null);
  const chip = (picked?.term === term ? picked.chip : searchSeen.get(term)?.chip) || 'all';
  const setChip = (id) => {
    setPicked({ term, chip: id });
    seeSearch(term, { chip: id });
  };
  const fromSpotify = (
    <Suspense fallback={null}>
      <SpotifySearch term={typed} open={open} ui={SPOTIFY_UI} first={spotifyFirst} />
    </Suspense>
  );
  if (!data) {
    return (
      <>
        {spotifyFirst && fromSpotify}
        {error ? <Status error={error} /> : <SearchSkeleton />}
      </>
    );
  }
  const [albums, songs, found0, playlists, suggested] = data.results.map((d) => d.Items);
  // Die Künstler-Reihe: erst die Treffer, dann Vorschläge; das Top-Ergebnis kommt nur aus den Treffern
  const artists = [...found0, ...suggested];
  const busy = waiting && <SearchBusy />;
  if (!albums.length && !songs.length && !artists.length && !playlists.length) {
    return (
      <>
        {spotifyFirst && fromSpotify}
        <SearchEmpty term={term} onRequest={onRequest} />
        {!spotifyFirst && fromSpotify}
        {busy}
      </>
    );
  }
  const found = { songs, albums, artists, playlists };
  const chips = SEARCH_CHIPS.filter(([id]) => found[id].length > 0);
  // Ein Chip, für den es nach einer neuen Suche nichts mehr gibt, zählt als "Alle"
  const shown = chips.some(([id]) => id === chip) ? chip : 'all';
  const all = shown === 'all';
  const hit = all ? topResult(term, { ...found, artists: found0 }, data.fuzzy) : null;
  const from = { label: 'Aus der Suche', name: term };
  return (
    <>
      {chips.length > 1 && (
        <div className="tabs shelf search-chips" role="group" aria-label="Suchergebnisse filtern">
          {[['all', 'Alle'], ...chips].map(([id, label]) => (
            <button key={id} aria-pressed={shown === id} onClick={() => setChip(id)}>
              {label}
            </button>
          ))}
        </div>
      )}
      {all && spotifyFirst && fromSpotify}
      {all && spotifyFirst && <h2 className="section-title">In deiner Bibliothek</h2>}
      {/* PC: Top-Ergebnis und Songs nebeneinander (pages-polish.css); auf Handy und Tablet ist die Hülle unsichtbar */}
      <div className={hit && songs.length > 0 ? 'search-top has-songs' : 'search-top'}>
        {hit && (
          <>
            <h2 className="section-title">Top-Ergebnis</h2>
            <TopResult hit={hit} term={term} songs={songs} open={open} />
          </>
        )}
        {(all || shown === 'songs') && songs.length > 0 && (
          <>
            <h2 className="section-title">Titel</h2>
            <TrackList items={all ? songs.slice(0, 4) : songs} context={all ? songs : undefined} showAlbum from={from} />
          </>
        )}
      </div>
      {(all || shown === 'artists') && artists.length > 0 && (
        <Block all={all} title="Künstler">
          {all ? <ArtistRow artists={artists} open={open} /> : <ArtistGrid artists={artists} open={open} />}
        </Block>
      )}
      {(all || shown === 'albums') && albums.length > 0 && (
        <Block all={all} title="Alben">
          <AlbumGrid albums={albums} open={open} swipe={all} />
        </Block>
      )}
      {(all || shown === 'playlists') && playlists.length > 0 && (
        <Block all={all} title="Playlists">
          <PlaylistRow lists={playlists} open={open} />
        </Block>
      )}
      {all && !spotifyFirst && fromSpotify}
      <RequestHint onRequest={onRequest} />
      {busy}
    </>
  );
}
