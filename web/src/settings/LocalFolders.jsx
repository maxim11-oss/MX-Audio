import { useState } from 'react';
import { addLocalFolder, canPickFolder, pickFolder, removeLocalFolder, useLocalMusic } from '../localMusic.js';
import { Row } from './parts.jsx';

// Letzter Teil des Pfads, unter Windows wie unter Linux (C:\Musik\Rock → Rock)
const folderName = (path) => path.replace(/[\\/]+$/, '').split(/[\\/]/).pop() || path;

// Einstellungen → Offline und Speicher → Musikordner auf diesem PC. Neu eingelesen wird von selbst (beim Start, alle
// 15 Minuten und beim Öffnen von „Lokale Musik“). Darunter die gewählten Ordner mit Anzahl der
// Titel und je einem Knopf zum Entfernen (die Dateien selbst bleiben, wo sie sind).
export default function LocalFolders({ hint }) {
  const { local, error: loadError } = useLocalMusic();
  const [error, setError] = useState(null);
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  const run = async (work) => {
    setError(null);
    setBusy(true);
    try {
      await work();
      return true;
    } catch (err) {
      setError(err.message);
      return false;
    } finally {
      setBusy(false);
    }
  };
  const add = async () => {
    const path = await pickFolder();
    if (path) await run(() => addLocalFolder(path));
  };
  const folders = local?.folders || [];
  const status = local?.scanning ? 'Wird eingelesen …' : hint;
  return (
    <>
      <Row title="Musikordner auf diesem PC" hint={error || loadError || status}>
        {canPickFolder() && (
          <button className="secondary" disabled={busy} onClick={add}>
            Ordner hinzufügen
          </button>
        )}
      </Row>
      {/* Ohne Programmfenster (Entwicklung im Browser) gibt es keinen Ordner-Dialog: Pfad eintippen */}
      {!canPickFolder() && (
        <form
          className="set-row"
          onSubmit={async (e) => {
            e.preventDefault();
            if (typed.trim() && (await run(() => addLocalFolder(typed.trim())))) setTyped('');
          }}
        >
          <input value={typed} onChange={(e) => setTyped(e.target.value)} placeholder="/home/…/Musik" aria-label="Pfad des Musikordners" />
          <button className="secondary" disabled={busy || !typed.trim()}>
            Hinzufügen
          </button>
        </form>
      )}
      {/* Überschrift ist der Name des Ordners, darunter Anzahl und der volle Pfad */}
      {folders.map((folder) => (
        <Row key={folder.path} title={folderName(folder.path)} hint={[folder.missing ? 'Nicht gefunden (Laufwerk nicht eingehängt?)' : `${folder.count} Titel`, folder.path].join(' · ')}>
          <button className="ghost" disabled={busy} onClick={() => run(() => removeLocalFolder(folder.path))}>
            Entfernen
          </button>
        </Row>
      ))}
    </>
  );
}
