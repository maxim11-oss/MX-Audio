import { useEffect, useState } from 'react';
import { api, jf } from '../api.js';
import Dialog from '../Dialog.jsx';
import { matcher, tracksFromCSV } from '../importLib.js';

export const openImport = () => window.dispatchEvent(new Event('hub:import-open'));

// Jellyfin nimmt die Ids in der Adresse entgegen – in Portionen bleibt sie kurz genug
const PORTION = 200;

// Die ganze Bibliothek in der Form, die der Abgleich braucht
async function loadLibrary() {
  const data = await jf('Items', { includeItemTypes: 'Audio', recursive: true, enableUserData: false, enableImages: false, limit: 200000 });
  return data.Items.map((item) => ({ id: item.Id, title: item.Name, artist: item.Artists?.join(', ') || item.AlbumArtist || '', album: item.Album || '' }));
}

// Playlist-Import: liest Titel und Künstler aus einem Spotify-Link oder einer CSV-Datei und legt daraus
// eine Jellyfin-Playlist mit den Titeln an, die in der eigenen Bibliothek liegen
export default function Import() {
  const [open, setOpen] = useState(false);
  const [source, setSource] = useState('csv');
  const [spotify, setSpotify] = useState({ available: false, clientId: '' });
  const [clientId, setClientId] = useState('');
  const [link, setLink] = useState('');
  const [busy, setBusy] = useState(null);
  const [error, setError] = useState(null);
  const [result, setResult] = useState(null); // { name, items: [{ title, artist, found }] }
  const [name, setName] = useState('');
  const [done, setDone] = useState(null);

  useEffect(() => {
    const onOpen = () => {
      setOpen(true);
      setResult(null);
      setError(null);
      setDone(null);
      setBusy(null);
      api('/import/status')
        .then((status) => {
          setSpotify(status);
          setClientId(status.clientId);
          setSource(status.available ? 'spotify' : 'csv');
        })
        .catch(() => {});
    };
    window.addEventListener('hub:import-open', onOpen);
    return () => window.removeEventListener('hub:import-open', onOpen);
  }, []);

  if (!open) return null;
  const close = () => setOpen(false);

  const review = async (listName, wanted) => {
    setBusy('Gleiche mit deiner Bibliothek ab …');
    const find = matcher(await loadLibrary());
    setResult({ items: wanted.map((w) => ({ title: w.title, artist: w.artist, found: find(w) })) });
    setName(listName);
    setBusy(null);
  };
  const guard = async (work) => {
    setError(null);
    try {
      await work();
    } catch (err) {
      setError(err.message);
      setBusy(null);
    }
  };

  const fromSpotify = (e) => {
    e.preventDefault();
    guard(async () => {
      setBusy('Warte auf den Spotify-Login im Browser …');
      const data = await api('/import/spotify', { method: 'POST', body: { clientId, link } });
      if (!data.tracks.length) throw new Error('Die Playlist ist leer.');
      await review(data.name, data.tracks);
    });
  };
  const fromFile = (file) => {
    if (!file) return;
    guard(async () => {
      const wanted = tracksFromCSV(await file.text());
      if (!wanted.length) throw new Error('In der Datei wurden keine Titel gefunden. Sie braucht eine Spalte „Track Name“ und eine Spalte „Artist Name(s)“.');
      await review(file.name.replace(/\.csv$/i, '') || 'Import', wanted);
    });
  };

  const found = result ? result.items.filter((item) => item.found) : [];
  const create = (e) => {
    e.preventDefault();
    guard(async () => {
      setBusy('Lege die Playlist an …');
      const ids = [...new Set(found.map((item) => item.found.id))];
      const created = await api('/music/playlists', { method: 'POST', body: { name, ids: ids.slice(0, PORTION) } });
      for (let i = PORTION; i < ids.length; i += PORTION) {
        await api(`/music/playlists/${created.id}/items`, { method: 'POST', body: { ids: ids.slice(i, i + PORTION) } });
      }
      window.dispatchEvent(new Event('hub:playlists-changed'));
      setBusy(null);
      setDone(`„${name}“ ist angelegt, mit ${ids.length} Titeln.`);
      setTimeout(close, 1600);
    });
  };

  let body;
  if (done) {
    body = (
      <p className="picker-done" role="status">
        {done}
      </p>
    );
  } else if (busy) {
    body = <p className="widget-note">{busy}</p>;
  } else if (result) {
    const missing = result.items.length - found.length;
    body = (
      <>
        <p className="dim">
          {found.length} gefunden · {missing} nicht vorhanden
        </p>
        <ul className="import-list">
          {result.items.map((item, i) => (
            <li key={i} className={item.found ? undefined : 'missing'}>
              <span>
                <strong>{item.title}</strong>
                <small>{item.artist}</small>
              </span>
              <em>{item.found ? 'Gefunden' : 'Nicht vorhanden'}</em>
            </li>
          ))}
        </ul>
        {missing > 0 && <p className="dim">Fehlende Titel kannst du später in deine Jellyfin-Bibliothek legen und den Import wiederholen.</p>}
        {error && <p className="error" role="alert">{error}</p>}
        <form onSubmit={create}>
          <label>
            Name der Playlist
            <input value={name} onChange={(e) => setName(e.target.value)} maxLength={80} required />
          </label>
          <button className="secondary" disabled={!found.length}>
            Playlist anlegen ({found.length} Titel)
          </button>
        </form>
        <button className="ghost" onClick={() => setResult(null)}>
          Zurück
        </button>
      </>
    );
  } else {
    body = (
      <>
        <p className="dim">Die App liest nur Titel und Künstler. Abgespielt wird aus deiner Jellyfin-Bibliothek.</p>
        <div className="tabs" role="group" aria-label="Quelle">
          <button aria-pressed={source === 'spotify'} onClick={() => setSource('spotify')}>
            Spotify-Link
          </button>
          <button aria-pressed={source === 'csv'} onClick={() => setSource('csv')}>
            CSV-Datei
          </button>
        </div>
        {error && <p className="error" role="alert">{error}</p>}
        {source === 'csv' ? (
          <label className="import-field">
            CSV-Datei, zum Beispiel von exportify.net
            <input className="bare" type="file" accept=".csv,text/csv" onChange={(e) => fromFile(e.target.files[0])} />
          </label>
        ) : !spotify.available ? (
          <p className="widget-note">Der Spotify-Login geht nur im Programmfenster. Nimm hier die CSV-Datei.</p>
        ) : (
          <form className="import-spotify" onSubmit={fromSpotify}>
            <label>
              Spotify-Link
              <input value={link} onChange={(e) => setLink(e.target.value)} placeholder="https://open.spotify.com/playlist/…" required />
            </label>
            <label>
              Spotify Client-ID
              <input value={clientId} onChange={(e) => setClientId(e.target.value)} placeholder="32 Zeichen" required />
            </label>
            <p className="dim">
              Die Client-ID bekommst du, indem du auf developer.spotify.com/dashboard eine App anlegst und dort als Redirect-URI{' '}
              <code>http://127.0.0.1:8888/callback</code> einträgst. Sie ist kein Geheimnis. Beim Import öffnet sich der Browser zum Spotify-Login.
            </p>
            <button className="secondary">Importieren</button>
          </form>
        )}
        <button className="ghost" onClick={close}>
          Abbrechen
        </button>
      </>
    );
  }

  return (
    <Dialog className="picker import" label="Playlist importieren" onClose={close} closeOnBackdrop={!busy}>
      <div className="picker-body">
        <h2>{result && !done ? 'Import prüfen' : 'Playlist importieren'}</h2>
        {body}
      </div>
    </Dialog>
  );
}
