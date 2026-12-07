import { useRef, useState } from 'react';
import { jf } from './api.js';
import { artistsOf, resolveArtist } from './artistNames.js';
import { openInMusic } from './musicNav.js';

// Die Suche im Musikbereich nimmt von außen keinen Begriff an (Music.jsx kennt nur geöffnete Seiten). Darum
// wird das Suchfeld gefüllt, wie es ein Tippen täte. Am Handy gibt es das Feld nur im Reiter "Suche": den zuerst wählen.
export function openSearch(term) {
  const field = () => document.querySelector('label.search input[type="search"]');
  const fill = (input) => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, term);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  };
  const input = field();
  if (input) return fill(input);
  [...document.querySelectorAll('.bottom-nav button')].find((b) => /suche/i.test(b.textContent))?.click();
  let tries = 0;
  const wait = setInterval(() => {
    const now = field();
    if (now || ++tries > 20) {
      clearInterval(wait);
      if (now) fill(now);
    }
  }, 100);
}

// Öffnet, was resolveArtist liefert: die Künstlerseite oder, wenn kein Künstler eindeutig passt, die Suche
export function openArtistTarget(target) {
  if (!target) return;
  if (target.type === 'search') openSearch(target.term);
  else openInMusic(target);
}

// Der Weg vom Klick zum Ziel: mit sicherer Id sofort, sonst erst auflösen. go bekommt das Ziel
// ({ type: 'artist', id, name } oder { type: 'search', term }) und öffnet es (im großen Player: schließen und öffnen).
export async function openArtist(entry, go = openArtistTarget) {
  go(entry.id && !entry.check ? { type: 'artist', id: entry.id, name: entry.name } : await resolveArtist(entry, jf));
}

// Die Künstler eines Titels, jeder ein eigener Knopf. Die Trenner dazwischen sind Text und kein Link, so
// steht die Unterstreichung nur unter dem Namen selbst. Ohne Künstlerliste (Spotify, kein Konto): schlichter Text.
//  go      nimmt das Ziel (siehe openArtist)
//  touch   Tippfläche nach oben und unten vergrößern (großer Player am Handy), ohne die Zeile zu verschieben
//  inherit Farbe der Zeile übernehmen statt der Linkfarbe
//  inRow   in einer Titelzeile, die selbst ein Knopf ist: Spans mit role="link" statt Knöpfen (Knopf im Knopf ist
//          kein gültiges HTML), nur die Maus öffnet, Finger und Stift tippen wie bisher die ganze Zeile an
export default function ArtistLinks({ track, go, className = 'link', touch = false, inherit = false, inRow = false }) {
  const list = artistsOf(track);
  const [busy, setBusy] = useState(null);
  const running = useRef(false);
  if (!list.length) return track?.artist ?? '';
  const style = { ...(inherit ? { color: 'inherit' } : null), ...(touch ? { paddingBlock: '0.7rem', marginBlock: '-0.7rem' } : null) };
  const click = async (e, entry, i) => {
    if (inRow && e.nativeEvent.pointerType !== 'mouse') return;
    e.stopPropagation();
    if (running.current) return;
    running.current = true;
    setBusy(i);
    try {
      await openArtist(entry, go);
    } finally {
      running.current = false;
      setBusy(null);
    }
  };
  return list.map((entry, i) => (
    <span key={`${i}:${entry.name}`}>
      {i > 0 && entry.sep}
      {inRow ? (
        <span role="link" tabIndex={-1} className={className} aria-busy={busy === i || undefined} onClick={(e) => click(e, entry, i)} onDoubleClick={(e) => e.stopPropagation()}>
          {entry.name}
        </span>
      ) : (
      <button
        type="button"
        className={className}
        style={Object.keys(style).length ? style : undefined}
        aria-label={`Künstler öffnen: ${entry.name}`}
        aria-busy={busy === i || undefined}
        onClick={(e) => click(e, entry, i)}
      >
        {entry.name}
      </button>
      )}
    </span>
  ));
}
