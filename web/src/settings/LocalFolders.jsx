import { useState } from 'react';
import { addLocalFolder, canPickFolder, pickFolder, removeLocalFolder, rescanLocal, useLocalMusic } from '../localMusic.js';
import { Row } from './parts.jsx';

// Einstellungen → Offline und Speicher → Musikordner auf diesem PC. Darunter die gewählten Ordner mit Anzahl der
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
      {folders.map((folder) => (
        <Row key={folder.path} title={folder.path} hint={folder.missing ? 'Nicht gefunden (Laufwerk nicht eingehängt?)' : `${folder.count} Titel`}>
          <button className="ghost" disabled={busy} onClick={() => run(() => removeLocalFolder(folder.path))}>
            Entfernen
          </button>
        </Row>
      ))}
      {folders.length > 0 && (
        <Row title="Neu einlesen" hint="Neue oder geänderte Dateien kommen auch von selbst dazu, alle 15 Minuten.">
          <button className="secondary" disabled={busy || local?.scanning} onClick={() => run(rescanLocal)}>
            Jetzt einlesen
          </button>
        </Row>
      )}
    </>
  );
}
