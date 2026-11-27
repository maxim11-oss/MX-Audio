import { useEffect, useRef, useState } from 'react';
import { api, isNative } from './api.js';
import Dialog from './Dialog.jsx';
import './upload.css';

// Songs auf den Server legen (social/upload.js). Den Eintrag im Menü sehen nur Konten, die der Server freigeschaltet
// hat. Eine Datei nach der anderen; wer das Fenster schließt, lädt im Hintergrund weiter. Ist eine Datei oben,
// prüft man Künstler, Album und Titel (vorausgefüllt vom Server) und speichert sie erst dann in die Bibliothek.

const TYPES = ['.mp3', '.flac', '.m4a', '.ogg', '.opus', '.wav'];
const FIELDS = [
  ['artist', 'Künstler'],
  ['album', 'Album'],
  ['title', 'Titel'],
];
const doneText = (done) => [done?.artist, done?.title].filter(Boolean).join(' – ') || 'Hochgeladen';

export const openUpload = () => window.dispatchEvent(new Event('app:upload-open'));

// Ob dieses Konto hochladen darf. In der Handy-App gibt es das noch nicht.
export function useMayUpload() {
  const [allowed, setAllowed] = useState(false);
  useEffect(() => {
    if (isNative) return undefined;
    let alive = true;
    api('/music/upload')
      .then((res) => alive && setAllowed(Boolean(res?.allowed)))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);
  return allowed;
}

// XMLHttpRequest statt fetch, weil nur er beim Senden den Fortschritt meldet
const send = (file, onProgress) =>
  new Promise((resolve, reject) => {
    const request = new XMLHttpRequest();
    request.open('POST', `/api/music/upload?name=${encodeURIComponent(file.name)}`);
    request.setRequestHeader('Content-Type', 'application/octet-stream');
    request.upload.onprogress = (e) => e.lengthComputable && onProgress(Math.round((e.loaded / e.total) * 100));
    request.onload = () => {
      let data = null;
      try {
        data = JSON.parse(request.responseText);
      } catch {
        // dann gilt nur der Status
      }
      if (request.status >= 200 && request.status < 300) resolve(data);
      else reject(new Error(data?.error || `Das hat nicht geklappt (Fehler ${request.status}).`));
    };
    request.onerror = () => reject(new Error('Die App antwortet nicht.'));
    request.send(file);
  });

// 100 % heißt nur: bei der App angekommen. Danach geht die Datei noch zum Server und wird dort geprüft.
const progressText = (percent) => (percent < 100 ? `${percent} %` : 'Server prüft …');

export function UploadHost() {
  const [open, setOpen] = useState(false);
  const [rows, setRows] = useState([]);
  const [over, setOver] = useState(false);
  const queue = useRef([]);
  const working = useRef(false);
  const counter = useRef(0);
  const input = useRef(null);

  useEffect(() => {
    const show = () => setOpen(true);
    window.addEventListener('app:upload-open', show);
    return () => window.removeEventListener('app:upload-open', show);
  }, []);

  const change = (key, patch) => setRows((list) => list.map((row) => (row.key === key ? { ...row, ...patch } : row)));

  const work = async () => {
    if (working.current) return;
    working.current = true;
    while (queue.current.length) {
      const { key, file } = queue.current.shift();
      change(key, { state: 'busy', text: progressText(0) });
      try {
        const done = await send(file, (percent) => change(key, { text: progressText(percent) }));
        // Ohne "pending" hat ein älterer Dienst die Datei gleich abgelegt
        if (done?.pending) change(key, { state: 'review', text: 'Angaben prüfen', pending: done.pending, fields: { artist: done.artist, album: done.album, title: done.title } });
        else change(key, { state: 'done', text: doneText(done) });
      } catch (err) {
        change(key, { state: 'failed', text: err.message });
      }
    }
    working.current = false;
  };

  const add = (files) => {
    const added = [...files].map((file) => {
      const key = (counter.current += 1);
      const fits = TYPES.some((type) => file.name.toLowerCase().endsWith(type));
      if (fits) queue.current.push({ key, file });
      return { key, name: file.name, state: fits ? 'waiting' : 'failed', text: fits ? 'Wartet' : 'Diese Art von Datei geht nicht.' };
    });
    setRows((list) => [...list, ...added]);
    work();
  };

  // Bestätigen: erst jetzt landet die Datei in der Bibliothek. Klappt es nicht, bleiben die Felder stehen.
  const save = async (row) => {
    change(row.key, { state: 'saving', text: 'Wird gespeichert …' });
    try {
      const done = await api(`/music/upload/finish?id=${row.pending}`, { method: 'POST', body: row.fields });
      change(row.key, { state: 'done', text: doneText(done) });
    } catch (err) {
      change(row.key, { state: 'review', text: err.message, problem: true });
    }
  };
  const saveAll = async () => {
    for (const row of rows.filter((one) => one.state === 'review')) await save(row);
  };
  const discard = async (row) => {
    // Auch wenn der Server sie schon vergessen hat, verschwindet die Zeile
    await api(`/music/upload/pending?id=${row.pending}`, { method: 'DELETE' }).catch(() => {});
    setRows((list) => list.filter((one) => one.key !== row.key));
  };

  if (!open) return null;
  const unsaved = rows.filter((row) => row.state === 'review').length;
  const saving = rows.some((row) => row.state === 'saving');
  const running = rows.some((row) => row.state === 'waiting' || row.state === 'busy');
  const finished = rows.some((row) => row.state === 'done');
  return (
    <Dialog className="picker upload" label="Songs hochladen" onClose={() => setOpen(false)}>
      <div
        className={over ? 'picker-body upload-over' : 'picker-body'}
        onDragOver={(e) => {
          // Nur Dateien; markierter Text lässt sich weiter in die Felder ziehen
          if (!e.dataTransfer.types.includes('Files')) return;
          e.preventDefault();
          setOver(true);
        }}
        onDragLeave={(e) => !e.currentTarget.contains(e.relatedTarget) && setOver(false)}
        onDrop={(e) => {
          if (!e.dataTransfer.files.length) return;
          e.preventDefault();
          setOver(false);
          add(e.dataTransfer.files);
        }}
      >
        <h2>Songs hochladen</h2>
        <p className="dim">Dateien wählen oder hierher ziehen (MP3, FLAC, M4A, OGG, Opus, WAV). Alle Konten auf dem Server können sie dann hören.</p>
        <button className="secondary" onClick={() => input.current.click()}>
          Dateien wählen
        </button>
        <input
          ref={input}
          type="file"
          accept={TYPES.join(',')}
          multiple
          hidden
          onChange={(e) => {
            add(e.target.files);
            e.target.value = '';
          }}
        />
        {rows.length > 0 && (
          <ul className="upload-list" aria-live="polite">
            {rows.map((row) => (
              <li key={row.key} className={row.problem && row.state === 'review' ? 'failed' : row.state}>
                <strong>{row.name}</strong>
                <small>{row.text}</small>
                {row.state === 'review' && (
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      save(row);
                    }}
                  >
                    {FIELDS.map(([id, label]) => (
                      <label key={id}>
                        {label}
                        <input value={row.fields[id]} maxLength={200} onChange={(e) => change(row.key, { fields: { ...row.fields, [id]: e.target.value } })} />
                      </label>
                    ))}
                    <span className="upload-actions">
                      <button className="secondary">Speichern</button>
                      <button type="button" className="ghost" onClick={() => discard(row)}>
                        Verwerfen
                      </button>
                    </span>
                  </form>
                )}
              </li>
            ))}
          </ul>
        )}
        {unsaved > 1 && !running && !saving && (
          <button className="secondary" onClick={saveAll}>
            Alle {unsaved} speichern
          </button>
        )}
        {unsaved > 0 && <p className="dim">Noch nicht gespeicherte Dateien verwirft der Server nach 6 Stunden.</p>}
        {finished && !running && <p className="dim">Neue Titel erscheinen nach etwa einer Minute in der Bibliothek.</p>}
        <button className="ghost" onClick={() => setOpen(false)}>
          {running ? 'Im Hintergrund weiterladen' : 'Schließen'}
        </button>
      </div>
    </Dialog>
  );
}
