// Kopf und Hilfen der Detailseiten (Album, Künstler, Playlist, Favoriten)
import { useEffect, useState } from 'react';
import { cover } from '../../api.js';
import { Icon } from '../../icons.jsx';
import { toTrack, usePlayerActions } from '../../player.jsx';
import { useShuffle, usePlayToggle } from './PlayButtons.jsx';

// Suche in einer Liste: Titel, Künstler oder Album enthalten den Text
export const matchesQuery = (item, query) => {
  const q = query.trim().toLowerCase();
  return !q || [item.Name, item.Album, item.Artist, ...(item.Artists || [item.AlbumArtist])].some((text) => String(text || '').toLowerCase().includes(q));
};
// Farbe für den Verlauf oben auf Album- und Playlistseiten (phone.css: --head-tint)
export const tintStyle = (tint) => (tint ? { '--head-tint': tint } : undefined);

// PC (detail-desktop.css): Farbe für Verlauf und mitlaufende Leiste. Eigener Name, damit der Handy-Verlauf
// (--head-tint, phone.css) nicht auf Seiten anspringt, die ihn dort nie hatten.
export const ddStyle = (tint, art) => {
  if (!tint) return undefined;
  const style = { '--dd-tint': tint };
  // Dazu das Cover selbst als weicher Grund hinter dem Kopf (detail-desktop.css, ::after, dort weichgezeichnet).
  // 160 px reichen dafür; lokale Cover kommen nur in Originalgröße und bleiben deshalb beim Verlauf.
  const id = Array.isArray(art) ? art[0] : art;
  const url = typeof id === 'string' && !id.startsWith('local:') ? cover(id, 160, true) : null;
  if (url) style['--dd-art'] = `url("${url}")`;
  return style;
};
// Titelgröße nach Länge: lange Titel werden kleiner, kurze bleiben riesig
// Auch das längste Einzelwort zählt: „Lieblingssongs“ ist kurz, bricht aber nicht um und lief rechts aus dem Bild
export const titleStep = (text) => {
  const name = text || '';
  const word = name.split(/\s+/).reduce((max, w) => Math.max(max, w.length), 0);
  return name.length > 40 || word > 18 ? 'dd-long' : name.length > 22 || word > 11 ? 'dd-mid' : undefined;
};
// Gesamtdauer wie bei Spotify: "23 Min." oder "1 Std. 12 Min."
export function lengthText(items) {
  const minutes = Math.round(items.reduce((sum, t) => sum + (t.RunTimeTicks || 0), 0) / 600000000);
  return minutes >= 60 ? `${Math.floor(minutes / 60)} Std. ${minutes % 60} Min.` : `${minutes} Min.`;
}

// PC: Ist der Kopf der Seite aus dem Bild gescrollt? Dann erscheint die mitlaufende Leiste (DetailBar).
// Gibt [Ref für den Kopf, ob er hinausgescrollt ist] zurück.
export function useHeadPast() {
  const [node, setNode] = useState(null);
  const [past, setPast] = useState(false);
  useEffect(() => {
    if (!node) return undefined;
    const observer = new IntersectionObserver(([entry]) => setPast(!entry.isIntersecting), { root: node.closest('.page-wrap'), rootMargin: '-72px 0px 0px 0px' });
    observer.observe(node);
    return () => observer.disconnect();
  }, [node]);
  return [setNode, past];
}

// PC: Leiste in der Coverfarbe oben im Inhalt, sobald der Kopf hinausgescrollt ist: kleiner Abspielknopf und Titel.
// Am Handy ausgeblendet (detail-desktop.css). onPlay ersetzt das Abspielen der Titel (Künstlerseite).
export function DetailBar({ title, tint, past, items, from, onPlay }) {
  const player = usePlayerActions();
  const [shuffle] = useShuffle();
  const empty = !onPlay && !items?.length;
  const [on, press] = usePlayToggle(from, onPlay || (() => player.playTracks(items.map(toTrack), 0, { shuffle, from })));
  return (
    <div className="dd-bar-wrap">
      <div className={past ? 'dd-bar on' : 'dd-bar'} style={ddStyle(tint)} inert={!past}>
        <button className="dd-bar-play" onClick={press} disabled={empty} aria-label={`${title}: ${on ? 'Pause' : 'Abspielen'}`}>
          <Icon name={on ? 'pause' : 'play'} size={18} />
        </button>
        <strong>{title}</strong>
      </div>
    </div>
  );
}

// Schlichter Kopf ohne Cover (Genre, Verlauf, Heruntergeladen, Lokale Musik). Dieselbe Zeile steht zweimal da:
// detail-meta gilt am Handy, dd-meta am PC. dd-head: am PC derselbe Kopf wie Alben (runder Abspielknopf, detail-desktop.css).
export const PlainHead = ({ title, meta, children }) => (
  <header className="detail plain dd-head">
    <div>
      <h1>{title}</h1>
      <p className="detail-meta">{meta}</p>
      <p className="dd-meta">{meta}</p>
      {children}
    </div>
  </header>
);
