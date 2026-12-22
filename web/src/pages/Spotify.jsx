import '../side-pages.css';
import { useEffect, useState } from 'react';
import { api } from '../api.js';
import { Cover } from '../Cover.jsx';
import { friendly } from '../friendly.js';
import { notice } from '../toast.js';
import { disconnect, markSaved, sp, spAll, toItem } from '../spotify.js';

// Spotify als zweite Musikquelle: eigene Playlists, Lieblingssongs, Alben und die Suche im ganzen Katalog.
// Titelliste, Abspielknöpfe und Ladehinweis kommen aus dem Musikbereich (ui), damit alles gleich aussieht.

const CHANGED = 'app:spotify-changed';
const RETRY = 'app:retry';
let known = null;

// Ob Spotify verbunden ist; alle Stellen, die das anzeigen, erfahren gemeinsam von einer Änderung
export function useSpotify() {
  const [status, setStatus] = useState(known);
  useEffect(() => {
    let alive = true;
    const load = () =>
      api('/spotify/status')
        .then((next) => {
          known = next;
          if (alive) setStatus(next);
        })
        .catch((err) => alive && setStatus({ available: false, connected: false, error: err.message }));
    // „Erneut versuchen“, solange der Stand noch nie ankam
    const retry = () => !known && load();
    if (!known) load();
    window.addEventListener(CHANGED, load);
    window.addEventListener(RETRY, retry);
    return () => {
      alive = false;
      window.removeEventListener(CHANGED, load);
      window.removeEventListener(RETRY, retry);
    };
  }, []);
  return status;
}
const changed = () => {
  known = null;
  window.dispatchEvent(new Event(CHANGED));
};
export async function disconnectSpotify() {
  await api('/spotify/disconnect', { method: 'POST' }).catch(() => {});
  disconnect();
  changed();
}

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function Connect({ status }) {
  const [clientId, setClientId] = useState(status.clientId || '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  const submit = async (e) => {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await api('/spotify/login', { method: 'POST', body: { clientId: clientId.trim() } });
    } catch (err) {
      // Der Login im Browser darf länger dauern, als eine Anfrage wartet: dann nachsehen, ob er noch fertig wird
      let connected = false;
      for (let i = 0; err.status === 0 && !connected && i < 45; i++) {
        await wait(2000);
        connected = await api('/spotify/status').then((next) => next.connected, () => false);
      }
      if (!connected) {
        setError(err.status === 0 ? 'Der Spotify-Login wurde nicht abgeschlossen.' : err.message);
        setBusy(false);
        return;
      }
    }
    changed();
  };

  return (
    <form className="connect lastfm-connect" onSubmit={submit}>
      <h2 className="section-title">Mit Spotify verbinden</h2>
      <p className="dim">
        MX Audio spielt dann auch Musik von Spotify ab, mit deinen Playlists und Lieblingstiteln. Das geht nur mit Spotify Premium und braucht eine eigene Client-ID, die Spotify kostenlos ausstellt:
      </p>
      <ol className="steps">
        <li>
          <a className="link" href="https://developer.spotify.com/dashboard" target="_blank" rel="noreferrer">
            developer.spotify.com/dashboard
          </a>{' '}
          öffnen, anmelden und eine App anlegen. Der Name ist egal. Gibt es schon eine vom Playlist-Import, nimm die.
        </li>
        <li>
          Als „Redirect URI“ <code>http://127.0.0.1:8888/callback</code> eintragen und bei den APIs „Web API“ und „Web Playback SDK“ ankreuzen.
        </li>
        <li>Die „Client ID“ der App hier einfügen. Beim Verbinden öffnet sich der Browser zum Spotify-Login.</li>
      </ol>
      <label>
        Spotify Client-ID
        <input className="mono" value={clientId} onChange={(e) => setClientId(e.target.value)} autoComplete="off" spellCheck={false} placeholder="32 Zeichen" required />
      </label>
      {error && <p className="error" role="alert">{error}</p>}
      <button className="primary" disabled={busy}>
        {busy ? 'Warte auf den Login im Browser …' : 'Verbinden'}
      </button>
    </form>
  );
}

// Lädt eine Liste von Titeln Seite für Seite; die ersten stehen da, während der Rest nachkommt.
// pick macht aus einem Eintrag der Liste einen Titel; saved: alle sind Lieblingssongs
function useTracks(load, pick, deps, saved = false) {
  const [state, setState] = useState({ items: null, done: false, error: null });
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let alive = true;
    const convert = (entries) => entries.map(pick).filter(Boolean);
    setState({ items: null, done: false, error: null });
    load((entries) => alive && setState({ items: convert(entries), done: false, error: null }))
      .then(async (entries) => {
        const items = convert(entries);
        if (alive) setState({ items, done: true, error: null });
        if (saved || !items.length) return;
        const marked = await markSaved(items);
        if (alive) setState({ items: marked, done: true, error: null });
      })
      .catch((err) => alive && setState((current) => ({ ...current, done: true, error: err.status === 403 ? 'Spotify gibt die Titel nur für eigene und gemeinsame Playlists heraus.' : err.message })));
    return () => {
      alive = false;
    };
  }, [...deps, attempt]); // eslint-disable-line react-hooks/exhaustive-deps
  const failed = Boolean(state.error);
  useEffect(() => {
    if (!failed) return undefined;
    const retry = () => setAttempt((n) => n + 1);
    window.addEventListener(RETRY, retry);
    return () => window.removeEventListener(RETRY, retry);
  }, [failed]);
  return state;
}

// byline: Bei einem Album der Künstler; dann trägt der Kopf dieselbe Plattenhülle wie die Alben aus der
// eigenen Bibliothek (.album-head), mit Fakten in einer Zeile und der Quelle darunter
function TrackPage({ ui, title, kind, imageId, state, numbered, byline, source }) {
  const { items, done, error } = state;
  const count = items ? `${items.length}${done ? '' : ' +'} Titel` : null;
  const album = byline !== undefined;
  const minutes = album && done && items?.length ? `${Math.round(items.reduce((sum, item) => sum + item.durationMs, 0) / 60000)} Min.` : null;
  return (
    <div className="album-main two-col">
      <header className={album ? 'detail album-head' : imageId ? 'detail tinted' : 'detail plain'}>
        {(imageId || album) && <Cover id={imageId} size={album ? 640 : 520} />}
        <div>
          <h1 className={album && title?.length > 34 ? 'long' : undefined}>{title}</h1>
          {album ? (
            <>
              {byline && (
                <p className="album-by">
                  von <em>{byline}</em>
                </p>
              )}
              <p className="album-facts mono">{[kind, count, minutes].filter(Boolean).join(' · ')}</p>
              {source && <p className="detail-source mono">{source}</p>}
            </>
          ) : (
            <p className="detail-meta">{[kind, count].filter(Boolean).join(' · ')}</p>
          )}
          <ui.PlayButtons items={items || []} />
        </div>
      </header>
      {error ? <ui.Status error={error} /> : !items ? <ui.Status /> : items.length === 0 && done ? <ui.Status empty="Hier ist noch nichts." /> : <ui.TrackList items={items} showAlbum={!numbered} numbered={numbered} />}
    </div>
  );
}

export function SpotifyLiked({ ui }) {
  const state = useTracks(
    (onPage) => spAll('/me/tracks', { limit: 50 }, { onPage }),
    (entry) => {
      const item = toItem(entry.track);
      return item && { ...item, favorite: true };
    },
    [],
    true
  );
  return <TrackPage ui={ui} title="Lieblingstitel" kind="Bei Spotify" state={state} />;
}

export function SpotifyPlaylist({ id, name, imageId, ui }) {
  const state = useTracks(
    // Spotify hat die Titelliste schon unter zwei Adressen ausgeliefert; die zweite ist die ältere
    (onPage) => spAll(`/playlists/${id}/items`, { limit: 50 }, { onPage }).catch((err) => (err.status === 404 ? spAll(`/playlists/${id}/tracks`, { limit: 50 }, { onPage }) : Promise.reject(err))),
    (entry) => toItem(entry.item || entry.track),
    [id]
  );
  return <TrackPage ui={ui} title={name} kind="Playlist bei Spotify" imageId={imageId} state={state} />;
}

export function SpotifyAlbum({ id, name, imageId, ui }) {
  const [album, setAlbum] = useState(null);
  const state = useTracks(
    async (onPage) => {
      const found = await sp(`/albums/${id}`);
      setAlbum(found);
      const first = (found.tracks?.items || []).map((track) => ({ track, album: found }));
      onPage(first);
      if (!found.tracks?.next) return first;
      const rest = await spAll(`/albums/${id}/tracks`, { limit: 50, offset: first.length });
      return [...first, ...rest.map((track) => ({ track, album: found }))];
    },
    (entry) => toItem({ type: 'track', ...entry.track }, entry.album),
    [id]
  );
  const artists = (album?.artists || []).map((artist) => artist.name).join(', ');
  const year = album?.release_date?.slice(0, 4);
  const discs = new Set((state.items || []).map((item) => item.ParentIndexNumber ?? 1));
  return (
    <TrackPage
      ui={ui}
      title={album?.name || name}
      kind={['Album', year].filter(Boolean).join(' · ')}
      byline={artists}
      source="Von Spotify"
      imageId={album?.images?.[0]?.url || imageId}
      state={state}
      numbered={discs.size <= 1}
    />
  );
}

function Library({ open, ui }) {
  const [state, setState] = useState({ lists: null, error: null });
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let alive = true;
    setState({ lists: null, error: null });
    spAll('/me/playlists', { limit: 50 }, { max: 1000 })
      .then((lists) => alive && setState({ lists: lists.filter(Boolean), error: null }))
      .catch((err) => alive && setState({ lists: null, error: err.message }));
    return () => {
      alive = false;
    };
  }, [attempt]);
  const failed = Boolean(state.error);
  useEffect(() => {
    if (!failed) return undefined;
    const retry = () => setAttempt((n) => n + 1);
    window.addEventListener(RETRY, retry);
    return () => window.removeEventListener(RETRY, retry);
  }, [failed]);

  if (!state.lists) return <ui.Status error={state.error} shape="grid" />;
  return (
    <>
      <h2 className="section-title">Von Spotify</h2>
      <div className="grid">
        <button className="card" onClick={() => open({ type: 'spotify-liked', id: 'liked' })}>
          <Cover id={null} size={360} />
          <strong>Lieblingstitel</strong>
          <small>Alles mit Herz bei Spotify</small>
        </button>
        {state.lists.map((list) => {
          const imageId = list.images?.[0]?.url || null;
          const total = list.items?.total ?? list.tracks?.total;
          return (
            <button key={list.id} className="card" onClick={(e) => open({ type: 'spotify-playlist', id: list.id, name: list.name, imageId }, e.currentTarget.querySelector('.cover'))}>
              <Cover id={imageId} size={360} />
              <strong>{list.name}</strong>
              {total != null && <small>{total} Titel</small>}
            </button>
          );
        })}
      </div>
    </>
  );
}

export function SpotifyHome({ open, ui }) {
  const status = useSpotify();
  if (!status) return <ui.Status shape="grid" />;
  if (status.error) return <ui.Status error={status.error} />;
  if (!status.available) return <ui.Status empty="Spotify läuft nur in MX Audio am PC." />;
  if (!status.connected) return <Connect status={status} />;
  return <Library open={open} ui={ui} />;
}

// Treffer aus dem ganzen Katalog. Spotify gibt höchstens zehn je Abfrage heraus; weitere Titel lädt ein Knopf nach.
const FOUND = 10;
function Found({ term, open, ui, first }) {
  const [found, setFound] = useState(null);
  const [loading, setLoading] = useState(false);
  useEffect(() => {
    let alive = true;
    setFound(null);
    sp('/search', { query: { q: term, type: 'track,album', limit: FOUND } })
      .then(async (data) => {
        const albums = (data?.albums?.items || []).filter(Boolean);
        const tracks = (data?.tracks?.items || []).map((track) => toItem(track)).filter(Boolean);
        const more = Boolean(data?.tracks?.next);
        if (alive) setFound({ term, tracks, albums, more, offset: FOUND });
        if (!tracks.length) return;
        const marked = await markSaved(tracks);
        if (alive) setFound((current) => (current?.term === term && current.offset === FOUND ? { ...current, tracks: marked } : current));
      })
      .catch((err) => alive && setFound({ term, tracks: [], albums: [], more: false, offset: 0, error: err.message }));
    return () => {
      alive = false;
    };
  }, [term]);

  const loadMore = async () => {
    if (loading) return;
    setLoading(true);
    try {
      const data = await sp('/search', { query: { q: term, type: 'track', limit: FOUND, offset: found.offset } });
      const tracks = await markSaved((data?.tracks?.items || []).map((track) => toItem(track)).filter(Boolean));
      setFound((current) => (current?.term === term ? { ...current, tracks: [...current.tracks, ...tracks], more: Boolean(data?.tracks?.next), offset: current.offset + FOUND } : current));
    } catch (err) {
      // Der Knopf bleibt stehen: Ein Aussetzer ist nicht das Ende der Liste
      notice(`Mehr Titel ließen sich nicht laden. ${friendly(err, '')}`.trim(), 3000);
    }
    setLoading(false);
  };

  if (!found) return first ? <ui.Status /> : null;
  if (!found.tracks.length && !found.albums.length) return first ? <ui.Status error={found.error} empty={`Bei Spotify gibt es nichts zu „${term}“.`} /> : null;
  return (
    <>
      {found.tracks.length > 0 && (
        <>
          <h2 className="section-title">Titel bei Spotify</h2>
          <ui.TrackList items={found.tracks} showAlbum />
          {found.more && (
            <button className="secondary more" onClick={loadMore} disabled={loading}>
              {loading ? 'Lädt …' : 'Mehr Titel von Spotify'}
            </button>
          )}
        </>
      )}
      {found.albums.length > 0 && (
        <>
          <h2 className="section-title">Alben bei Spotify</h2>
          <div className="grid">
            {found.albums.map((album) => {
              const imageId = album.images?.[0]?.url || null;
              return (
                <button key={album.id} className="card" onClick={(e) => open({ type: 'spotify-album', id: album.id, name: album.name, imageId }, e.currentTarget.querySelector('.cover'))}>
                  <Cover id={imageId} size={360} />
                  <strong>{album.name}</strong>
                  <small>{(album.artists || []).map((artist) => artist.name).join(', ')}</small>
                </button>
              );
            })}
          </div>
        </>
      )}
    </>
  );
}

// first: Die Treffer von Spotify stehen oben (im Bereich Spotify) und zeigen dann auch, wenn nichts gefunden wurde
export function SpotifySearch({ term, open, ui, first }) {
  const status = useSpotify();
  return status?.connected ? <Found term={term} open={open} ui={ui} first={first} /> : null;
}
