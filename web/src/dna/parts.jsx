import { useEffect, useState } from 'react';
import { Cover } from '../Cover.jsx';
import { Icon } from '../icons.jsx';
import { songView, usePlaySongs } from './data.js';

// SongDNA, gemeinsame Bausteine der Seiten und des Netzes: Überschrift, Rollengruppen, Kulisse, Gesicht,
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
// Art der Verbindung im Netz (dna/net.css): 1 Künstler und Musiker, 2 Text und Komposition, 3 Produktion und Technik,
// 4 Samples. Jede Art hat ihren eigenen Ast; die Rolle steht dazu als Wort unter dem Namen.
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
// Kulisse: das Cover riesig und weichgezeichnet hinter dem Kopf, dunkel abgedeckt, nach unten im Seitengrund auslaufend,
// darüber feines Korn (dna.css). Nur dieses eine Element wird weichgezeichnet.
export function Backdrop({ imageId }) {
  return <div className="dna-bg" aria-hidden="true">{imageId ? <Cover id={imageId} size={96} /> : null}</div>;
}

// Überschrift eines Abschnitts mit der Anzahl dahinter; note: leiser Hinweis rechts daneben (z. B. „weitere werden geladen“)
export function Title({ children, count, note }) {
  return (
    <h2 className="section-title dna-title">
      {children}
      {count > 0 && <span className="dna-count">{count}</span>}
      {note && (
        <small role="status" className="dna-note">
          {note}
        </small>
      )}
    </h2>
  );
}

// ── Bausteine ──
// Anfangsbuchstaben: Vor- und Nachname, sonst einer. Nur Wörter, die mit einem Buchstaben beginnen
export const initials = (name) => {
  const words = String(name || '').split(/[\s-]+/).filter((word) => /^\p{L}/u.test(word));
  const picked = words.length > 1 ? [words[0], words[words.length - 1]] : words;
  return picked.map((word) => word.charAt(0).toUpperCase()).join('') || '?';
};

// Bild einer Person (rund) oder eines Titels (eckig), ohne Bild die Anfangsbuchstaben. fly: Schlüssel, unter dem das
// Bild beim Seitenwechsel wiedererkannt wird (flight.js)
export function Face({ imageId, name, round = true, size = 240, fly }) {
  return (
    <span className={round ? 'dna-face' : 'dna-face square'} data-fly={fly}>
      {imageId ? <Cover id={imageId} size={size} className={round ? 'round' : undefined} /> : <span className="dna-letter" aria-hidden="true">{initials(name)}</span>}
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
            <span className="dna-song-cover" data-fly={`s:${song.id}`}>
              <Cover id={song.imageId} size={96} />
            </span>
            <span>
              <strong>{song.name}</strong>
              <small>{(song.artists || []).join(', ')}</small>
              {lines(song).map((line) => (
                <small key={line.name} className="dna-role-line">
                  <b>{line.name}:</b> {line.roles.join(', ')}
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
