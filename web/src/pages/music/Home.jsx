// Startseite (Entdecken) und Verlauf
import { Suspense, useEffect, useState } from 'react';
import { jf } from '../../api.js';
import { Icon } from '../../icons.jsx';
import { Cover } from '../../Cover.jsx';
import { MixArt } from '../../MixArt.jsx';
import { FriendActivity } from '../../FriendActivity.jsx';
import WeekReminder from '../../WeekReminder.jsx';
import { useNarrow } from '../../narrow.js';
import { QuickTiles, Shelf } from '../../HomeShelf.jsx';
import { toTrack, usePlayerActions } from '../../player.jsx';
import { useTablet } from '../../tablet.js';
import { useLoad, useJf } from './loading.jsx';
import { imageOf, Status, PLAYED } from './shared.jsx';
import { PlaylistSheet } from './PlaylistDialogs.jsx';
import { AlbumGrid } from './Grids.jsx';
import { TrackList } from './TrackList.jsx';
import { Recommendations } from './lazy.js';
import { PlayButtons } from './PlayButtons.jsx';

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

// Fertige Mischungen zum Sofort-Abspielen, jede mit ihrem eigenen Zeichen (MixArt.jsx)
function Mixes() {
  const player = usePlayerActions();
  // Leere Mischungen (etwa ohne einen einzigen Favoriten) bleiben weg: false heißt leer
  const [filled, setFilled] = useState({});
  const [busy, setBusy] = useState(null);
  const [problem, setProblem] = useState(null);

  useEffect(() => {
    let alive = true;
    for (const mix of MIXES) {
      jf('Items', { ...mix.query, limit: 1 })
        .then((data) => alive && setFilled((current) => ({ ...current, [mix.id]: data.Items.length > 0 })))
        .catch(() => {});
    }
    return () => {
      alive = false;
    };
  }, []);

  const play = async (mix) => {
    setBusy(mix.id);
    try {
      const data = await jf('Items', { ...mix.query, limit: 80 });
      const tracks = data.Items.map(toTrack);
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
      <Shelf title="Mixe für dich">
      <div className="mixes">
        {shown.map((mix) => (
          <button key={mix.id} className="mix" onClick={() => play(mix)} disabled={busy === mix.id}>
            <span className="mix-art">
              <MixArt id={mix.id} />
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
  const lists = useLoad(() => jf('Items', { includeItemTypes: 'Playlist', recursive: true, sortBy: 'DatePlayed,SortName', sortOrder: 'Descending', limit: 3 }), []);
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
        <button key={`${tile.type}-${tile.id}`} className="quick-tile" onClick={(e) => open(tile, e.currentTarget.querySelector('.cover'))}>
          <Cover id={tile.imageId} size={120} />
          <span>{tile.name}</span>
        </button>
      ))}
    </div>
  );
}

export function Discover({ open, onRequest, onWeek }) {
  // Handy und Tablet: auf der Startseite nur eigene Musik, keine Vorschläge zum Anfragen
  const narrow = useNarrow();
  const tablet = useTablet();
  const latest = useJf('Items', { includeItemTypes: 'MusicAlbum', recursive: true, sortBy: 'DateCreated', sortOrder: 'Descending', limit: 12 });
  const random = useJf('Items', { includeItemTypes: 'MusicAlbum', recursive: true, sortBy: 'Random', limit: 12 });
  const recent = useJf('Items', { ...PLAYED, sortBy: 'DatePlayed', limit: 80 });
  const top = useJf('Items', { ...PLAYED, sortBy: 'PlayCount', limit: 8 });
  if (latest.error) return <Status error={latest.error} />;
  if (!latest.data) return <Status shape="grid" />;
  if (!latest.data.Items.length) return <Status empty="Die Musikbibliothek in Jellyfin ist noch leer." />;
  const recentAlbums = recent.data ? albumsOf(recent.data.Items).slice(0, 12) : [];
  return (
    <>
      {recent.data && <QuickAccess albums={recentAlbums} open={open} />}
      <WeekReminder onOpen={onWeek} />
      <Mixes />
      <Suspense fallback={null}>
        <FriendActivity Frame={PlaylistSheet} open={open} title="Was deine Freunde hören" />
      </Suspense>
      {recentAlbums.length > 0 && (
        <Shelf title="Zuletzt gehört">
          <AlbumGrid albums={recentAlbums} open={open} swipe />
        </Shelf>
      )}
      {top.data?.Items.length > 0 && (
        <>
          <h2 className="section-title">Am häufigsten gehört</h2>
          <TrackList items={top.data.Items} showAlbum showPlays from={{ label: 'Von der Startseite', name: 'Am häufigsten gehört' }} />
        </>
      )}
      <Shelf title="Neu hinzugefügt">
        <AlbumGrid albums={latest.data.Items} open={open} swipe />
      </Shelf>
      {random.data?.Items.length > 0 && (
        <Shelf title="Mal wieder hören">
          <AlbumGrid albums={random.data.Items} open={open} swipe />
        </Shelf>
      )}
      <Suspense fallback={null}>
        <Recommendations open={open} onRequest={onRequest} ownOnly={narrow || tablet} />
      </Suspense>
    </>
  );
}

// Zuletzt gehört (aus dem Seitenmenü am Handy): die letzten Titel, der neueste zuerst
export function History() {
  const { data, error } = useLoad(() => jf('Items', { ...PLAYED, sortBy: 'DatePlayed', limit: 150 }), []);
  return (
    <>
      <header className="detail plain dd-head">
        <div>
          <h1>Zuletzt gehört</h1>
          <p className="detail-meta">{data ? `${data.Items.length} Titel` : 'Titel'}</p>
          {data && <p className="dd-meta">{data.Items.length} Titel</p>}
          <PlayButtons items={data?.Items || []} from={{ label: 'Aus deinem Verlauf', name: 'Zuletzt gehört' }} />
        </div>
      </header>
      {data ? data.Items.length ? <TrackList items={data.Items} showAlbum from={{ label: 'Aus deinem Verlauf', name: 'Zuletzt gehört' }} /> : <Status empty="Du hast noch nichts gehört." /> : <Status error={error} />}
    </>
  );
}
