import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { api, cover, jf } from '../api.js';
import { clock } from '../format.js';
import { Icon } from '../icons.jsx';
import { Cover } from '../Cover.jsx';
import Menu from '../Menu.jsx';
import Dialog from '../Dialog.jsx';
import Requests, { MissingAlbums } from './Requests.jsx';
import Stats from './Stats.jsx';
import Import, { loadLibrary, openImport } from './Import.jsx';
import { matcher } from '../importLib.js';
import { Recommendations } from './Lastfm.jsx';
import { ambientFrom, toTrack, usePlayer } from '../player.jsx';
import { openInMusic, takeMusicView } from '../musicNav.js';
import { THEMES, applyTheme, currentTheme } from '../theme.js';

const PAGE = 60;
const TRACK_SORT = 'ParentIndexNumber,IndexNumber,SortName';
const imageOf = (item) => (item.ImageTags?.Primary ? item.Id : null);

function useLoad(loader, deps) {
  const [state, setState] = useState({ data: null, error: null });
  useEffect(() => {
    let alive = true;
    setState({ data: null, error: null });
    loader()
      .then((data) => alive && setState({ data, error: null }))
      .catch((err) => alive && setState({ data: null, error: err.message }));
    return () => {
      alive = false;
    };
  }, deps); // eslint-disable-line react-hooks/exhaustive-deps
  return state;
}

// Lange Listen wachsen beim Scrollen stückweise, statt tausend Einträge auf einmal aufzubauen
const CHUNK = 150;
function useChunked(items) {
  const [count, setCount] = useState(CHUNK);
  const sentinel = useRef(null);
  const total = items.length;
  useEffect(() => setCount(CHUNK), [total]);
  useEffect(() => {
    const node = sentinel.current;
    if (!node || count >= total) return undefined;
    const observer = new IntersectionObserver(
      (entries) => entries.some((e) => e.isIntersecting) && setCount((c) => Math.min(c + CHUNK, total)),
      { rootMargin: '800px' }
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [count, total]);
  return { shown: count >= total ? items : items.slice(0, count), more: count < total ? <div ref={sentinel} className="list-more" /> : null };
}

const Status = ({ error, empty }) => <p className="widget-note">{error || empty || 'Lädt …'}</p>;

function Connect({ server: suggested, onConnected }) {
  const [server, setServer] = useState(suggested || '');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const [found, setFound] = useState([]);

  // Jellyfin-Server im Heimnetz suchen; ein einzelner Fund füllt das leere Feld gleich aus
  useEffect(() => {
    let alive = true;
    api('/music/discover')
      .then((data) => {
        if (!alive) return;
        setFound(data.servers);
        if (data.servers.length === 1) setServer((current) => current || data.servers[0].address);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api('/music/connect', { method: 'POST', body: { server, username, password } });
      onConnected();
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  };

  return (
    <div className="page">
      <form className="connect" onSubmit={submit}>
        <h1>
          Musik aus <em>Jellyfin</em>
        </h1>
        <p className="dim">
          Einmal mit deinem Jellyfin-Konto verbinden. Die App merkt sich nur den Zugangsschlüssel, den Jellyfin
          ausstellt, nicht das Passwort.
        </p>
        <label>
          Adresse des Jellyfin-Servers
          <input value={server} onChange={(e) => setServer(e.target.value)} placeholder="http://192.168.1.50:8096" inputMode="url" required />
        </label>
        {found.some((entry) => entry.address !== server) && (
          <div className="connect-found">
            <span className="dim">Im Heimnetz gefunden:</span>
            {found
              .filter((entry) => entry.address !== server)
              .map((entry) => (
                <button key={entry.address} type="button" className="secondary" onClick={() => setServer(entry.address)} title={entry.address}>
                  {entry.name}
                </button>
              ))}
          </div>
        )}
        <label>
          Jellyfin-Benutzername
          <input value={username} onChange={(e) => setUsername(e.target.value)} autoComplete="username" required />
        </label>
        <label>
          Jellyfin-Passwort
          <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" />
        </label>
        {error && <p className="error" role="alert">{error}</p>}
        <button className="primary" disabled={busy}>
          Verbinden
        </button>
      </form>
    </div>
  );
}

function AlbumGrid({ albums, open }) {
  const { track, playing, playTracks } = usePlayer();
  const playAlbum = async (album) => {
    try {
      const data = await jf('Items', { parentId: album.Id, includeItemTypes: 'Audio', sortBy: 'ParentIndexNumber,IndexNumber,SortName' });
      playTracks(data.Items.map(toTrack));
    } catch {
      // Ohne Antwort bleibt alles, wie es war; das Album lässt sich weiter öffnen
    }
  };
  return (
    <div className="grid">
      {albums.map((album) => (
        <div key={album.Id} className="card-wrap">
        <button className="card" onClick={() => open({ type: 'album', id: album.Id })}>
          <span className="card-art">
            <Cover id={imageOf(album)} size={360} />
            {track?.albumId === album.Id && (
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
        <button className="card-play" onClick={() => playAlbum(album)} aria-label={`${album.Name} abspielen`}>
          <Icon name="play" size={18} />
        </button>
        </div>
      ))}
    </div>
  );
}

// Öffnet die Auswahl "Zur Playlist hinzufügen" für einen oder mehrere Titel
const addToPlaylist = (tracks) => window.dispatchEvent(new CustomEvent('hub:add-to-playlist', { detail: tracks }));

function TrackList({ items, numbered, showAlbum, showPlays, plays, context, onRemove }) {
  const player = usePlayer();
  // Einträge mit Missing stehen nur als Platzhalter in der Liste (fehlende Titel einer importierten Playlist)
  const tracks = items.map((item) => (item.Missing ? null : toTrack(item)));
  const playable = items.filter((item) => !item.Missing);
  const place = new Map(playable.map((item, i) => [item, i]));
  // Gehört die Liste zu einer größeren Reihenfolge, spielt ein Klick diese ab und beginnt beim gewählten Titel
  const queue = context ? context.map(toTrack) : playable.map(toTrack);
  const offset = context ? Math.max(0, context.indexOf(items[0])) : 0;
  const { shown, more } = useChunked(items);
  return (
    <>
    <ol className="tracks">
      {shown.map((item, i) => {
        if (item.Missing) {
          return (
            <li key={`missing-${i}`} className="missing">
              <div className={showAlbum ? 'track with-cover' : 'track'}>
                <span className="track-no mono">{i + 1}</span>
                {showAlbum && <Cover id={null} size={96} />}
                <span className="track-title">
                  <strong>{item.Name}</strong>
                  <small>{item.Artist}</small>
                </span>
                <span className="track-missing">Nicht vorhanden</span>
              </div>
            </li>
          );
        }
        const current = player.track?.id === item.Id;
        return (
          <li
            key={`${item.Id}-${i}`}
            className={current ? 'on' : ''}
            onContextMenu={(e) => {
              e.preventDefault();
              e.currentTarget.querySelector('.menu')?.showPopover();
            }}
          >
            <button className={['track', showAlbum && 'with-cover', showPlays && 'with-plays'].filter(Boolean).join(' ')} onClick={() => player.playTracks(queue, offset + place.get(item))}>
              <span className="track-no mono">
                {current && player.playing ? <span className="eq" role="img" aria-label="läuft"><i /><i /><i /></span> : numbered ? (item.IndexNumber ?? i + 1) : i + 1}
              </span>
              {showAlbum && <Cover id={tracks[i].imageId} size={96} />}
              <span className="track-title">
                <strong>{item.Name}</strong>
                <small>{[tracks[i].artist, showAlbum && item.Album].filter(Boolean).join(' · ')}</small>
              </span>
              {showPlays && (
                <span className="track-plays mono" title={`${plays?.[item.Id] ?? item.UserData?.PlayCount ?? 0}-mal gehört`}>
                  {plays?.[item.Id] ?? item.UserData?.PlayCount ?? 0}
                  <span className="wide-only"> {(plays?.[item.Id] ?? item.UserData?.PlayCount ?? 0) === 1 ? 'Wiedergabe' : 'Wiedergaben'}</span>
                  <span className="narrow-only">×</span>
                </span>
              )}
              <span className="mono dim">{clock(tracks[i].durationMs / 1000)}</span>
            </button>
            <button
              className={player.isFavorite(tracks[i]) ? 'icon-btn lit' : 'icon-btn'}
              onClick={() => player.toggleFavorite(tracks[i])}
              aria-pressed={player.isFavorite(tracks[i])}
              aria-label={`${item.Name}: Favorit`}
              title="Favorit"
            >
              <Icon name={player.isFavorite(tracks[i]) ? 'heart-full' : 'heart'} size={18} />
            </button>
            <Menu label={`Mehr zu ${item.Name}`}>
              <button role="menuitem" onClick={() => player.playNext([tracks[i]])}>Als Nächstes spielen</button>
              <button role="menuitem" onClick={() => player.addToQueue([tracks[i]])}>Ans Ende der Warteschlange</button>
              <button role="menuitem" onClick={() => addToPlaylist([{ id: item.Id, name: item.Name }])}>Zur Playlist hinzufügen …</button>
              {onRemove && <button role="menuitem" onClick={() => onRemove(item)}>Aus dieser Playlist entfernen</button>}
              <button role="menuitem" onClick={() => player.startRadio(item.Id)}>Radio zu diesem Titel</button>
              {tracks[i].albumId && (
                <button role="menuitem" onClick={() => openInMusic({ type: 'album', id: tracks[i].albumId })}>Zum Album</button>
              )}
              {tracks[i].artistId && (
                <button role="menuitem" onClick={() => openInMusic({ type: 'artist', id: tracks[i].artistId, name: tracks[i].artist.split(', ')[0] })}>
                  Zum Künstler
                </button>
              )}
            </Menu>
          </li>
        );
      })}
    </ol>
    {more}
    </>
  );
}

function PlayButtons({ items, radioId }) {
  const player = usePlayer();
  const tracks = items.map(toTrack);
  return (
    <div className="actions">
      <button className="primary" onClick={() => player.playTracks(tracks)} disabled={!tracks.length}>
        <Icon name="play" size={16} /> Abspielen
      </button>
      <button className="secondary" onClick={() => player.playTracks(tracks, 0, { shuffle: true })} disabled={!tracks.length}>
        <Icon name="shuffle" size={16} /> Zufällig
      </button>
      {radioId && (
        <button className="secondary" onClick={() => player.startRadio(radioId)} title="Ähnliche Titel abspielen">
          <Icon name="radio" size={16} /> Radio
        </button>
      )}
    </div>
  );
}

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
  { id: 'unplayed', name: 'Noch nie gehört', blurb: 'Aus deiner Bibliothek, bisher ungespielt', query: { ...AUDIO, filters: 'IsUnplayed', sortBy: 'Random' } },
  { id: 'new', name: 'Neu dabei', blurb: 'Zuletzt hinzugefügte Titel', query: { ...AUDIO, sortBy: 'DateCreated', sortOrder: 'Descending' }, shuffle: true },
  { id: 'random', name: 'Quer durch', blurb: 'Zufällig aus allem', query: { ...AUDIO, sortBy: 'Random' } },
];

// Fertige Mischungen zum Sofort-Abspielen; das Bild setzt sich aus vier Covern der Mischung zusammen
function Mixes() {
  const player = usePlayer();
  const [covers, setCovers] = useState({});
  const [busy, setBusy] = useState(null);

  useEffect(() => {
    let alive = true;
    for (const mix of MIXES) {
      jf('Items', { ...mix.query, limit: 24 })
        .then((data) => {
          if (!alive) return;
          const ids = [...new Set(data.Items.filter((t) => t.AlbumPrimaryImageTag).map((t) => t.AlbumId))].slice(0, 4);
          setCovers((c) => ({ ...c, [mix.id]: data.Items.length ? ids : null }));
        })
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
      player.playTracks(tracks, 0, { shuffle: false });
    } finally {
      setBusy(null);
    }
  };

  const shown = MIXES.filter((mix) => covers[mix.id] !== null);
  if (!shown.length) return null;
  return (
    <>
      <h2 className="section-title">Mixe für dich</h2>
      <div className="mixes">
        {shown.map((mix) => (
          <button key={mix.id} className="mix" onClick={() => play(mix)} disabled={busy === mix.id}>
            <span className="mix-art">
              {(covers[mix.id] || []).map((id) => (
                <img key={id} src={cover(id, 220)} alt="" loading="lazy" />
              ))}
              <span className="mix-play">
                <Icon name="play" size={20} />
              </span>
            </span>
            <strong>{mix.name}</strong>
            <small>{mix.blurb}</small>
          </button>
        ))}
      </div>
    </>
  );
}

const PLAYED = { includeItemTypes: 'Audio', recursive: true, filters: 'IsPlayed', sortOrder: 'Descending' };

function Discover({ open, onRequest }) {
  const latest = useLoad(() => jf('Items', { includeItemTypes: 'MusicAlbum', recursive: true, sortBy: 'DateCreated', sortOrder: 'Descending', limit: 12 }), []);
  const random = useLoad(() => jf('Items', { includeItemTypes: 'MusicAlbum', recursive: true, sortBy: 'Random', limit: 12 }), []);
  const recent = useLoad(() => jf('Items', { ...PLAYED, sortBy: 'DatePlayed', limit: 80 }), []);
  const top = useLoad(() => jf('Items', { ...PLAYED, sortBy: 'PlayCount', limit: 8 }), []);
  if (latest.error) return <Status error={latest.error} />;
  if (!latest.data) return <Status />;
  if (!latest.data.Items.length) return <Status empty="Die Musikbibliothek in Jellyfin ist noch leer." />;
  const recentAlbums = recent.data ? albumsOf(recent.data.Items).slice(0, 12) : [];
  return (
    <>
      <Mixes />
      {recentAlbums.length > 0 && (
        <>
          <h2 className="section-title">Zuletzt gehört</h2>
          <AlbumGrid albums={recentAlbums} open={open} />
        </>
      )}
      {top.data?.Items.length > 0 && (
        <>
          <h2 className="section-title">Am häufigsten gehört</h2>
          <TrackList items={top.data.Items} showAlbum showPlays />
        </>
      )}
      <h2 className="section-title">Neu hinzugefügt</h2>
      <AlbumGrid albums={latest.data.Items} open={open} />
      {random.data?.Items.length > 0 && (
        <>
          <h2 className="section-title">Mal wieder hören</h2>
          <AlbumGrid albums={random.data.Items} open={open} />
        </>
      )}
      <Recommendations open={open} onRequest={onRequest} />
    </>
  );
}

const ALBUM_SORTS = {
  name: { label: 'Name', sortBy: 'SortName', sortOrder: 'Ascending' },
  artist: { label: 'Künstler', sortBy: 'AlbumArtist,SortName', sortOrder: 'Ascending' },
  added: { label: 'Zuletzt hinzugefügt', sortBy: 'DateCreated', sortOrder: 'Descending' },
  year: { label: 'Jahr', sortBy: 'ProductionYear,SortName', sortOrder: 'Descending' },
};

function Albums({ open }) {
  const [sort, setSort] = useState('name');
  const [items, setItems] = useState([]);
  const [total, setTotal] = useState(null);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(
    async (startIndex) => {
      setBusy(true);
      try {
        const { sortBy, sortOrder } = ALBUM_SORTS[sort];
        const data = await jf('Items', { includeItemTypes: 'MusicAlbum', recursive: true, sortBy, sortOrder, startIndex, limit: PAGE });
        setItems((prev) => (startIndex ? [...prev, ...data.Items] : data.Items));
        setTotal(data.TotalRecordCount);
      } catch (err) {
        setError(err.message);
      }
      setBusy(false);
    },
    [sort]
  );
  useEffect(() => {
    load(0);
  }, [load]);

  if (error) return <Status error={error} />;
  if (total === null) return <Status />;
  return (
    <>
      <div className="toolbar">
        <span className="mono dim">{total} Alben</span>
        <label className="select">
          Sortieren
          <select value={sort} onChange={(e) => setSort(e.target.value)}>
            {Object.entries(ALBUM_SORTS).map(([key, s]) => (
              <option key={key} value={key}>
                {s.label}
              </option>
            ))}
          </select>
        </label>
      </div>
      <AlbumGrid albums={items} open={open} />
      {items.length < total && (
        <button className="secondary more" onClick={() => load(items.length)} disabled={busy}>
          Mehr laden
        </button>
      )}
    </>
  );
}

function Artists({ open }) {
  const { data, error } = useLoad(() => jf('Artists/AlbumArtists', { sortBy: 'SortName', limit: 1000 }), []);
  if (!data) return <Status error={error} />;
  if (!data.Items.length) return <Status empty="Keine Künstler gefunden." />;
  return <ArtistGrid artists={data.Items} open={open} />;
}

function ArtistGrid({ artists, open }) {
  const { shown, more } = useChunked(artists);
  return (
    <>
      <div className="grid round">
        {shown.map((artist) => (
          <button key={artist.Id} className="card" onClick={() => open({ type: 'artist', id: artist.Id, name: artist.Name })}>
            <Cover id={imageOf(artist)} size={360} />
            <strong>{artist.Name}</strong>
          </button>
        ))}
      </div>
      {more}
    </>
  );
}

function Favorites() {
  const { data, error } = useLoad(() => jf('Items', { includeItemTypes: 'Audio', recursive: true, isFavorite: true, sortBy: 'SortName', limit: 2000 }), []);
  if (!data) return <Status error={error} />;
  if (!data.Items.length) return <Status empty="Noch keine Favoriten. Das Herz neben einem Titel merkt ihn hier vor." />;
  return (
    <>
      <header className="detail plain">
        <div>
          <h2 className="section-title">{data.Items.length} Favoriten</h2>
          <PlayButtons items={data.Items} />
        </div>
      </header>
      <TrackList items={data.Items} showAlbum />
    </>
  );
}

function Playlists({ open }) {
  const [version, setVersion] = useState(0);
  const { data, error } = useLoad(() => jf('Items', { includeItemTypes: 'Playlist', recursive: true, sortBy: 'SortName' }), [version]);
  const [name, setName] = useState('');
  const [problem, setProblem] = useState(null);

  // Neu laden, wenn anderswo eine Playlist entstanden ist oder Titel dazukamen
  useEffect(() => {
    const refresh = () => setVersion((v) => v + 1);
    window.addEventListener('hub:playlists-changed', refresh);
    return () => window.removeEventListener('hub:playlists-changed', refresh);
  }, []);

  const create = async (e) => {
    e.preventDefault();
    setProblem(null);
    try {
      await api('/music/playlists', { method: 'POST', body: { name } });
      setName('');
      setVersion((v) => v + 1);
    } catch (err) {
      setProblem(err.message);
    }
  };

  if (!data) return <Status error={error} />;
  return (
    <>
      <form className="playlist-new" onSubmit={create}>
        <label>
          Neue Playlist
          <input value={name} onChange={(e) => setName(e.target.value)} maxLength={80} placeholder="Name" required />
        </label>
        <button className="secondary">Anlegen</button>
        <button type="button" className="ghost" onClick={openImport}>
          Aus Spotify oder CSV importieren
        </button>
        {problem && <p className="error" role="alert">{problem}</p>}
      </form>
      {data.Items.length === 0 ? (
        <Status empty="Noch keine Playlists. Leg oben eine an, importiere eine oder nimm im Menü eines Titels „Zur Playlist hinzufügen“." />
      ) : (
        <div className="grid">
          {data.Items.map((list) => (
            <button key={list.Id} className="card" onClick={() => open({ type: 'playlist', id: list.Id, name: list.Name })}>
              <Cover id={imageOf(list)} size={360} />
              <strong>{list.Name}</strong>
              {list.ChildCount != null && <small>{list.ChildCount} Titel</small>}
            </button>
          ))}
        </div>
      )}
    </>
  );
}

// Auswahl, in welche Playlist die Titel sollen; neue lassen sich gleich hier anlegen
function PlaylistPicker() {
  const [tracks, setTracks] = useState(null);
  const [lists, setLists] = useState(null);
  const [name, setName] = useState('');
  const [note, setNote] = useState(null);

  useEffect(() => {
    const onOpen = (e) => {
      setTracks(e.detail);
      setLists(null);
      setNote(null);
      setName('');
      jf('Items', { includeItemTypes: 'Playlist', recursive: true, sortBy: 'SortName' })
        .then((data) => setLists(data.Items))
        .catch((err) => setNote({ error: err.message }));
    };
    window.addEventListener('hub:add-to-playlist', onOpen);
    return () => window.removeEventListener('hub:add-to-playlist', onOpen);
  }, []);

  if (!tracks) return null;
  const close = () => setTracks(null);
  const ids = tracks.map((t) => t.id);
  const what = tracks.length === 1 ? `„${tracks[0].name}“` : `${tracks.length} Titel`;

  const done = (listName) => {
    setNote({ ok: `${what} steht jetzt in „${listName}“.` });
    window.dispatchEvent(new Event('hub:playlists-changed'));
    setTimeout(close, 1400);
  };
  const add = async (list) => {
    try {
      await api(`/music/playlists/${list.Id}/items`, { method: 'POST', body: { ids } });
      done(list.Name);
    } catch (err) {
      setNote({ error: err.message });
    }
  };
  const create = async (e) => {
    e.preventDefault();
    try {
      await api('/music/playlists', { method: 'POST', body: { name, ids } });
      done(name);
    } catch (err) {
      setNote({ error: err.message });
    }
  };

  return (
    <Dialog className="picker" label="Zur Playlist hinzufügen" onClose={close} closeOnBackdrop>
      <div className="picker-body">
        <h2>{what} zur Playlist hinzufügen</h2>
        {note?.ok ? (
          <p className="picker-done" role="status">
            {note.ok}
          </p>
        ) : (
          <>
            {note?.error && <p className="error" role="alert">{note.error}</p>}
            {!lists && !note?.error && <p className="widget-note">Lädt …</p>}
            {lists?.length > 0 && (
              <ul>
                {lists.map((list) => (
                  <li key={list.Id}>
                    <button onClick={() => add(list)}>
                      <strong>{list.Name}</strong>
                      {list.ChildCount != null && <small>{list.ChildCount} Titel</small>}
                    </button>
                  </li>
                ))}
              </ul>
            )}
            <form onSubmit={create}>
              <label>
                Neue Playlist
                <input value={name} onChange={(e) => setName(e.target.value)} maxLength={80} placeholder="Name" required />
              </label>
              <button className="secondary">Anlegen und hinzufügen</button>
            </form>
            <button className="ghost" onClick={close}>
              Abbrechen
            </button>
          </>
        )}
      </div>
    </Dialog>
  );
}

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

function Search({ term, open, onRequest }) {
  const { data, error } = useLoad(
    () =>
      Promise.all([
        jf('Items', { searchTerm: term, includeItemTypes: 'MusicAlbum', recursive: true, limit: 12 }),
        jf('Items', { searchTerm: term, includeItemTypes: 'Audio', recursive: true, limit: 30 }),
        jf('Artists/AlbumArtists', { searchTerm: term, limit: 12 }),
      ]),
    [term]
  );
  if (!data) return <Status error={error} />;
  const [albums, songs, artists] = data.map((d) => d.Items);
  if (!albums.length && !songs.length && !artists.length) {
    return (
      <>
        <Status empty={`In deiner Bibliothek gibt es nichts zu „${term}“.`} />
        <RequestHint onRequest={onRequest} />
      </>
    );
  }
  return (
    <>
      {artists.length > 0 && (
        <>
          <h2 className="section-title">Künstler</h2>
          <div className="grid round">
            {artists.map((artist) => (
              <button key={artist.Id} className="card" onClick={() => open({ type: 'artist', id: artist.Id, name: artist.Name })}>
                <Cover id={imageOf(artist)} size={360} />
                <strong>{artist.Name}</strong>
              </button>
            ))}
          </div>
        </>
      )}
      {albums.length > 0 && (
        <>
          <h2 className="section-title">Alben</h2>
          <AlbumGrid albums={albums} open={open} />
        </>
      )}
      {songs.length > 0 && (
        <>
          <h2 className="section-title">Titel</h2>
          <TrackList items={songs} showAlbum />
        </>
      )}
      <RequestHint onRequest={onRequest} />
    </>
  );
}

// Färbt den Kopf einer Seite in der Farbe ihres Covers
function useTint(imageId) {
  const [tint, setTint] = useState(null);
  useEffect(() => {
    setTint(null);
    if (!imageId) return undefined;
    let alive = true;
    const image = new Image();
    image.onload = () => {
      try {
        if (alive) setTint(ambientFrom(image));
      } catch {
        // Ohne lesbares Bild bleibt der Kopf neutral
      }
    };
    image.src = cover(imageId, 64);
    return () => {
      alive = false;
    };
  }, [imageId]);
  return tint ? { '--tint': tint } : undefined;
}

function AlbumDetail({ id, open }) {
  const { data, error } = useLoad(
    () => Promise.all([jf(`Items/${id}`), jf('Items', { parentId: id, includeItemTypes: 'Audio', sortBy: TRACK_SORT })]),
    [id]
  );
  const artistId = data?.[0].AlbumArtists?.[0]?.Id;
  const more = useLoad(
    () => (artistId ? jf('Items', { albumArtistIds: artistId, includeItemTypes: 'MusicAlbum', recursive: true, sortBy: 'ProductionYear,SortName', sortOrder: 'Descending', limit: 13 }) : Promise.resolve({ Items: [] })),
    [artistId]
  );
  const tint = useTint(data && imageOf(data[0]));
  if (!data) return <Status error={error} />;
  const [album, tracks] = [data[0], data[1].Items];
  const minutes = Math.round(tracks.reduce((sum, t) => sum + (t.RunTimeTicks || 0), 0) / 600000000);
  const artist = album.AlbumArtists?.[0];
  const discs = [...new Set(tracks.map((t) => t.ParentIndexNumber ?? 1))];
  const others = (more.data?.Items || []).filter((a) => a.Id !== id).slice(0, 12);
  return (
    <>
      <header className="detail tinted" style={tint}>
        <Cover id={imageOf(album)} size={520} />
        <div>
          <h1>{album.Name}</h1>
          <p className="detail-meta">
            Album von{' '}
            {artist ? (
              <button className="link" onClick={() => open({ type: 'artist', id: artist.Id, name: artist.Name })}>
                {artist.Name}
              </button>
            ) : (
              album.AlbumArtist
            )}
            {[album.ProductionYear, `${tracks.length} Titel`, `${minutes} Min.`].filter(Boolean).map((part) => ` · ${part}`)}
          </p>
          <PlayButtons items={tracks} radioId={id} />
        </div>
      </header>
      {discs.length > 1 ? (
        discs.map((disc) => (
          <section key={disc}>
            <h2 className="disc-title">CD {disc}</h2>
            <TrackList items={tracks.filter((t) => (t.ParentIndexNumber ?? 1) === disc)} context={tracks} numbered />
          </section>
        ))
      ) : (
        <TrackList items={tracks} numbered />
      )}
      {others.length > 0 && (
        <>
          <h2 className="section-title">Mehr von {artist.Name}</h2>
          <AlbumGrid albums={others} open={open} />
        </>
      )}
    </>
  );
}

function ArtistDetail({ id, name, open }) {
  const player = usePlayer();
  const { data, error } = useLoad(
    () =>
      Promise.all([
        jf(`Items/${id}`),
        jf('Items', { artistIds: id, includeItemTypes: 'Audio', recursive: true, sortBy: 'PlayCount,SortName', sortOrder: 'Descending', limit: 5 }),
        jf('Items', { albumArtistIds: id, includeItemTypes: 'MusicAlbum', recursive: true, fields: 'ChildCount', sortBy: 'ProductionYear,SortName', sortOrder: 'Descending' }),
        jf(`Artists/${id}/Similar`, { limit: 8 }).catch(() => ({ Items: [] })),
      ]),
    [id]
  );
  // Ohne eigenes Bild steht das Cover des neuesten Albums im Kopf
  const art = data ? (imageOf(data[0]) ? { id: data[0].Id, round: true } : { id: data[2].Items.map(imageOf).find(Boolean) || null, round: false }) : null;
  const tint = useTint(art?.id);
  const playAll = async (shuffle) => {
    const songs = await jf('Items', { albumArtistIds: id, includeItemTypes: 'Audio', recursive: true, sortBy: 'Album,' + TRACK_SORT, limit: 500 });
    player.playTracks(songs.Items.map(toTrack), 0, { shuffle });
  };
  if (!data) return <Status error={error} />;
  const [artist, top, albumData, similar] = data;
  // Jellyfin unterscheidet Alben und Singles nicht – bis drei Titel gilt hier als Single oder EP
  const albums = albumData.Items.filter((a) => (a.ChildCount ?? 99) > 3);
  const singles = albumData.Items.filter((a) => (a.ChildCount ?? 99) <= 3);
  const played = top.Items.filter((t) => t.UserData?.PlayCount > 0);
  // Jellyfin führt manche Künstler doppelt – auch der Namensvetter gehört nicht in die eigene Liste
  const others = similar.Items.filter((a) => a.Id !== id && a.Name !== artist.Name);
  return (
    <>
      <header className={art.id ? (art.round ? 'detail tinted artist' : 'detail tinted') : 'detail tinted plain'} style={tint}>
        {art.id && <Cover id={art.id} size={520} />}
        <div>
          <h1>{artist.Name || name}</h1>
          <p className="detail-meta">
            Künstler · {albums.length} {albums.length === 1 ? 'Album' : 'Alben'}
            {singles.length > 0 && ` · ${singles.length} Singles und EPs`}
          </p>
          <div className="actions">
            <button className="primary" onClick={() => playAll(false)}>
              <Icon name="play" size={16} /> Alles abspielen
            </button>
            <button className="secondary" onClick={() => playAll(true)}>
              <Icon name="shuffle" size={16} /> Zufällig
            </button>
            <button className="secondary" onClick={() => player.startRadio(id)} title="Ähnliche Titel abspielen">
              <Icon name="radio" size={16} /> Radio
            </button>
          </div>
        </div>
      </header>
      {played.length > 0 && (
        <>
          <h2 className="section-title">Von dir am meisten gehört</h2>
          <TrackList items={played} showAlbum showPlays />
        </>
      )}
      {albums.length > 0 && (
        <>
          <h2 className="section-title">Alben</h2>
          <AlbumGrid albums={albums} open={open} />
        </>
      )}
      {singles.length > 0 && (
        <>
          <h2 className="section-title">Singles und EPs</h2>
          <AlbumGrid albums={singles} open={open} />
        </>
      )}
      <MissingAlbums key={id} artist={artist.Name || name} have={albumData.Items.map((a) => a.Name)} />
      {others.length > 0 && (
        <>
          <h2 className="section-title">Ähnliche Künstler</h2>
          <ArtistGrid artists={others} open={open} />
        </>
      )}
    </>
  );
}

// Importierte Playlist in ihrer ursprünglichen Reihenfolge: was in der Bibliothek fehlt, steht als Platzhalter
// an seinem Platz; was später in Jellyfin dazukam, hängt am Ende.
function withMissing(tracks, wanted) {
  if (!wanted.length) return tracks;
  const waiting = new Map();
  for (const track of tracks) {
    if (waiting.has(track.Id)) waiting.get(track.Id).push(track);
    else waiting.set(track.Id, [track]);
  }
  const rows = [];
  const used = new Set();
  for (const entry of wanted) {
    const track = entry.id ? waiting.get(entry.id)?.shift() : null;
    if (track) {
      rows.push(track);
      used.add(track);
    } else if (!entry.id) rows.push({ Missing: true, Name: entry.title, Artist: entry.artist });
  }
  return rows.concat(tracks.filter((track) => !used.has(track)));
}

function PlaylistDetail({ id, name }) {
  const [version, setVersion] = useState(0);
  const [problem, setProblem] = useState(null);
  const [note, setNote] = useState(null);
  const [searching, setSearching] = useState(false);
  const { data, error } = useLoad(
    () =>
      Promise.all([jf(`Playlists/${id}/Items`, { limit: 5000 }), api(`/import/lists/${id}`).catch(() => ({ items: [] }))]).then(([list, wanted]) => ({ ...list, wanted: wanted.items })),
    [id, version]
  );
  const last = useRef(null);
  if (data) last.current = data;
  // Beim Neuladen nach einer Änderung bleibt die bisherige Liste stehen, statt kurz zu verschwinden
  const shown = data || last.current;
  if (!shown) return <Status error={error} />;
  const rows = withMissing(shown.Items.filter((item) => item.Type === 'Audio'), shown.wanted);
  const tracks = rows.filter((item) => !item.Missing);
  const missing = rows.length - tracks.length;
  // Sucht die fehlenden Titel noch einmal in der Bibliothek und ergänzt, was inzwischen da ist
  const retry = async () => {
    setProblem(null);
    setNote(null);
    setSearching(true);
    try {
      const find = matcher(await loadLibrary(true));
      const present = new Set(tracks.map((item) => item.Id));
      const wanted = shown.wanted.map((entry) => {
        const hit = entry.id ? null : find(entry);
        return hit?.exact && !present.has(hit.track.id) ? { ...entry, id: hit.track.id } : entry;
      });
      const ids = [...new Set(wanted.filter((entry, i) => entry.id && !shown.wanted[i].id).map((entry) => entry.id))];
      if (ids.length) {
        for (let i = 0; i < ids.length; i += 200) await api(`/music/playlists/${id}/items`, { method: 'POST', body: { ids: ids.slice(i, i + 200) } });
        await api(`/import/lists/${id}`, { method: 'PUT', body: { items: wanted } });
        setVersion((v) => v + 1);
        window.dispatchEvent(new Event('hub:playlists-changed'));
      }
      setNote(ids.length ? (ids.length === 1 ? '1 Titel ist jetzt da und wurde ergänzt.' : `${ids.length} Titel sind jetzt da und wurden ergänzt.`) : 'Von den fehlenden Titeln ist noch keiner in der Bibliothek.');
    } catch (err) {
      setProblem(err.message);
    }
    setSearching(false);
  };
  const remove = async (item) => {
    setProblem(null);
    try {
      await api(`/music/playlists/${id}/items`, { method: 'DELETE', body: { entryIds: [item.PlaylistItemId] } });
      setVersion((v) => v + 1);
      window.dispatchEvent(new Event('hub:playlists-changed'));
    } catch (err) {
      setProblem(err.message);
    }
  };
  return (
    <>
      <header className="detail plain">
        <div>
          <h1>{name}</h1>
          <p className="detail-meta">
            Playlist · {tracks.length} Titel{missing > 0 && ` · ${missing} nicht vorhanden`}
          </p>
          <PlayButtons items={tracks} />
          {missing > 0 && (
            <p className="playlist-missing">
              <button className="ghost" onClick={retry} disabled={searching}>
                {searching ? 'Suche …' : 'Fehlende erneut suchen'}
              </button>
              {note && <span className="dim" role="status">{note}</span>}
            </p>
          )}
          {problem && <p className="error" role="alert">{problem}</p>}
        </div>
      </header>
      {rows.length === 0 ? <Status empty="Diese Playlist ist noch leer. Im Menü eines Titels steht „Zur Playlist hinzufügen“." /> : <TrackList items={rows} showAlbum onRemove={remove} />}
    </>
  );
}

const SHORTCUTS = [
  ['Leertaste', 'Wiedergabe / Pause'],
  ['← / →', '10 Sekunden zurück / vor'],
  ['N / P', 'Nächster / vorheriger Titel'],
  ['Strg + ↑ / ↓', 'Lauter / leiser'],
  ['M', 'Stumm'],
  ['F', 'Laufenden Titel zu den Favoriten'],
  ['/', 'Suche'],
  ['Alt + ←', 'Eine Ebene zurück (auch die Zurück-Taste der Maus)'],
  ['Strg + K', 'Schnellsuche'],
  ['Strg + Plus / Minus / 0', 'Größer / kleiner / Originalgröße'],
  ['F11', 'Vollbild'],
];

// Einstellungen: was man einmal wählt und dann vergisst
function Settings({ onClose }) {
  const { normalize, setNormalize } = usePlayer();
  const [theme, setTheme] = useState(currentTheme);
  const [rest, setRest] = useState(() => {
    try {
      return localStorage.getItem('hub.rest') !== 'off';
    } catch {
      return true;
    }
  });
  const [desktop, setDesktop] = useState(null);
  useEffect(() => {
    api('/desktop').then(setDesktop).catch(() => {});
  }, []);
  const chooseDesktop = (patch) => {
    setDesktop((current) => ({ ...current, ...patch }));
    api('/desktop', { method: 'PUT', body: patch }).then(setDesktop).catch(() => {});
  };
  const chooseRest = (on) => {
    setRest(on);
    try {
      localStorage.setItem('hub.rest', on ? 'on' : 'off');
    } catch {
      // Ohne Speicher gilt die Wahl bis zum Neustart nicht
    }
  };

  return (
    <Dialog className="picker settings" label="Einstellungen" onClose={onClose} closeOnBackdrop>
      <div className="picker-body">
        <h2>Einstellungen</h2>
        <label className="setting">
          <input className="bare" type="checkbox" checked={normalize} onChange={(e) => setNormalize(e.target.checked)} />
          <span>
            Lautstärke angleichen
            <small>Senkt laute Titel ab, damit alle ähnlich laut klingen. Nutzt die Messwerte aus Jellyfin; angehoben wird nie.</small>
          </span>
        </label>
        <label className="setting">
          <input className="bare" type="checkbox" checked={rest} onChange={(e) => chooseRest(e.target.checked)} />
          <span>
            Ruhemodus nach 10 Minuten
            <small>Zeigt ohne Eingabe eine ruhige Ansicht mit Uhr und laufender Musik.</small>
          </span>
        </label>
        <div className="setting-row">
          <span>Farbschema</span>
          <div className="tabs" role="group" aria-label="Farbschema">
            {THEMES.map(([id, name]) => (
              <button
                key={id}
                aria-pressed={theme === id}
                onClick={() => {
                  applyTheme(id);
                  setTheme(id);
                }}
              >
                {name}
              </button>
            ))}
          </div>
        </div>
        {desktop?.available && (
          <>
            <label className="setting">
              <input className="bare" type="checkbox" checked={desktop.background} onChange={(e) => chooseDesktop({ background: e.target.checked })} />
              <span>
                Beim Schließen weiterspielen
                <small>Läuft Musik, schließt das X nur das Fenster. Die App bleibt über das Symbol neben der Uhr erreichbar.</small>
              </span>
            </label>
            {desktop.canAutostart && (
              <label className="setting">
                <input className="bare" type="checkbox" checked={desktop.autostart} onChange={(e) => chooseDesktop({ autostart: e.target.checked })} />
                <span>
                  Mit Windows starten
                  <small>Öffnet die Musikapp nach der Anmeldung an Windows.</small>
                </span>
              </label>
            )}
          </>
        )}
        <button className="ghost" onClick={onClose}>
          Schließen
        </button>
      </div>
    </Dialog>
  );
}

function Shortcuts({ onClose }) {
  return (
    <Dialog className="picker" label="Tastenkürzel" onClose={onClose} closeOnBackdrop>
      <div className="picker-body">
        <h2>Tastenkürzel</h2>
        <dl className="shortcuts">
          {SHORTCUTS.map(([keys, what]) => (
            <div key={keys}>
              <dt>{keys}</dt>
              <dd>{what}</dd>
            </div>
          ))}
        </dl>
        <p className="dim">Die Medientasten der Tastatur funktionieren ebenfalls.</p>
        <button className="ghost" onClick={onClose}>
          Schließen
        </button>
      </div>
    </Dialog>
  );
}

const TABS = [
  ['discover', 'Entdecken'],
  ['library', 'Bibliothek'],
  ['stats', 'Statistik'],
  ['requests', 'Anfragen'],
];
const SHELVES = [
  ['albums', 'Alben'],
  ['artists', 'Künstler'],
  ['playlists', 'Playlists'],
  ['favorites', 'Favoriten'],
];

function remembered(key, choices, fallback) {
  try {
    const value = localStorage.getItem(key);
    return choices.some(([id]) => id === value) ? value : fallback;
  } catch {
    return fallback;
  }
}
function remember(key, value) {
  try {
    localStorage.setItem(key, value);
  } catch {
    // Ohne Speicher beginnt die App beim nächsten Mal auf dem ersten Reiter
  }
}

export default function Music() {
  const [status, setStatus] = useState(null);
  // Reiter und Regal vom letzten Mal
  const [tab, setTab] = useState(() => remembered('hub.tab', TABS, 'discover'));
  const [shelf, setShelf] = useState(() => remembered('hub.shelf', SHELVES, 'albums'));
  useEffect(() => remember('hub.tab', tab), [tab]);
  useEffect(() => remember('hub.shelf', shelf), [shelf]);
  // Einmal geöffnete Ansichten bleiben geladen: beim Zurückkommen stehen Liste und Sortierung noch da
  const [seen, setSeen] = useState(() => new Set([tab, shelf]));
  const [stack, setStack] = useState([]);
  const [query, setQuery] = useState('');
  const [term, setTerm] = useState('');
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const root = useRef(null);
  const search = useRef(null);
  const scrolls = useRef([]);
  const restore = useRef(null);

  const loadStatus = useCallback(() => {
    api('/music/status').then(setStatus).catch((err) => setStatus({ error: err.message }));
  }, []);
  useEffect(loadStatus, [loadStatus]);
  // Lehnt Jellyfin den gespeicherten Zugang ab, zeigt der Bereich wieder das Anmeldeformular
  useEffect(() => {
    window.addEventListener('hub:jellyfin-rejected', loadStatus);
    return () => window.removeEventListener('hub:jellyfin-rejected', loadStatus);
  }, [loadStatus]);

  const scroller = () => root.current?.closest('.page-wrap');

  // Eine Ebene tiefer: Scrollstand merken und einen Eintrag im Browser-Verlauf anlegen,
  // damit auch die Zurück-Taste von Browser und Maus eine Ebene zurückführt
  const depth = useRef(0);
  depth.current = stack.length;
  const open = useCallback((view) => {
    scrolls.current[depth.current] = scroller()?.scrollTop || 0;
    window.history.pushState({ musicDepth: depth.current + 1 }, '');
    restore.current = 0;
    depth.current += 1;
    setQuery('');
    setTerm('');
    setStack((current) => [...current, view]);
  }, []);

  useEffect(() => {
    const onPop = (e) => {
      const target = e.state?.musicDepth || 0;
      if (target >= depth.current) return;
      restore.current = scrolls.current[target] || 0;
      setStack((current) => current.slice(0, target));
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  // Nach dem Wechsel der Ebene an die gemerkte Stelle scrollen
  useLayoutEffect(() => {
    if (restore.current === null) return;
    const target = restore.current;
    restore.current = null;
    const element = scroller();
    if (element) element.scrollTop = target;
  }, [stack.length]);

  useEffect(() => {
    const onOpen = () => {
      const next = takeMusicView();
      if (next) open(next);
    };
    onOpen();
    window.addEventListener('hub:music-open', onOpen);
    return () => window.removeEventListener('hub:music-open', onOpen);
  }, [open]);

  useEffect(() => {
    const timer = setTimeout(() => setTerm(query.trim()), 300);
    return () => clearTimeout(timer);
  }, [query]);

  // "/" springt ins Suchfeld, solange der Musikbereich zu sehen ist; Alt+Pfeil links geht eine Ebene zurück
  useEffect(() => {
    const onKey = (e) => {
      if (e.altKey && e.key === 'ArrowLeft' && depth.current > 0 && !document.querySelector('dialog[open]')) {
        e.preventDefault();
        window.history.back();
        return;
      }
      if (e.key !== '/' || e.ctrlKey || e.metaKey || e.altKey) return;
      if (!root.current?.offsetParent || e.target.closest?.('input, textarea, select, [contenteditable]') || document.querySelector('dialog[open]')) return;
      e.preventDefault();
      search.current?.focus();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  if (!status) return null;
  if (status.error) return <div className="page"><Status error={status.error} /></div>;
  if (!status.connected) return <Connect server={status.server} onConnected={loadStatus} />;

  const view = stack[stack.length - 1];
  const back = () => window.history.back();
  const choose = (id) => {
    setTab(id);
    setSeen((current) => (current.has(id) ? current : new Set(current).add(id)));
    setQuery('');
    setTerm('');
  };
  const chooseShelf = (id) => {
    setShelf(id);
    setSeen((current) => (current.has(id) ? current : new Set(current).add(id)));
  };
  // Von einer Empfehlung direkt in die Lidarr-Suche
  const request = (text) => {
    if (stack.length) window.history.go(-stack.length);
    choose('requests');
    setQuery(text);
  };
  const disconnect = async () => {
    await api('/music/disconnect', { method: 'POST' });
    loadStatus();
  };

  const requesting = tab === 'requests' && !view;
  const searching = Boolean(term) && !requesting;
  // Was über der Reiteransicht liegt: Suche oder eine geöffnete Ebene
  let top = null;
  if (searching) top = <Search term={term} open={open} onRequest={() => request(term)} />;
  else if (view?.type === 'album') top = <AlbumDetail key={view.id} id={view.id} open={open} />;
  else if (view?.type === 'artist') top = <ArtistDetail key={view.id} id={view.id} name={view.name} open={open} />;
  else if (view?.type === 'playlist') top = <PlaylistDetail key={view.id} id={view.id} name={view.name} />;

  const pane = (id, children) => (seen.has(id) || tab === id ? <div hidden={Boolean(top) || tab !== id}>{children}</div> : null);
  const shelfPane = (id, children) => (seen.has(id) || shelf === id ? <div hidden={shelf !== id}>{children}</div> : null);

  return (
    <div ref={root} className="page music" style={{ '--channel': 'var(--c-musik)' }}>
      {(searching || !view) && <h1 className="sr-only">{requesting ? 'Musik anfragen' : searching ? `Musiksuche: ${term}` : 'Musik'}</h1>}
      <header className="music-head">
        {view && !searching ? (
          <button className="secondary" onClick={back}>
            <Icon name="back" size={16} /> Zurück
          </button>
        ) : (
          <div className="tabs" role="group" aria-label="Ansicht">
            {TABS.map(([id, label]) => (
              <button key={id} aria-pressed={tab === id && !searching} onClick={() => choose(id)}>
                {label}
              </button>
            ))}
          </div>
        )}
        <label className="search">
          <Icon name="search" size={18} />
          <input
            ref={search}
            className="bare"
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                setQuery('');
                e.currentTarget.blur();
              }
            }}
            placeholder={requesting ? 'Künstler oder Album zum Anfragen suchen' : 'Alben, Künstler, Titel suchen'}
            aria-label={requesting ? 'Musik zum Anfragen suchen' : 'Musik durchsuchen'}
          />
          <kbd className="wide-only">/</kbd>
        </label>
        <Menu label="Weitere Aktionen">
          <button role="menuitem" onClick={() => window.dispatchEvent(new Event('hub:palette'))}>
            Schnellsuche (Strg+K)
          </button>
          <button role="menuitem" onClick={openImport}>
            Playlist importieren
          </button>
          <button role="menuitem" onClick={() => setSettingsOpen(true)}>
            Einstellungen
          </button>
          <button role="menuitem" onClick={() => window.dispatchEvent(new Event('hub:rest'))}>
            Ruhemodus starten
          </button>
          <button role="menuitem" onClick={() => setShortcutsOpen(true)}>
            Tastenkürzel
          </button>
          <button role="menuitem" onClick={disconnect}>
            Jellyfin trennen ({status.userName})
          </button>
        </Menu>
      </header>

      {top}
      {pane('discover', <Discover open={open} onRequest={request} />)}
      {pane(
        'library',
        <>
          <div className="tabs shelf" role="group" aria-label="Bibliothek">
            {SHELVES.map(([id, label]) => (
              <button key={id} aria-pressed={shelf === id} onClick={() => chooseShelf(id)}>
                {label}
              </button>
            ))}
          </div>
          {shelfPane('albums', <Albums open={open} />)}
          {shelfPane('artists', <Artists open={open} />)}
          {shelfPane('playlists', <Playlists open={open} />)}
          {shelfPane('favorites', <Favorites />)}
        </>
      )}
      {pane('stats', <Stats open={open} TrackList={TrackList} onSearch={setQuery} />)}
      {tab === 'requests' && !top && <Requests term={term} />}
      <PlaylistPicker />
      <Import />
      {shortcutsOpen && <Shortcuts onClose={() => setShortcutsOpen(false)} />}
      {settingsOpen && <Settings onClose={() => setSettingsOpen(false)} />}
    </div>
  );
}
