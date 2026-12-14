import { useEffect, useState } from 'react';
import Dialog from '../../Dialog.jsx';
import { isNative } from '../../api.js';
import { saveImage, shareImage } from '../../native/shareImage.js';
import { CARD_FONTS, drawYear } from '../../statCards.js';

export function YearPoster({ recap }) {
  const [file, setFile] = useState(null);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState(false);
  const [url, setUrl] = useState(null);
  useEffect(() => {
    let active = true;
    let src;
    const prepare = async () => {
      await Promise.allSettled(CARD_FONTS.map((font) => document.fonts.load(font)));
      if (!active) return;
      const canvas = drawYear(document.createElement('canvas'), recap);
      const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
      if (!active) return;
      if (!blob) throw new Error('PNG');
      src = URL.createObjectURL(blob);
      setUrl(src);
      setFile(new File([blob], 'MX Audio – Mein Jahr.png', { type: 'image/png' }));
    };
    prepare().catch(() => { if (active) setNote('Das Bild konnte nicht erstellt werden.'); });
    return () => {
      active = false;
      if (src) URL.revokeObjectURL(src);
    };
  }, [recap]);
  const title = 'Mein Jahr in Musik';
  const canShare = isNative || (file && navigator.canShare?.({ files: [file] }));
  const exportImage = async (share) => {
    setBusy(true);
    setNote('');
    try {
      if (share) {
        if (isNative) await shareImage(file, file.name, title);
        else await navigator.share({ files: [file], title });
      } else if (isNative) {
        await saveImage(file, file.name);
        setNote('In der Galerie gespeichert.');
      } else {
        const url = URL.createObjectURL(file);
        const link = Object.assign(document.createElement('a'), { href: url, download: file.name });
        document.body.append(link);
        link.click();
        link.remove();
        setTimeout(() => URL.revokeObjectURL(url), 2000);
      }
    } catch (error) {
      if (error?.name !== 'AbortError') setNote(share ? 'Teilen fehlgeschlagen.' : 'Speichern fehlgeschlagen.');
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="recap-export" onPointerDown={(e) => e.stopPropagation()} onPointerUp={(e) => e.stopPropagation()}>
      <button disabled={!file || busy} onClick={() => exportImage(false)}>Bild speichern</button>
      {canShare && <button disabled={!file || busy} onClick={() => exportImage(true)}>Teilen</button>}
      <button className="recap-preview" disabled={!file} onClick={() => setPreview(true)}>Vorschau</button>
      {preview && (
        <Dialog className="recap-poster" label="Jahresposter" onClose={() => setPreview(false)} closeOnBackdrop>
          <img src={url} alt="Dein Jahresposter mit Hörzeit und persönlichen Ranglisten" />
          <button onClick={() => setPreview(false)}>Zurück zum Rückblick</button>
        </Dialog>
      )}
      {note && <small role="status">{note}</small>}
    </div>
  );
}
