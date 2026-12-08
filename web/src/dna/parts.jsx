import { useEffect, useState } from 'react';
import { Cover } from '../Cover.jsx';
import { Icon } from '../icons.jsx';
import { songView, usePlaySongs } from './data.js';

// SongDNA, gemeinsame Bausteine der Seiten und des Netzes: Überschrift, Rollenfarben, Kulisse, Kennzahlen, Gesicht,
// Songliste, „Abspielen“

export const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
// Überschrift: lange Namen eine Stufe kleiner (dna.css .long), damit sie nicht über vier Zeilen laufen
const LONG_TITLE = 32;
// Noch längere (Zusätze wie „Extended Radio Edit Remastered 2024“) eine weitere Stufe kleiner: In 17 Zeilen am Handy
// stand sonst nur noch die Überschrift auf dem Bildschirm
const LONGER_TITLE = 64;
export const titleClass = (text) => {
  const n = String(text || '').length;
  return n > LONGER_TITLE ? 'long longer' : n > LONG_TITLE ? 'long' : undefined;
};
// Rollengruppen mit je einer Akzentfarbe aus der Seitenfarbe (dna.css: --dna-c1 bis --dna-c3)
export const GROUP_NAMES = { 1: 'Künstler', 2: 'Text und Komposition', 3: 'Produktion und Technik' };
const ROLE_GROUP = {
  Hauptkünstler: 1,
  'Mitwirkender Künstler': 1,
  Gesang: 1,
  Komponist: 2,
  Texter: 2,
  Autor: 2,
  Arrangeur: 2,
  Orchestrierung: 2,
  Dirigent: 2,
  Produzent: 3,
  Mix: 3,
  Mastering: 3,
  Technik: 3,
  Remix: 3,
  Programmierung: 3,
};
export const groupOf = (role) => ROLE_GROUP[role] || 1;
// Rollen als Text, jedes Wort in der Farbe seiner Gruppe
export const Roles = ({ list }) =>
  list.map((role, i) => (
    <span key={role} className={`g${groupOf(role)}`}>
      {i ? ', ' : ''}
      {role}
    </span>
  ));

// Kulisse: das Cover riesig und weichgezeichnet hinter dem Kopf, dunkel abgedeckt, nach unten im Seitengrund auslaufend,
// darüber feines Korn (dna.css). Nur dieses eine Element wird weichgezeichnet.
export function Backdrop({ imageId }) {
  return <div className="dna-bg" aria-hidden="true">{imageId ? <Cover id={imageId} size={96} /> : null}</div>;
}

// Kennzahlen unter dem Kopf: große Zahl, kleines graues Wort. items: [Zahl, Einzahl, Mehrzahl]; Nullen fallen weg
export function Stats({ items }) {
  const shown = items.filter(([n]) => n > 0);
  if (!shown.length) return null;
  return (
    <p className="dna-stats">
      {shown.map(([n, one, many]) => (
        <span key={many}>
          <b>{n}</b> {n === 1 ? one : many}
        </span>
      ))}
    </p>
  );
}


// ── Bausteine ──
// Rundes Bild oder, ohne Bild, ein Kreis mit dem Anfangsbuchstaben (Verlauf in der Seitenfarbe, dna.css)
export function Face({ imageId, name, round = true, size = 240 }) {
  const initial = (name || '?').trim().charAt(0).toUpperCase() || '?';
  return (
    <span className={round ? 'dna-face' : 'dna-face square'}>
      {imageId ? <Cover id={imageId} size={size} className={round ? 'round' : undefined} /> : <span className="dna-letter" aria-hidden="true">{initial}</span>}
    </span>
  );
}

// Farbe der Seite als Eigenschaft (--dna-tint); ohne Farbe bleibt es neutral grau
export const tintStyle = (tint) => (tint ? { '--dna-tint': tint } : undefined);

// Songs als Liste: Tipp auf die Zeile spielt (mit der ganzen Liste als Warteschlange), der Pfeil öffnet die Song-Seite.
// lines(song) liefert die Rollenzeilen unter dem Titel als { name, roles }.
// Lange Listen (eine Person mit 200 Songs) erscheinen in Stücken: Alle Zeilen mit Bild auf einmal waren am Handy eine
// einzige lange Aufgabe (rund 150 ms bei 4-facher Drosselung, danach hakte das Scrollen). Gespielt wird immer die
// ganze Liste. (content-visibility für die Zeilen probiert: Beim schnellen Wischen musste der Browser jede Zeile erst
// beim Hinscrollen berechnen, das ruckelte stärker als die einmalige Rechnung in Stücken.)
const ROWS_FIRST = 20;
const ROWS_STEP = 16;
const ROWS_PAUSE = 50;
export function SongRows({ songs, lines, open, from }) {
  const play = usePlaySongs(from);
  const [shown, setShown] = useState(ROWS_FIRST);
  useEffect(() => {
    if (shown >= songs.length) return undefined;
    const timer = setTimeout(() => setShown((n) => n + ROWS_STEP), ROWS_PAUSE);
    return () => clearTimeout(timer);
  }, [shown, songs.length]);
  return (
    <ol className="dna-songs">
      {songs.slice(0, shown).map((song, i) => (
        <li key={song.id}>
          <button className="dna-song-main" onClick={() => play(songs, i)} aria-label={`${song.name} abspielen`}>
            <Cover id={song.imageId} size={96} />
            <span>
              <strong>{song.name}</strong>
              <small>{(song.artists || []).join(', ')}</small>
              {lines(song).map((line) => (
                <small key={line.name} className="dna-role-line">
                  <b>{line.name}:</b> <Roles list={line.roles} />
                </small>
              ))}
            </span>
          </button>
          <button className="dna-song-go" onClick={() => open(songView(song.id, song.name, song.imageId))} aria-label={`SongDNA von ${song.name} öffnen`} title="SongDNA öffnen">
            <span aria-hidden="true">›</span>
          </button>
        </li>
      ))}
    </ol>
  );
}

export function PlayAll({ songs, from }) {
  const play = usePlaySongs(from);
  // Bei langen Listen dauert das Holen aus Jellyfin; solange ist der Knopf gesperrt (kein doppeltes Einreihen)
  const [busy, setBusy] = useState(false);
  const start = async () => {
    setBusy(true);
    try {
      await play(songs, 0);
    } finally {
      setBusy(false);
    }
  };
  return (
    <button className="primary" onClick={start} disabled={!songs.length || busy} aria-busy={busy || undefined}>
      <Icon name="play" size={16} /> <span className="btn-text">Abspielen</span>
    </button>
  );
}
