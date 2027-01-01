// Startseite (Entdecken) und Verlauf
import { Suspense, useEffect, useRef, useState } from 'react';
import { cover, jf } from '../../api.js';
import { store, stored } from '../../player/storage.js';
import { afterFirstScreenIn, firstScreenWhenCoversSettled, useAfterFirstScreen } from '../../startGate.js';
import { Icon } from '../../icons.jsx';
import { MixArt } from '../../MixArt.jsx';
import { FriendActivity } from '../../FriendActivity.jsx';
import WeekReminder from '../../WeekReminder.jsx';
import { useNarrow } from '../../narrow.js';
import { QuickTiles, Shelf, TileOpen } from '../../HomeShelf.jsx';
import { toTrack, usePlayerActions, usePlayerValue } from '../../player.jsx';
import { useHeardVersion } from '../../heardPlays.js';
import { albumOfPlaying, mergeRecent, putFirst } from '../../recentAlbums.js';
import { useTablet } from '../../tablet.js';
import { useJf, useReturns } from './loading.jsx';
import { imageOf, Status, PLAYED } from './shared.jsx';
import { PlaylistSheet } from './PlaylistDialogs.jsx';
import { AlbumGrid } from './Grids.jsx';
import { TrackList } from './TrackList.jsx';
import { DiscoverShelves, Recommendations } from './lazy.js';
import { PlainHead } from './DetailHead.jsx';
import { PlayButtons } from './PlayButtons.jsx';
import { useLibrary } from '../../library.js';
import { dayKey } from '../../format.js';
import { pickMixCover } from '../../mixCovers.js';
import { followedArtists, newFromArtists } from '../../newReleases.js';
import { MoodButtons } from '../../MoodButtons.jsx';
import { mixItems } from '../../taste.js';

// Aus den zuletzt gehörten Titeln die Alben ableiten, jedes nur einmal
function albumsOf(tracks) {
  const seen = new Set();
  const albums = [];
  for (const t of tracks) {
    if (!t.AlbumId || seen.has(t.AlbumId)) continue;
    seen.add(t.AlbumId);
    albums.push({ Id: t.AlbumId, Name: t.Album, AlbumArtist: t.AlbumArtist, ImageTags: t.AlbumPrimaryImageTag ? { Primary: t.AlbumPrimaryImageTag } : {} });
  }
  return albums;
}

const AUDIO = { includeItemTypes: 'Audio', recursive: true };
const MIXES = [
  { id: 'favorites', name: 'Favoriten-Mix', blurb: 'Alles mit Herz, gemischt', query: { ...AUDIO, isFavorite: true, sortBy: 'Random' } },
  { id: 'top', name: 'Dauerbrenner', blurb: 'Was du am meisten hörst', query: { ...AUDIO, filters: 'IsPlayed', sortBy: 'PlayCount', sortOrder: 'Descending' }, shuffle: true },
  { id: 'unplayed', name: 'Noch nie gehört', blurb: 'Bisher ungespielt', query: { ...AUDIO, filters: 'IsUnplayed', sortBy: 'Random' } },
  { id: 'new', name: 'Neu dabei', blurb: 'Zuletzt hinzugefügte Titel', query: { ...AUDIO, sortBy: 'DateCreated', sortOrder: 'Descending' }, shuffle: true },
  { id: 'random', name: 'Quer durch', blurb: 'Zufällig aus allem', query: { ...AUDIO, sortBy: 'Random' } },
];

// Welche Mischungen beim letzten Mal etwas enthielten: So steht die Reihe sofort richtig da, die Prüfung
// (fünf Abfragen) kommt erst nach dem ersten Bildschirm und frischt den Stand nur auf
const MIXES_KEY = 'musikapp.mixesFilled';
// Welches Cover jeder Mix heute trägt: { day, ids: { favorites: AlbumId, … } }
const COVERS_KEY = 'musikapp.mixCovers';
const keptCovers = () => {
  const kept = stored(COVERS_KEY, null);
  return kept && typeof kept.ids === 'object' && kept.ids ? kept : { day: '', ids: {} };
};

// Fertige Mischungen zum Sofort-Abspielen, jede mit ihrem eigenen Zeichen (MixArt.jsx)
function Mixes() {
  const player = usePlayerActions();
  // Leere Mischungen (etwa ohne einen einzigen Favoriten) bleiben weg: false heißt leer
  const [filled, setFilled] = useState(() => stored(MIXES_KEY, {}));
  // Das Cover von zuletzt steht sofort da; am nächsten Tag bekommt jeder Mix ein neues
  const [covers, setCovers] = useState(() => keptCovers().ids);
  const [busy, setBusy] = useState(null);
  const [problem, setProblem] = useState(null);

  useEffect(() => {
    let alive = true;
    const known = { ...filled };
    const today = dayKey();
    const kept = keptCovers();
    const ids = kept.day === today ? { ...kept.ids } : {};
    // Nacheinander statt alle auf einmal: Die Prüfung ist nicht eilig
    const check = async () => {
      for (const mix of MIXES) {
        if (!alive) return;
        try {
          const data = await jf('Items', { ...mix.query, limit: ids[mix.id] ? 1 : 12 });
          if (!alive) return;
          known[mix.id] = data.Items.length > 0;
          setFilled((current) => (current[mix.id] === known[mix.id] ? current : { ...current, [mix.id]: known[mix.id] }));
          store(MIXES_KEY, known);
          const coverId = ids[mix.id] || pickMixCover(data.Items, Object.values(ids));
          if (!coverId) continue;
          ids[mix.id] = coverId;
          store(COVERS_KEY, { day: today, ids });
          setCovers((current) => (current[mix.id] === coverId ? current : { ...current, [mix.id]: coverId }));
        } catch {
          // Ohne Antwort bleibt der gemerkte Stand
        }
      }
    };
    const cancel = afterFirstScreenIn(200, check);
    return () => {
      alive = false;
      cancel();
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const play = async (mix) => {
    setBusy(mix.id);
    try {
      // Übersprungenes kommt seltener, Wiedergaben aus Jams zählen nicht (taste.js)
      const items = await mixItems(async (limit) => (await jf('Items', { ...mix.query, limit })).Items, 80, { top: mix.id === 'top' });
      const tracks = items.map(toTrack);
      if (mix.shuffle) tracks.sort(() => Math.random() - 0.5);
      player.playTracks(tracks, 0, { shuffle: false, from: { label: 'Aus dem Mix', name: mix.name } });
      setProblem(null);
    } catch (err) {
      setProblem(err.message);
    } finally {
      setBusy(null);
    }
  };

  const shown = MIXES.filter((mix) => filled[mix.id] !== false);
  if (!shown.length) return null;
  return (
    <>
      <Shelf title="Mixe für dich" size="mixes">
      <div className="mixes">
        {shown.map((mix) => (
          <button key={mix.id} className="mix" onClick={() => play(mix)} disabled={busy === mix.id}>
            <span className="mix-art">
              <MixArt id={mix.id} coverId={covers[mix.id]} />
              <span className="mix-play">
                <Icon name="play" size={20} />
              </span>
            </span>
            <strong>{mix.name}</strong>
            <small>{mix.blurb}</small>
          </button>
        ))}
      </div>
      </Shelf>
      {problem && <p className="error" role="alert">{problem}</p>}
    </>
  );
}

// Schnellzugriff oben auf der Startseite (Handy), wie bei Spotify: kleine Kacheln in zwei Spalten mit den
// Playlists und den zuletzt gehörten Alben
function QuickAccess({ albums, open }) {
  const narrow = useNarrow();
  const lists = useJf('Items', { includeItemTypes: 'Playlist', recursive: true, sortBy: 'DatePlayed,SortName', sortOrder: 'Descending', limit: 3 }, [], true);
  const tiles = [
    ...(lists.data?.Items || []).map((list) => ({ type: 'playlist', id: list.Id, name: list.Name, imageId: imageOf(list) })),
    ...albums.map((album) => ({ type: 'album', id: album.Id, name: album.Name, imageId: imageOf(album) })),
  ];
  // Am PC eigene Kacheln mit Abspielknopf (HomeShelf.jsx)
  if (!narrow) return tiles.length ? <QuickTiles tiles={tiles} open={open} /> : null;
  // Immer volle Reihen: 8, 6, 4 oder 2 Kacheln
  const shown = tiles.slice(0, Math.min(8, tiles.length - (tiles.length % 2)));
  if (!shown.length) return null;
  return (
    <div className="quick">
      {shown.map((tile) => (
        <TileOpen key={`${tile.type}-${tile.id}`} className="quick-tile" tile={tile} open={open} />
      ))}
    </div>
  );
}

// „Mal wieder hören“: Die Auswahl, die beim letzten Mal vorab geholt wurde, steht sofort da und ihre Cover liegen schon im
// Zwischenspeicher des Browsers. Erst nach dem ersten Bildschirm wird die nächste Auswahl geholt, gemerkt und ihre Cover
// vorgeladen (so sind sie beim nächsten Start da). Ohne gemerkte Auswahl (erster Start) wird sie wie bisher gleich geholt.
const RANDOM_KEY = 'musikapp.nextRandomAlbums';
const RANDOM_QUERY = { includeItemTypes: 'MusicAlbum', recursive: true, sortBy: 'Random', limit: 12 };
// Größe der Albumkarte (AlbumGrid in Grids.jsx): Die Adresse muss genau die der Karte sein, sonst hilft das Vorladen nicht
const CARD_COVER = 360;
const keptRandom = () => {
  const kept = stored(RANDOM_KEY, null);
  return Array.isArray(kept?.Items) && kept.Items.length ? kept : null;
};
function preloadCovers(items, alive) {
  const queue = items.map(imageOf).filter(Boolean);
  // Zwei Bilder gleichzeitig: Die Verbindungen zum Server sind knapp
  const next = () => {
    const id = queue.shift();
    if (!id || !alive()) return;
    const url = cover(id, CARD_COVER);
    if (!url) return next();
    const img = new Image();
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      next();
    };
    const timer = setTimeout(finish, 4000);
    img.onload = finish;
    img.onerror = finish;
    img.src = url;
    return undefined;
  };
  next();
  next();
}
function useRandomAlbums() {
  const [state, setState] = useState(() => {
    const kept = keptRandom();
    return kept ? { data: kept, error: null, fresh: true } : { data: null, error: null, fresh: false };
  });
  const hadKept = useRef(state.data !== null);
  useEffect(() => {
    let alive = true;
    if (!hadKept.current) {
      jf('Items', RANDOM_QUERY)
        .then((data) => alive && setState({ data, error: null, fresh: true }))
        .catch((err) => alive && setState({ data: null, error: err.message, fresh: true }));
    }
    const cancel = afterFirstScreenIn(700, () => {
      jf('Items', RANDOM_QUERY)
        .then((next) => {
          if (!alive || !next.Items?.length) return;
          store(RANDOM_KEY, next);
          preloadCovers(next.Items, () => alive);
        })
        .catch(() => {});
    });
    return () => {
      alive = false;
      cancel();
    };
  }, []);
  return state;
}

// Die Alben, die seit dem Öffnen der Startseite angespielt wurden, neuestes zuerst
function useNowPlayingAlbum() {
  const albumId = usePlayerValue((p) => p.track?.albumId);
  const album = usePlayerValue((p) => p.track?.album);
  const artist = usePlayerValue((p) => p.track?.mainArtist);
  const imageId = usePlayerValue((p) => p.track?.imageId);
  const local = usePlayerValue((p) => p.track?.local);
  const spotify = usePlayerValue((p) => p.track?.spotify);
  const [list, setList] = useState([]);
  useEffect(() => {
    const next = albumOfPlaying({ albumId, album, mainArtist: artist, imageId, local, spotify });
    if (next) setList((old) => putFirst(old, next));
  }, [albumId, album, artist, imageId, local, spotify]);
  return list;
}

// Neu von deinen Künstlern (wie Spotifys Release Radar): Alben gefolgter Künstler, die in den letzten Wochen auf den
// Server kamen (newReleases.js). Ohne gefolgte Künstler oder ohne Neues bleibt das Regal weg.
function NewFromArtists({ open }) {
  const artists = followedArtists(useLibrary());
  const key = artists.join(',');
  const query = { includeItemTypes: 'MusicAlbum', recursive: true, artistIds: key, sortBy: 'DateCreated', sortOrder: 'Descending', fields: 'DateCreated', limit: 40 };
  const found = useJf('Items', key ? query : { ...query, limit: 0 }, [key], true);
  const albums = key ? newFromArtists(found.data?.Items, artists).slice(0, 12) : [];
  if (!albums.length) return null;
  return (
    <Shelf title="Neu von deinen Künstlern" size="medium">
      <AlbumGrid albums={albums} open={open} swipe />
    </Shelf>
  );
}

export function Discover({ open, onRequest }) {
  // Handy und Tablet: auf der Startseite nur eigene Musik, keine Vorschläge zum Anfragen
  const narrow = useNarrow();
  const tablet = useTablet();
  const latest = useJf('Items', { includeItemTypes: 'MusicAlbum', recursive: true, sortBy: 'DateCreated', sortOrder: 'Descending', limit: 12 }, [], true);
  const random = useRandomAlbums();
  // Die Startseite bleibt beim Wechseln der Reiter offen (Music.jsx): Ohne Neuladen stünde „Zuletzt gehört“ bis zum
  // nächsten Start auf dem alten Stand. Neu geholt wird nach jedem gehörten Titel und wenn das Fenster wieder vorn ist.
  const refresh = useHeardVersion() + useReturns(true);
  const recent = useJf('Items', { ...PLAYED, sortBy: 'DatePlayed', limit: 80 }, [], true, refresh);
  // Das laufende Album steht sofort vorn, ohne auf Jellyfin zu warten (recentAlbums.js)
  const playing = useNowPlayingAlbum();
  const top = useJf('Items', { ...PLAYED, sortBy: 'PlayCount', limit: 8 }, [], true);
  // Der erste Bildschirm steht, wenn die vier Hauptabfragen durch sind und die sichtbaren Cover geladen oder gescheitert
  // sind (startGate.js): Danach startet, was dafür nicht nötig war
  const late = useAfterFirstScreen(1200);
  // Gespeicherter Stand genügt (er steht dann schon); ohne ihn zählt die Antwort. Die frischen Listen folgen danach.
  const have = (q) => Boolean(q.data || q.error);
  const settled = have(latest) && have(recent) && have(top) && have(random);
  useEffect(() => (settled ? firstScreenWhenCoversSettled() : undefined), [settled]);
  if (latest.error) return <Status error={latest.error} />;
  if (!latest.data) return <Status shape="grid" />;
  if (!latest.data.Items.length) return <Status empty="Die Musikbibliothek in Jellyfin ist noch leer." />;
  const recentAlbums = recent.data || playing.length ? mergeRecent(playing, recent.data ? albumsOf(recent.data.Items) : []).slice(0, 12) : [];
  return (
    <>
      {recentAlbums.length > 0 && <QuickAccess albums={recentAlbums} open={open} />}
      <MoodButtons />
      <WeekReminder />
      <Mixes />
      <Suspense fallback={null}>
        <FriendActivity Frame={PlaylistSheet} open={open} title="Was deine Freunde hören" />
      </Suspense>
      {recentAlbums.length > 0 && (
        <Shelf title="Zuletzt gehört" size="small">
          <AlbumGrid albums={recentAlbums} open={open} swipe />
        </Shelf>
      )}
      {top.data?.Items.length > 0 && (
        <section className="sp-shelf sp-top">
          <h2 className="section-title">Am häufigsten gehört</h2>
          <TrackList items={top.data.Items} showAlbum showPlays from={{ label: 'Von der Startseite', name: 'Am häufigsten gehört' }} />
        </section>
      )}
      <NewFromArtists open={open} />
      <Shelf title="Neu hinzugefügt" size="large">
        <AlbumGrid albums={latest.data.Items} open={open} swipe />
      </Shelf>
      {random.data?.Items.length > 0 && (
        <Shelf title="Mal wieder hören" size="medium">
          <AlbumGrid albums={random.data.Items} open={open} swipe />
        </Shelf>
      )}
      {late && (
        <Suspense fallback={null}>
          <DiscoverShelves open={open} />
          <Recommendations open={open} onRequest={onRequest} ownOnly={narrow || tablet} />
        </Suspense>
      )}
    </>
  );
}

// Zuletzt gehört (aus dem Seitenmenü am Handy): die letzten Titel, der neueste zuerst
export function History() {
  // Gemerkter Stand sofort, frischer folgt still; nach jedem gehörten Titel und beim Zurückkehren neu
  const refresh = useHeardVersion() + useReturns(true);
  const { data, error } = useJf('Items', { ...PLAYED, sortBy: 'DatePlayed', limit: 150 }, [], false, refresh);
  return (
    <>
      <PlainHead title="Zuletzt gehört" meta={data ? `${data.Items.length} Titel` : 'Titel'}>
        <PlayButtons items={data?.Items || []} from={{ label: 'Aus deinem Verlauf', name: 'Zuletzt gehört' }} />
      </PlainHead>
      {data ? data.Items.length ? <TrackList items={data.Items} showAlbum from={{ label: 'Aus deinem Verlauf', name: 'Zuletzt gehört' }} /> : <Status empty="Du hast noch nichts gehört." /> : <Status error={error} />}
    </>
  );
}
