import { useEffect, useRef, useState } from 'react';
import { api, isNative } from './api.js';
import Dialog from './Dialog.jsx';
import './upload.css';

// Songs auf den Server legen (social/upload.js). Den Eintrag im Menü sehen nur Konten, die der Server freigeschaltet
// hat. Eine Datei nach der anderen; wer das Fenster schließt, lädt im Hintergrund weiter.

const TYPES = ['.mp3', '.flac', '.m4a', '.ogg', '.opus', '.wav'];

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
        change(key, { state: 'done', text: [done?.artist, done?.title].filter(Boolean).join(' – ') || 'Hochgeladen' });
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

  if (!open) return null;
  const running = rows.some((row) => row.state === 'waiting' || row.state === 'busy');
  const finished = rows.some((row) => row.state === 'done');
  return (
    <Dialog className="picker upload" label="Songs hochladen" onClose={() => setOpen(false)}>
      <div
        className={over ? 'picker-body upload-over' : 'picker-body'}
        onDragOver={(e) => {
          e.preventDefault();
          setOver(true);
        }}
        onDragLeave={(e) => !e.currentTarget.contains(e.relatedTarget) && setOver(false)}
        onDrop={(e) => {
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
              <li key={row.key} className={row.state}>
                <strong>{row.name}</strong>
                <small>{row.text}</small>
              </li>
            ))}
          </ul>
        )}
        {finished && !running && <p className="dim">Neue Titel erscheinen nach etwa einer Minute in der Bibliothek.</p>}
        <button className="ghost" onClick={() => setOpen(false)}>
          {running ? 'Im Hintergrund weiterladen' : 'Schließen'}
        </button>
      </div>
    </Dialog>
  );
}
