import '../side-pages.css';
import { useEffect, useState } from 'react';
import { api } from '../api.js';
import Art from '../Art.jsx';
import { ConfirmButton } from '../settings/parts.jsx';
import Waiting from '../Waiting.jsx';
import MyRequests from '../requests/MyRequests.jsx';
import RequestBadge from '../requests/RequestBadge.jsx';
import { reloadRequests, useMyRequests } from '../requests/mine.js';
import { requestFor } from '../requests/states.js';

// entry: die eigene Anfrage dazu, wenn es eine gibt; dann steht ihr Stand da (requests/RequestBadge.jsx)
// confirm: Rückfrage vor Anfragen, die viel auf einmal bestellen (alle Alben eines Künstlers)
export function RequestButton({ inLibrary, state, label, onClick, confirm, entry }) {
  const [asking, setAsking] = useState(false);
  if (entry) return <RequestBadge entry={entry} />;
  if (inLibrary) return <span className="request-state">Schon da</span>;
  if (state === 'done') return <span className="request-state good">Angefragt</span>;
  if (confirm && asking && state !== 'busy') {
    return (
      <span className="set-confirm">
        <button
          className="secondary"
          onClick={() => {
            setAsking(false);
            onClick();
          }}
        >
          {confirm}
        </button>
        <button className="ghost" onClick={() => setAsking(false)}>
          Abbrechen
        </button>
      </span>
    );
  }
  if (confirm) {
    return (
      <button className="secondary" onClick={() => setAsking(true)} disabled={state === 'busy'}>
        {state === 'busy' ? 'Wird angefragt …' : label}
      </button>
    );
  }
  return (
    <button className="secondary" onClick={onClick} disabled={state === 'busy'}>
      {state === 'busy' ? 'Wird angefragt …' : label}
    </button>
  );
}

const loose = (title) =>
  String(title || '')
    .toLowerCase()
    .replace(/\([^()]*\)|\[[^[\]]*\]/g, '')
    .replace(/[\s\p{P}]+/gu, '');

// Auf der Künstlerseite: was Lidarr von diesem Künstler kennt, aber noch nicht auf dem Server liegt
export function MissingAlbums({ artist, have }) {
  const [albums, setAlbums] = useState([]);
  const [sent, setSent] = useState({}); // id → 'busy' | 'done'
  const [failure, setFailure] = useState(null);
  const mine = useMyRequests();

  useEffect(() => {
    let alive = true;
    api(`/requests/missing?artist=${encodeURIComponent(artist)}`)
      .then((data) => alive && setAlbums(data.albums))
      .catch(() => {}); // ohne Lidarr bleibt der Abschnitt einfach weg
    return () => {
      alive = false;
    };
  }, [artist]);

  const request = async (album) => {
    setFailure(null);
    setSent((s) => ({ ...s, [album.id]: 'busy' }));
    try {
      await api('/requests/album', { method: 'POST', body: { id: album.id } });
      setSent((s) => ({ ...s, [album.id]: 'done' }));
      reloadRequests();
    } catch (err) {
      setSent((s) => ({ ...s, [album.id]: undefined }));
      setFailure(`„${album.title}“ ließ sich nicht anfragen: ${err.message}`);
    }
  };

  const owned = new Set(have.map(loose));
  const missing = albums.filter((album) => !owned.has(loose(album.title)));
  if (!missing.length) return null;
  return (
    <>
      <h2 className="section-title">Noch nicht auf dem Server</h2>
      {failure && (
        <p className="error request-failure" role="alert">
          {failure}
        </p>
      )}
      <div className="grid">
        {missing.map((album) => (
          <div key={album.id} className="card suggestion">
            <Art src={album.image} />
            <strong>{album.title}</strong>
            <small>{[album.type, album.year].filter(Boolean).join(' · ')}</small>
            <RequestButton entry={requestFor(mine, { id: album.id })} state={album.requested ? 'done' : sent[album.id]} label="Anfragen" onClick={() => request(album)} />
          </div>
        ))}
      </div>
    </>
  );
}

const STATES = {
  downloading: 'Lädt',
  importPending: 'Wird einsortiert',
  importing: 'Wird einsortiert',
  imported: 'Fertig',
  failedPending: 'Fehlgeschlagen',
  failed: 'Fehlgeschlagen',
  queued: 'Wartet',
  paused: 'Pausiert',
  delay: 'Wartet',
};

function Queue({ refresh }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let alive = true;
    let timer;
    // Ein einzelner Aussetzer lässt die Liste stehen; die Meldung steht dann darüber
    const load = () =>
      api('/requests/queue')
        .then((d) => {
          if (!alive) return;
          setData(d);
          setError(null);
        })
        .catch((err) => alive && setError(err.message));
    const sync = () => {
      clearInterval(timer);
      if (document.hidden) return;
      load();
      timer = setInterval(load, 10000);
    };
    sync();
    document.addEventListener('visibilitychange', sync);
    return () => {
      alive = false;
      clearInterval(timer);
      document.removeEventListener('visibilitychange', sync);
    };
  }, [refresh, attempt]);
  const retry = () => {
    setError(null);
    setAttempt((n) => n + 1);
  };

  if (!data) return <Waiting error={error} retry={retry}>Lädt …</Waiting>;
  if (!data.items.length) return <p className="widget-note">Gerade lädt nichts. Angefragte Musik erscheint hier, sobald Lidarr eine Quelle gefunden hat.</p>;
  return (
    <>
      {error && <Waiting error={error} retry={retry} />}
      <ul className="downloads">
        {data.items.map((item) => (
          <li key={item.id}>
            <div>
              <strong>{item.title}</strong>
              <small>{[item.artist, !item.problem && (STATES[item.state] || item.state)].filter(Boolean).join(' · ')}</small>
              {item.problem && <small className="download-problem">Braucht Hilfe in Lidarr: {item.problem}</small>}
            </div>
            <span className="mono">{Math.round(item.progress * 100)} %</span>
            <span className={item.problem ? 'download-bar bad' : 'download-bar'}>
              <i style={{ transform: `scaleX(${item.progress})` }} />
            </span>
          </li>
        ))}
      </ul>
    </>
  );
}

// Lidarr einrichten: Adresse und API-Schlüssel, einmalig
function LidarrConnect({ suggested, onConnected }) {
  const [url, setUrl] = useState(suggested || '');
  const [apiKey, setApiKey] = useState('');
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api('/requests/connect', { method: 'POST', body: { url, apiKey } });
      onConnected();
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  };

  return (
    <form className="connect" onSubmit={submit}>
      <h2>
        Musik bei <em>Lidarr</em> anfragen
      </h2>
      <p className="dim">
        Fehlt dir ein Album, bestellt die App es bei Lidarr: Das sucht eine Quelle, lädt die Musik und sortiert sie in deine Bibliothek ein. Den
        API-Schlüssel findest du in Lidarr unter Einstellungen → Allgemein.
      </p>
      <label>
        Adresse von Lidarr
        <input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="http://192.168.1.60:8686" inputMode="url" autoCapitalize="none" autoCorrect="off" spellCheck={false} required />
      </label>
      <label>
        API-Schlüssel
        <input value={apiKey} onChange={(e) => setApiKey(e.target.value)} placeholder="32 Zeichen" autoComplete="off" autoCapitalize="none" autoCorrect="off" spellCheck={false} required />
      </label>
      {error && <p className="error" role="alert">{error}</p>}
      <button className="primary" disabled={busy}>
        {busy ? 'Wird verbunden …' : 'Verbinden'}
      </button>
    </form>
  );
}

export default function Requests({ term, onReady }) {
  const [status, setStatus] = useState(null);
  const [results, setResults] = useState(null);
  const [error, setError] = useState(null);
  const [sent, setSent] = useState({}); // id → 'busy' | 'done'
  const [failure, setFailure] = useState(null);
  const [refresh, setRefresh] = useState(0);
  const [attempt, setAttempt] = useState(0);
  const mine = useMyRequests();

  const loadStatus = () => {
    api('/requests/status').then(setStatus).catch((err) => setStatus({ configured: true, ready: false, error: err.message }));
  };
  useEffect(loadStatus, []);
  // Erst mit eingerichtetem Lidarr sucht das Feld oben nach Musik zum Anfragen
  const ready = Boolean(status?.ready);
  useEffect(() => onReady?.(ready), [ready, onReady]);
  const retryStatus = () => {
    setStatus(null);
    loadStatus();
  };
  const disconnect = async () => {
    await api('/requests/disconnect', { method: 'POST' }).catch(() => {});
    loadStatus();
  };

  useEffect(() => {
    setFailure(null);
    if (!term || !status?.ready) {
      setResults(null);
      setError(null);
      return undefined;
    }
    let alive = true;
    setResults(null);
    setError(null);
    api(`/requests/search?q=${encodeURIComponent(term)}`)
      .then((data) => alive && setResults(data))
      .catch((err) => alive && setError(err.message));
    return () => {
      alive = false;
    };
  }, [term, status?.ready, attempt]);

  const request = async (kind, item) => {
    setFailure(null);
    setSent((s) => ({ ...s, [item.id]: 'busy' }));
    try {
      await api(`/requests/${kind}`, { method: 'POST', body: { id: item.id } });
      setSent((s) => ({ ...s, [item.id]: 'done' }));
      setRefresh((n) => n + 1);
      reloadRequests();
    } catch (err) {
      setSent((s) => ({ ...s, [item.id]: undefined }));
      setFailure(`„${item.title || item.name}“ ließ sich nicht anfragen: ${err.message}`);
    }
  };

  if (!status) return <Waiting retry={loadStatus}>Lidarr wird gefragt …</Waiting>;
  if (!status.configured) return <LidarrConnect suggested={status.url} onConnected={loadStatus} />;
  if (!status.ready) {
    return (
      <>
        <Waiting error={status.error || 'In Lidarr fehlen noch Musikordner oder Profile.'} retry={retryStatus} />
        {status.error && <p className="request-lead">Anfragen geht erst wieder, wenn Lidarr läuft. Deine Musik kannst du ganz normal weiterhören.</p>}
        <MyRequests />
        {!status.shared && (
          <div className="request-disconnect">
            <ConfirmButton label="Lidarr neu einrichten" confirmLabel="Wirklich neu einrichten" onConfirm={disconnect} />
          </div>
        )}
      </>
    );
  }

  if (!term) {
    return (
      <>
        <p className="request-lead">
          Such oben nach einem Künstler oder Album, das dir fehlt. Lidarr sucht eine Quelle, lädt die Musik und sortiert sie in deine Bibliothek ein.
        </p>
        <MyRequests />
        <h2 className="section-title">Lädt gerade</h2>
        <Queue refresh={refresh} />
        {/* Kommt Lidarr über den Server, gibt es in der App nichts zu trennen */}
        {!status.shared && (
          <div className="request-disconnect">
            <ConfirmButton label="Lidarr trennen" onConfirm={disconnect} />
          </div>
        )}
      </>
    );
  }

  const again = () => setAttempt((n) => n + 1);
  if (error || !results) return <Waiting key={term} error={error} retry={again}>Lidarr sucht nach „{term}“ …</Waiting>;
  if (!results.artists.length && !results.albums.length) return <p className="widget-note" role="status">Lidarr findet nichts zu „{term}“. Prüf die Schreibweise oder such nur nach dem Künstler.</p>;

  return (
    <>
      {failure && (
        <p className="error request-failure" role="alert">
          {failure}
        </p>
      )}
      {results.albums.length > 0 && (
        <>
          <h2 className="section-title">Alben</h2>
          <ul className="request-list">
            {results.albums.map((album) => (
              <li key={album.id}>
                <Art src={album.image} />
                <div>
                  <strong>{album.title}</strong>
                  <small>{[album.artist, album.type, album.year].filter(Boolean).join(' · ')}</small>
                </div>
                <RequestButton entry={requestFor(mine, { id: album.id })} inLibrary={album.inLibrary} state={sent[album.id] || (album.requested ? 'done' : undefined)} label="Anfragen" onClick={() => request('album', album)} />
              </li>
            ))}
          </ul>
        </>
      )}
      {results.artists.length > 0 && (
        <>
          <h2 className="section-title">Künstler</h2>
          <ul className="request-list">
            {results.artists.map((artist) => (
              <li key={artist.id}>
                <Art src={artist.image} round />
                <div>
                  <strong>{artist.name}</strong>
                  <small>{artist.note || 'Künstler'}</small>
                </div>
                <RequestButton entry={requestFor(mine, { id: artist.id })} inLibrary={artist.inLibrary} state={sent[artist.id]} label="Alle Alben anfragen" confirm="Wirklich alle anfragen" onClick={() => request('artist', artist)} />
              </li>
            ))}
          </ul>
        </>
      )}
    </>
  );
}
