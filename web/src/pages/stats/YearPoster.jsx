import { useEffect, useState } from 'react';
import Dialog from '../../Dialog.jsx';
import { isNative } from '../../api.js';
import { canShareImages, saveImage, shareImage } from '../../native/shareImage.js';

const NAME = 'MX Audio – Mein Jahr.png';
const TITLE = 'Mein Jahr in Musik';

// make zeichnet das Schlussbild; null, solange die Bilder dafür noch laden
export function YearPoster({ make, format }) {
  const [file, setFile] = useState(null);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState(false);
  const [url, setUrl] = useState(null);
  useEffect(() => {
    let active = true;
    let src;
    if (!make) return undefined;
    const prepare = async () => {
      const canvas = make(format);
      const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
      if (!active) return;
      if (!blob) throw new Error('PNG');
      src = URL.createObjectURL(blob);
      setUrl(src);
      setFile(blob);
    };
    prepare().catch(() => { if (active) setNote('Das Bild konnte nicht erstellt werden.'); });
    return () => {
      active = false;
      if (src) URL.revokeObjectURL(src);
    };
  }, [make, format]);
  const exportImage = async (share) => {
    setBusy(true);
    setNote('');
    try {
      if (share) await shareImage(file, NAME, TITLE);
      else {
        await saveImage(file, NAME);
        if (isNative) setNote('In der Galerie gespeichert.');
      }
    } catch (error) {
      if (error?.name !== 'AbortError') setNote(share ? 'Teilen fehlgeschlagen.' : 'Speichern fehlgeschlagen.');
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="recap-export">
      <button className="story-solid" disabled={!file || busy} onClick={() => exportImage(false)}>Speichern</button>
      {canShareImages() && <button className="story-plain" disabled={!file || busy} onClick={() => exportImage(true)}>Teilen</button>}
      <button className="story-plain recap-preview" disabled={!file} onClick={() => setPreview(true)}>Vorschau</button>
      {preview && (
        <Dialog className="recap-poster" label="Jahresposter" onClose={() => setPreview(false)} closeOnBackdrop>
          <img src={url} alt="Dein Jahresposter mit Hörzeit und persönlichen Ranglisten" />
          <button className="story-solid" onClick={() => setPreview(false)}>Zurück zum Rückblick</button>
        </Dialog>
      )}
      {note && <p className="story-note" role="status">{note}</p>}
    </div>
  );
}
