import '../side-pages.css';
import { useEffect, useRef, useState } from 'react';
import { api } from '../api.js';
import Dialog from '../Dialog.jsx';
import { matchAll, tracksFromText } from '../importLib.js';
import { openInMusic } from '../musicNav.js';
import Waiting from '../Waiting.jsx';

export const openImport = () => window.dispatchEvent(new Event('app:import-open'));

// Jellyfin nimmt die Ids in der Adresse entgegen – in Portionen bleibt sie kurz genug
const PORTION = 200;
const SOURCES = [
  ['spotify', 'Spotify-Link'],
  ['file', 'Datei'],
  ['text', 'Text'],
];

// Die ganze Bibliothek in der Form, die der Abgleich braucht. Der Server merkt sie sich kurz;
// fresh holt sie neu, etwa wenn gerade Musik dazugekommen ist.
export async function loadLibrary(fresh = false) {
  return (await api(`/music/library${fresh ? '?fresh=1' : ''}`)).tracks;
}

const line = (item) => (item.artist ? `${item.artist} - ${item.title}` : item.title);

// Playlist-Import: liest Titel und Künstler aus einem Spotify-Link, einer Datei oder eingefügtem Text und
// legt daraus eine Jellyfin-Playlist mit den Titeln an, die in der eigenen Bibliothek liegen
export default function Import() {
  const [open, setOpen] = useState(false);
  const [source, setSource] = useState('file');
  const [spotify, setSpotify] = useState({ available: false, clientId: '' });
  const [clientId, setClientId] = useState('');
  const [link, setLink] = useState('');
  const [pasted, setPasted] = useState('');
  const [busy, setBusy] = useState(null);
  const [error, setError] = useState(null);
  const [items, setItems] = useState(null); // [{ title, artist, found, exact }]
  const [picked, setPicked] = useState(() => new Set());
  const [filter, setFilter] = useState('all');
  const [name, setName] = useState('');
  const [note, setNote] = useState(null);
  const [done, setDone] = useState(null);
  // Schon angelegte Playlist, falls danach etwas scheitert: Der nächste Versuch macht dort weiter, statt eine zweite anzulegen
  const begun = useRef(null); // { key, id, sent }

  useEffect(() => {
    const onOpen = () => {
      setOpen(true);
      setItems(null);
      setError(null);
      setDone(null);
      setBusy(null);
      setNote(null);
      // Schon holen, während die Quelle gewählt wird – bis zum Abgleich ist die Liste dann meist da
      loadLibrary().catch(() => {});
      api('/import/status')
        .then((status) => {
          setSpotify(status);
          setClientId(status.clientId);
          setSource(status.available && status.clientId ? 'spotify' : 'file');
        })
        .catch(() => {});
    };
    window.addEventListener('app:import-open', onOpen);
    return () => window.removeEventListener('app:import-open', onOpen);
  }, []);

  // Eine Playlist-Datei, die jemand auf das Fenster zieht, geht direkt in den Abgleich
  const [dropped, setDropped] = useState(null);
  const readFile = useRef(null);
  useEffect(() => {
    const hasFile = (e) => Array.from(e.dataTransfer?.types || []).includes('Files');
    const onOver = (e) => {
      if (hasFile(e)) e.preventDefault();
    };
    const onDrop = (e) => {
      if (!hasFile(e)) return;
      e.preventDefault();
      const file = Array.from(e.dataTransfer.files).find((f) => /\.(csv|tsv|txt|m3u8?)$/i.test(f.name));
      if (!file) return;
      openImport();
      setDropped(file);
    };
    window.addEventListener('dragover', onOver);
    window.addEventListener('drop', onDrop);
    return () => {
      window.removeEventListener('dragover', onOver);
      window.removeEventListener('drop', onDrop);
    };
  }, []);
  useEffect(() => {
    if (!open || !dropped) return;
    setDropped(null);
    readFile.current?.(dropped);
  }, [open, dropped]);

  if (!open) return null;
  const close = () => setOpen(false);

  const review = async (listName, wanted) => {
    setBusy('Gleiche mit deiner Bibliothek ab …');
    begun.current = null;
    const matched = matchAll(wanted, await loadLibrary());
    setItems(matched);
    setPicked(new Set(matched.flatMap((item, i) => (item.found ? [i] : []))));
    setFilter('all');
    setNote(null);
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
      // Der Server wartet bis zu zwei Minuten auf den Login und liest danach die Seiten der Playlist
      const data = await api('/import/spotify', { method: 'POST', body: { clientId, link }, timeout: 180000 });
      if (!data.tracks.length) throw new Error('Die Playlist ist leer.');
      await review(data.name, data.tracks);
    });
  };
  const fromText = (text, listName) =>
    guard(async () => {
      const wanted = tracksFromText(text);
      if (!wanted.length) throw new Error('Darin wurden keine Titel gefunden.');
      await review(listName, wanted);
    });
  const fromFile = async (file) => {
    if (file) fromText(await file.text(), file.name.replace(/\.[a-z0-9]+$/i, '') || 'Import');
  };

  readFile.current = fromFile;

  const chosen = items ? items.filter((item, i) => item.found && picked.has(i)) : [];
  const create = (e) => {
    e.preventDefault();
    guard(async () => {
      setBusy('Lege die Playlist an …');
      const ids = [...new Set(chosen.map((item) => item.found.id))];
      const key = JSON.stringify([name, ids]);
      if (begun.current?.key !== key) {
        const { id } = await api('/music/playlists', { method: 'POST', body: { name, ids: ids.slice(0, PORTION) } });
        begun.current = { key, id, sent: PORTION };
      }
      const created = begun.current;
      while (created.sent < ids.length) {
        await api(`/music/playlists/${created.id}/items`, { method: 'POST', body: { ids: ids.slice(created.sent, created.sent + PORTION) } });
        created.sent += PORTION;
      }
      // Fehlt etwas, merkt sich die App die ganze Liste: so stehen die fehlenden Titel später an ihrem Platz
      const list = items.map((item, i) => ({ title: item.title, artist: item.artist, album: item.album || undefined, id: item.found && picked.has(i) ? item.found.id : null }));
      if (list.some((entry) => !entry.id)) await api(`/import/lists/${created.id}`, { method: 'PUT', body: { items: list } });
      // Gibt es die Playlist bei Spotify, holt der Server ihr Bild (am Handy gibt es das nicht, dann bleibt die Collage)
      api('/music/playlist-covers', { method: 'POST' })
        .then((result) => result.updated && window.dispatchEvent(new Event('app:playlists-changed')))
        .catch(() => {});
      window.dispatchEvent(new Event('app:playlists-changed'));
      setBusy(null);
      setDone(`„${name}“ ist angelegt, mit ${ids.length === 1 ? '1 Titel' : `${ids.length} Titeln`}.`);
      setTimeout(() => {
        close();
        openInMusic({ type: 'playlist', id: created.id, name });
      }, 1200);
    });
  };

  let title = 'Playlist importieren';
  let body;
  if (done) {
    body = (
      <p className="picker-done" role="status">
        {done}
      </p>
    );
  } else if (busy) {
    body = <Waiting>{busy}</Waiting>;
  } else if (items) {
    title = 'Import prüfen';
    const missing = items.filter((item) => !item.found);
    const unsure = items.filter((item) => item.found && !item.exact);
    const shown = items.map((item, i) => [item, i]).filter(([item]) => (filter === 'missing' ? !item.found : filter === 'unsure' ? item.found && !item.exact : true));
    const toggle = (i) =>
      setPicked((current) => {
        const next = new Set(current);
        if (!next.delete(i)) next.add(i);
        return next;
      });
    const copyMissing = async () => {
      try {
        await navigator.clipboard.writeText(missing.map(line).join('\n'));
        setNote(missing.length === 1 ? '1 fehlender Titel kopiert.' : `${missing.length} fehlende Titel kopiert.`);
      } catch {
        setNote('Kopieren hat nicht geklappt.');
      }
    };
    body = (
      <>
        <div className="tabs" role="group" aria-label="Anzeigen">
          <button aria-pressed={filter === 'all'} onClick={() => setFilter('all')}>
            Alle ({items.length})
          </button>
          {unsure.length > 0 && (
            <button aria-pressed={filter === 'unsure'} onClick={() => setFilter('unsure')}>
              Unsicher ({unsure.length})
            </button>
          )}
          {missing.length > 0 && (
            <button aria-pressed={filter === 'missing'} onClick={() => setFilter('missing')}>
              Fehlen ({missing.length})
            </button>
          )}
        </div>
        {unsure.length > 0 && filter !== 'missing' && (
          <p className="dim">Bei „Ähnlich“ weicht der Titel in deiner Bibliothek leicht ab. Nimm den Haken weg, wenn es nicht derselbe ist.</p>
        )}
        <ul className="import-list">
          {shown.map(([item, i]) => (
            // i ist die feste Nummer in der Gesamtliste (nicht die Stelle in der gefilterten Ansicht), Titel können doppelt vorkommen
            <li key={i} className={item.found ? undefined : 'missing'}>
              <label>
                <input className="bare" type="checkbox" checked={picked.has(i)} disabled={!item.found} onChange={() => toggle(i)} aria-label={`${item.title} übernehmen`} />
                <span>
                  <strong>{item.title}</strong>
                  <small>{item.artist}</small>
                  {item.found && !item.exact && (
                    <small className="import-alt">
                      in der Bibliothek: {item.found.title} · {item.found.artist}
                    </small>
                  )}
                </span>
              </label>
              <em className={item.found && !item.exact ? 'unsure' : undefined}>{!item.found ? 'Fehlt' : item.exact ? 'Gefunden' : 'Ähnlich'}</em>
            </li>
          ))}
        </ul>
        {!chosen.length && <p className="dim">{missing.length === items.length ? 'Keiner dieser Titel liegt in deiner Bibliothek.' : 'Wähle mindestens einen Titel aus.'}</p>}
        {missing.length > 0 && (
          <p className="import-missing">
            <button type="button" className="ghost" onClick={copyMissing}>
              Fehlende Titel kopieren
            </button>
            <span className="dim" role="status">
              {note || 'Sie bleiben in der Playlist als „Nicht vorhanden“ an ihrem Platz stehen.'}
            </span>
          </p>
        )}
        {error && <p className="error" role="alert">{error}</p>}
        <form onSubmit={create}>
          <label>
            Name der Playlist
            <input value={name} onChange={(e) => setName(e.target.value)} maxLength={80} required />
          </label>
          <button className="primary" disabled={!chosen.length}>
            Playlist anlegen ({chosen.length} Titel)
          </button>
        </form>
        <button className="ghost" onClick={() => {
          setItems(null);
          setError(null);
        }}>
          Zurück
        </button>
      </>
    );
  } else {
    body = (
      <>
        <p className="dim">Die App liest nur Titel und Künstler. Abgespielt wird aus deiner Jellyfin-Bibliothek.</p>
        <div className="tabs" role="group" aria-label="Quelle">
          {SOURCES.map(([id, label]) => (
            <button key={id} aria-pressed={source === id} onClick={() => {
                setSource(id);
                setError(null);
              }}>
              {label}
            </button>
          ))}
        </div>
        {error && <p className="error" role="alert">{error}</p>}
        {source === 'file' && (
          <label className="import-field">
            <span>
              CSV-Datei (zum Beispiel von exportify.net), M3U-Playlist oder Textdatei.
              <span className="import-drag"> Du kannst sie auch einfach auf das Fenster ziehen.</span>
            </span>
            <span className="primary">Datei auswählen</span>
            <input className="bare sr-only" type="file" accept=".csv,.tsv,.txt,.m3u,.m3u8,text/csv,text/plain" onChange={(e) => {
                const file = e.target.files[0];
                // Dieselbe Datei darf nach einem Fehler noch einmal gewählt werden
                e.target.value = '';
                fromFile(file);
              }} />
          </label>
        )}
        {source === 'text' && (
          <form
            className="import-stack"
            onSubmit={(e) => {
              e.preventDefault();
              fromText(pasted, 'Import');
            }}
          >
            <label>
              Ein Titel je Zeile, am besten als „Künstler - Titel“
              <textarea value={pasted} onChange={(e) => setPasted(e.target.value)} rows={8} placeholder={'Kiri Vale - Paper Moons\nEli Rowan - Slow Orbit'} required />
            </label>
            <button className="primary">Abgleichen</button>
          </form>
        )}
        {source === 'spotify' &&
          (!spotify.available ? (
            <p className="widget-note">Der Spotify-Login geht nur in MX Audio am PC. Nimm hier eine Datei oder Text.</p>
          ) : (
            <form className="import-stack" onSubmit={fromSpotify}>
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
              <button className="primary">Importieren</button>
              <p className="dim">Alle Playlists und Lieblingstitel auf einmal, und immer aktuell: Einstellungen → Verbundene Dienste → Spotify spiegeln.</p>
            </form>
          ))}
        <button className="ghost" onClick={close}>
          Abbrechen
        </button>
      </>
    );
  }

  return (
    <Dialog className="picker import" label="Playlist importieren" onClose={close} closeOnBackdrop={!busy && !items}>
      <div className="picker-body">
        <h2>{title}</h2>
        {body}
      </div>
    </Dialog>
  );
}
