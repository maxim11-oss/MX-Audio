import { useCallback, useEffect, useState } from 'react';
import { api } from '../api.js';
import { Cover } from '../Cover.jsx';
import { Icon } from '../icons.jsx';
import { RequestButton } from './Requests.jsx';

const number = new Intl.NumberFormat('de');
// Bild von Last.fm. Fehlt es oder lädt es nicht, bleibt die neutrale Fläche stehen.
export function Art({ src, round }) {
  const [broken, setBroken] = useState(false);
  return src && !broken ? (
    <img className={round ? 'cover round' : 'cover'} src={src} alt="" loading="lazy" referrerPolicy="no-referrer" onError={() => setBroken(true)} />
  ) : (
    <span className={round ? 'cover cover-empty round' : 'cover cover-empty'}>
      <Icon name="musik" />
    </span>
  );
}

// Zustand der Last.fm-Verbindung; liefert das Formular, solange keine besteht
export function useLastfm() {
  const [status, setStatus] = useState(null);
  const reload = useCallback(() => {
    api('/lastfm/status').then(setStatus).catch((err) => setStatus({ connected: false, error: err.message }));
  }, []);
  useEffect(reload, [reload]);
  return { status, reload };
}

export function LastfmConnect({ status, onConnected, purpose }) {
  const [username, setUsername] = useState(status.suggestedUser || '');
  const [apiKey, setApiKey] = useState('');
  const [error, setError] = useState(status.error || null);
  const [busy, setBusy] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api('/lastfm/connect', { method: 'POST', body: { username, apiKey } });
      onConnected();
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  };

  return (
    <form className="connect lastfm-connect" onSubmit={submit}>
      <h2 className="section-title">Mit Last.fm verbinden</h2>
      <p className="dim">
        {purpose} Dafür liest die App dein öffentliches Last.fm-Profil. Nötig ist ein eigener API-Schlüssel, den Last.fm kostenlos ausstellt:
      </p>
      <ol className="steps">
        <li>
          <a className="link" href="https://www.last.fm/api/account/create" target="_blank" rel="noreferrer">
            last.fm/api/account/create
          </a>{' '}
          öffnen und anmelden.
        </li>
        <li>Bei „Application name“ etwas wie „Musikapp“ eintragen, den Rest leer lassen und absenden.</li>
        <li>Den angezeigten „API key“ hier einfügen. Das „Shared secret“ wird nicht gebraucht.</li>
      </ol>
      <label>
        Last.fm-Benutzername
        <input value={username} onChange={(e) => setUsername(e.target.value)} autoComplete="off" required />
      </label>
      <label>
        API-Schlüssel
        <input className="mono" value={apiKey} onChange={(e) => setApiKey(e.target.value)} autoComplete="off" spellCheck={false} placeholder="32 Zeichen" required />
      </label>
      {error && <p className="error" role="alert">{error}</p>}
      <button className="primary" disabled={busy}>
        {busy ? 'Wird geprüft …' : 'Verbinden'}
      </button>
    </form>
  );
}

const loose = (text) => String(text || '').toLowerCase().replace(/[\s\p{P}]+/gu, '');

// Fragt direkt bei Lidarr an. Nur wenn Lidarr nichts Eindeutiges findet, geht es in die Suche.
function useDirectRequest(kind, term, pick, onRequest) {
  const [state, setState] = useState(null); // 'busy' | 'done' | 'present'
  const [error, setError] = useState(null);

  const request = async () => {
    setState('busy');
    setError(null);
    try {
      const hit = pick(await api(`/requests/search?q=${encodeURIComponent(term)}`));
      if (!hit) {
        setState(null);
        onRequest(term);
        return;
      }
      if (!hit.inLibrary) await api(`/requests/${kind}`, { method: 'POST', body: { id: hit.id } });
      setState(hit.inLibrary ? 'present' : 'done');
    } catch (err) {
      setState(null);
      setError(err.message);
    }
  };

  return { state, error, request };
}

function Suggestion({ artist, onRequest, ready }) {
  const { state, error, request } = useDirectRequest(
    'album',
    `${artist.name} ${artist.album.name}`,
    ({ albums }) => {
      const titled = albums.filter((album) => loose(album.title) === loose(artist.album.name));
      return titled.find((album) => loose(album.artist) === loose(artist.name)) || (titled.length === 1 ? titled[0] : null);
    },
    onRequest
  );

  return (
    <div className="card suggestion">
      <Art src={artist.album.image} />
      <strong>{artist.name}</strong>
      <small>{artist.album.name}</small>
      <small>wie {artist.because.slice(0, 2).join(' und ')}</small>
      {ready && <RequestButton inLibrary={state === 'present'} state={state} label="Album anfragen" onClick={request} />}
      {error && <small className="error" role="alert">{error}</small>}
    </div>
  );
}

// Künstler ohne Albumvorschlag: fragt alle Alben an. Gibt es den Namen bei Lidarr mehrfach, entscheidet die Suche.
function ArtistRow({ artist, note, onRequest, ready }) {
  const { state, error, request } = useDirectRequest(
    'artist',
    artist.name,
    ({ artists }) => {
      const named = artists.filter((found) => loose(found.name) === loose(artist.name));
      return named.length === 1 ? named[0] : null;
    },
    onRequest
  );

  return (
    <li>
      <div>
        <strong>{artist.name}</strong>
        <small>{note}</small>
        {error && <small className="error" role="alert">{error}</small>}
      </div>
      {ready && <RequestButton inLibrary={state === 'present'} state={state} label="Alle Alben anfragen" confirm="Wirklich alle anfragen" onClick={request} />}
    </li>
  );
}

// ── Empfehlungen: ähnlich zu dem, was du hörst, getrennt nach "fehlt auf dem Server" und "liegt schon da" ──
export function Recommendations({ open, onRequest }) {
  const { status, reload } = useLastfm();
  const [state, setState] = useState({ data: null, error: null });
  const [connecting, setConnecting] = useState(false);
  // Ohne eingerichtetes Lidarr gibt es nichts anzufragen: Dann stehen die Vorschläge ohne Knöpfe da
  const [ready, setReady] = useState(false);
  useEffect(() => {
    let alive = true;
    api('/requests/status')
      .then((lidarr) => alive && setReady(Boolean(lidarr.ready)))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    if (!status?.connected) return undefined;
    let alive = true;
    setState({ data: null, error: null });
    api('/lastfm/recommendations')
      .then((data) => alive && setState({ data, error: null }))
      .catch((err) => alive && setState({ data: null, error: err.message }));
    return () => {
      alive = false;
    };
  }, [status?.connected]);

  if (!status) return null;
  if (!status.connected) {
    return (
      <section className="stat-block">
        <header>
          <h2 className="section-title">Für dich</h2>
        </header>
        {connecting ? (
          <LastfmConnect status={status} onConnected={reload} purpose="Aus deinem Hörverlauf bei Last.fm schlägt die App Musik vor – auch solche, die noch nicht auf dem Server liegt." />
        ) : (
          <p className="widget-note">
            Mit Last.fm schlägt die App Musik vor, die zu deinem Hörverlauf passt – auch solche, die noch nicht auf dem Server liegt.{' '}
            <button className="link" onClick={() => setConnecting(true)}>
              Last.fm verbinden
            </button>
          </p>
        )}
      </section>
    );
  }

  const { data, error } = state;
  if (error) return <p className="widget-note">Empfehlungen: {error}</p>;
  if (!data) return <p className="widget-note">Empfehlungen werden zusammengestellt …</p>;

  const withAlbum = data.fresh.filter((a) => a.album);
  const nothing = !data.fresh.length && !data.shelved.length && !data.missing.length;
  return (
    <div className="foryou">
      {nothing && <p className="widget-note">Last.fm hat noch zu wenig Hörverlauf für Empfehlungen.</p>}
      {data.seeds.length > 0 && <p className="request-lead">Ausgehend von {data.seeds.slice(0, 4).join(', ')} und dem, was du sonst viel hörst.</p>}
      {!ready && !nothing && (
        <p className="widget-note">
          Fehlendes lässt sich anfragen, sobald Lidarr eingerichtet ist.{' '}
          <button className="link" onClick={() => onRequest('')}>
            Zum Bereich „Anfragen“
          </button>
        </p>
      )}

      {withAlbum.length > 0 && (
        <section className="stat-block">
          <header>
            <h2 className="section-title">Neu für dich</h2>
            <span className="dim">noch nicht auf dem Server</span>
          </header>
          <div className="grid">
            {withAlbum.map((artist) => (
              <Suggestion key={artist.name} artist={artist} onRequest={onRequest} ready={ready} />
            ))}
          </div>
        </section>
      )}

      {data.fresh.length > withAlbum.length && (
        <section className="stat-block">
          <header>
            <h2 className="section-title">Weitere neue Künstler</h2>
          </header>
          <ul className="request-list no-art">
            {data.fresh
              .filter((a) => !a.album)
              .map((artist) => (
                <ArtistRow key={artist.name} artist={artist} note={`wie ${artist.because.slice(0, 3).join(', ')}`} onRequest={onRequest} ready={ready} />
              ))}
          </ul>
        </section>
      )}

      {data.missing.length > 0 && (
        <section className="stat-block">
          <header>
            <h2 className="section-title">Hörst du viel, fehlt aber auf dem Server</h2>
          </header>
          <ul className="request-list no-art">
            {data.missing.map((artist) => (
              <ArtistRow key={artist.name} artist={artist} note={`${number.format(artist.plays)} Scrobbles`} onRequest={onRequest} ready={ready} />
            ))}
          </ul>
        </section>
      )}

      {data.shelved.length > 0 && (
        <section className="stat-block">
          <header>
            <h2 className="section-title">Schon auf dem Server, kaum gehört</h2>
          </header>
          <div className="grid round">
            {data.shelved.map((artist) => (
              <button key={artist.id} className="card" onClick={() => open({ type: 'artist', id: artist.id, name: artist.name })}>
                <Cover id={artist.hasImage ? artist.id : null} size={360} />
                <strong>{artist.name}</strong>
                <small>wie {artist.because[0]}</small>
              </button>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
