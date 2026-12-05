import './cover-zoom.css';
import { useState } from 'react';
import { Cover } from './Cover.jsx';
import Dialog from './Dialog.jsx';

// Cover groß ansehen, wie bei Spotify: Klick aufs Cover im Kopf einer Album- oder Playlistseite zeigt es groß
// auf abgedunkeltem Grund, darunter „Schließen“. Schließen auch mit Esc, mit Zurück am Handy und mit einem Klick
// neben das Bild. Das Cover bleibt dabei direkt im Kopf stehen (die Regeln in app.css zielen auf `> .cover`).
export function ZoomableCover({ id, size, label = 'Cover groß anzeigen' }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Cover id={id} size={size} onOpen={id ? () => setOpen(true) : undefined} openLabel={label} />
      {open && <CoverZoom id={id} small={size} onClose={() => setOpen(false)} />}
    </>
  );
}

// Unter dem großen Bild liegt das Cover aus dem Kopf (schon geladen, kommt sofort): Solange das große lädt, steht
// so schon das Bild da und wird nur schärfer, statt durchsichtig über der Seite einzublenden
function CoverZoom({ id, small, onClose }) {
  return (
    <Dialog className="cover-zoom" label="Cover" onClose={onClose} closeOnBackdrop focusSelf>
      <div className="cover-zoom-body" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
        <div className="cover-zoom-frame">
          <Cover id={id} size={small} eager sync />
          <Cover id={id} size={1280} eager />
        </div>
        <button className="cover-zoom-close" onClick={onClose}>
          Schließen
        </button>
      </div>
    </Dialog>
  );
}
