import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { api, jf } from './api.js';
import { Cover } from './Cover.jsx';
import Dialog from './Dialog.jsx';
import { Icon } from './icons.jsx';
import { toTrack, usePlayerActions } from './player.jsx';
import { useTint } from './tint.js';
import Waiting from './Waiting.jsx';
import { HELIX_WAVE, NET_LABEL, NET_LABEL_HUB, curve, edge, helix, isWired, layoutNet, plainSize, pulseOf, revealDelay } from './dnaLayout.js';
import './dna.css';

// SongDNA: Graph aus Songs und Personen der eigenen Bibliothek. Song-Seite, Person-Seite und Paar-Seite liegen als
// Ebenen auf dem Navigationsstapel in pages/Music.jsx; von jeder geht es zu den Nachbarn weiter. Dazu die Karte im
// großen Player (DnaCard). Daten kommen vom Server (/music/dna/…), Styles: dna.css

// Ansichten für den Stapel (open(view), openInMusic(view)); id ist der React-Schlüssel der Ebene
// tintId: Bild, nach dessen Farbe die Seite getönt ist; Person- und Paar-Seite erben es von der Seite, von der man kam
export const songView = (id, name, imageId = null, tintId = imageId) => ({ type: 'dna-song', id: `dna:song:${id}`, songId: id, name, imageId, tintId });
export const personView = (key, name, imageId = null, tintId = null) => ({ type: 'dna-person', id: `dna:person:${key}`, key, name, imageId, tintId });
export const pairView = (a, b, names = [], tintId = null) => ({ type: 'dna-pair', id: `dna:pair:${a}:${b}`, a, b, names, tintId });

const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
// Überschrift: lange Namen eine Stufe kleiner (dna.css .long), damit sie nicht über vier Zeilen laufen
const LONG_TITLE = 32;
// Noch längere (Zusätze wie „Extended Radio Edit Remastered 2024“) eine weitere Stufe kleiner: In 17 Zeilen am Handy
// stand sonst nur noch die Überschrift auf dem Bildschirm
const LONGER_TITLE = 64;
const titleClass = (text) => {
  const n = String(text || '').length;
  return n > LONGER_TITLE ? 'long longer' : n > LONG_TITLE ? 'long' : undefined;
};
// Rollengruppen mit je einer Akzentfarbe aus der Seitenfarbe (dna.css: --dna-c1 bis --dna-c3)
const GROUP_NAMES = { 1: 'Künstler', 2: 'Text und Komposition', 3: 'Produktion und Technik' };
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
const groupOf = (role) => ROLE_GROUP[role] || 1;
// Rollen als Text, jedes Wort in der Farbe seiner Gruppe
const Roles = ({ list }) =>
  list.map((role, i) => (
    <span key={role} className={`g${groupOf(role)}`}>
      {i ? ', ' : ''}
      {role}
    </span>
  ));

// Kulisse: das Cover riesig und weichgezeichnet hinter dem Kopf, dunkel abgedeckt, nach unten im Seitengrund auslaufend,
// darüber feines Korn (dna.css). Nur dieses eine Element wird weichgezeichnet.
function Backdrop({ imageId }) {
  return <div className="dna-bg" aria-hidden="true">{imageId ? <Cover id={imageId} size={96} /> : null}</div>;
}

// Kennzahlen unter dem Kopf: große Zahl, kleines graues Wort. items: [Zahl, Einzahl, Mehrzahl]; Nullen fallen weg
function Stats({ items }) {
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

const fromDna = (id, name) => ({ type: 'dna', id, label: 'Aus SongDNA', name });

// ── Daten ──
// Eine Anfrage je Pfad, gemerkt: Die Karte im Player und die Seite fragen dasselbe, der Server soll es nur einmal tun
const memory = new Map();
function ask(path) {
  let job = memory.get(path);
  if (!job) {
    job = api(path).then(
      (data) => {
        // Noch ohne MusicBrainz: nicht merken, die nächste Frage holt den neueren Stand
        if (data?.complete === false) memory.delete(path);
        return data;
      },
      (err) => {
        memory.delete(path);
        throw err;
      }
    );
    memory.set(path, job);
    if (memory.size > 60) memory.delete(memory.keys().next().value);
  }
  return job;
}

// Fehlt MusicBrainz/Genius noch (complete: false), holt der Server es im Hintergrund weiter. Die Seite fragt dann von
// selbst nach, bis es da ist: erst schnell (MusicBrainz braucht meist 2 bis 4 s), dann alle 3 s, höchstens 10 Mal
// (jede Frage wartet am Server bis zu 1,5 s, zusammen rund 40 s). Der alte Stand bleibt stehen, neue Kreise kommen dazu.
const REFRESH_TRIES = 10;
const REFRESH_PAUSES = [800, 1500, 2500];
const refreshPause = (round) => REFRESH_PAUSES[round] ?? 3000;

// path null: nichts fragen (Karte ohne passenden Titel)
function useDna(path) {
  const [state, setState] = useState({ path: null, data: null, error: null });
  const [attempt, setAttempt] = useState(0);
  const [refresh, setRefresh] = useState({ path, n: 0 });
  const round = refresh.path === path ? refresh.n : 0;
  useEffect(() => {
    if (!path) return undefined;
    let alive = true;
    let timer = null;
    if (attempt) memory.delete(path);
    ask(path)
      .then((data) => {
        if (!alive) return;
        setState({ path, data, error: null });
        if (data?.complete === false && round < REFRESH_TRIES) {
          timer = setTimeout(() => setRefresh({ path, n: round + 1 }), refreshPause(round));
        }
      })
      // Beim Nachfragen bleibt der letzte Stand stehen; nur ohne Stand zeigt die Seite den Fehler
      .catch((err) => alive && !round && setState({ path, data: null, error: err.message || 'Nicht erreichbar' }));
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [path, attempt, round]);
  const current = state.path === path;
  const data = current ? state.data : null;
  // waiting: MusicBrainz fehlt noch und die Seite fragt weiter nach
  const waiting = data?.complete === false && round < REFRESH_TRIES;
  const retry = () => {
    // Fehler weg, damit wieder „wird geladen“ steht, solange die neue Frage läuft
    setState((old) => ({ ...old, error: null }));
    setAttempt((n) => n + 1);
  };
  return { data, waiting, error: current ? state.error : null, retry };
}

// Vorladen: Der Player fragt die SongDNA des laufenden und des nächsten Titels schon, bevor jemand die Karte
// öffnet. Der Server holt dabei MusicBrainz/Genius im Hintergrund; ist der Titel dran, ist alles schon da.
const songPath = (track) => (!track || track.spotify || track.local || !track.id ? null : `/music/dna/song/${encodeURIComponent(track.id)}`);
export function useDnaPrefetch(current, next) {
  const now = songPath(current);
  const later = songPath(next);
  useEffect(() => {
    if (now) ask(now).catch(() => {});
    // Der nächste erst kurz danach, damit der laufende Titel Vorrang hat
    const timer = later ? setTimeout(() => ask(later).catch(() => {}), 1500) : null;
    return () => clearTimeout(timer);
  }, [now, later]);
}

// Abspielen: die Titel der Liste mit allen Feldern aus Jellyfin holen (toTrack), sonst aus den Angaben der Seite
const fallbackTrack = (song) => ({
  id: song.id,
  name: song.name,
  artist: (song.artists || []).join(', '),
  mainArtist: song.artists?.[0] || '',
  album: '',
  albumId: song.albumId || null,
  artistId: null,
  imageId: song.imageId || null,
  durationMs: 0,
  favorite: false,
});
async function tracksOf(songs) {
  const found = new Map();
  for (let i = 0; i < songs.length; i += 50) {
    const ids = songs.slice(i, i + 50).map((song) => song.id);
    try {
      const data = await jf('Items', { ids: ids.join(','), fields: 'ArtistItems,AlbumArtists' });
      for (const item of data.Items || []) found.set(item.Id, toTrack(item));
    } catch {
      // Ein Block ohne Antwort spielt mit den Angaben der Seite
    }
  }
  return songs.map((song) => found.get(song.id) || fallbackTrack(song));
}
// Nur der zuletzt angetippte Titel spielt: Bei schnellen Tipps kann eine ältere Abfrage später fertig werden und sonst
// den neueren Titel überschreiben
let playTurn = 0;
function usePlaySongs(from) {
  const player = usePlayerActions();
  return useCallback(
    async (songs, index) => {
      const turn = ++playTurn;
      const tracks = await tracksOf(songs);
      if (turn === playTurn) player.playTracks(tracks, index, { from });
    },
    [player, from]
  );
}


// ── Bausteine ──
// Rundes Bild oder, ohne Bild, ein Kreis mit dem Anfangsbuchstaben (Verlauf in der Seitenfarbe, dna.css)
function Face({ imageId, name, round = true, size = 240 }) {
  const initial = (name || '?').trim().charAt(0).toUpperCase() || '?';
  return (
    <span className={round ? 'dna-face' : 'dna-face square'}>
      {imageId ? <Cover id={imageId} size={size} className={round ? 'round' : undefined} /> : <span className="dna-letter" aria-hidden="true">{initial}</span>}
    </span>
  );
}

// Farbe der Seite als Eigenschaft (--dna-tint); ohne Farbe bleibt es neutral grau
const tintStyle = (tint) => (tint ? { '--dna-tint': tint } : undefined);

// Songs als Liste: Tipp auf die Zeile spielt (mit der ganzen Liste als Warteschlange), der Pfeil öffnet die Song-Seite.
// lines(song) liefert die Rollenzeilen unter dem Titel als { name, roles }.
// Lange Listen (eine Person mit 200 Songs) erscheinen in Stücken: Alle Zeilen mit Bild auf einmal waren am Handy eine
// einzige lange Aufgabe (rund 150 ms bei 4-facher Drosselung, danach hakte das Scrollen). Gespielt wird immer die
// ganze Liste. (content-visibility für die Zeilen probiert: Beim schnellen Wischen musste der Browser jede Zeile erst
// beim Hinscrollen berechnen, das ruckelte stärker als die einmalige Rechnung in Stücken.)
const ROWS_FIRST = 20;
const ROWS_STEP = 16;
const ROWS_PAUSE = 50;
function SongRows({ songs, lines, open, from }) {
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

function PlayAll({ songs, from }) {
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

// (Plätze, Linien, Helix: dnaLayout.js)
// Mit der Maus: Mausrad (senkrecht) schiebt waagerecht, solange noch Platz ist; Ziehen wischt. Ein Zug löst keinen Klick aus.
function useNetScroll() {
  const ref = useRef(null);
  const drag = useRef(null);
  // touched: Die Fläche wurde selbst bewegt (Finger, Maus, Rad); dann rückt das Netz die Mitte nicht mehr zurecht
  const touched = useRef(false);
  useEffect(() => {
    const el = ref.current;
    if (!el) return undefined;
    const mark = () => {
      touched.current = true;
    };
    el.addEventListener('touchstart', mark, { passive: true });
    const wheel = (e) => {
      touched.current = true;
      if (Math.abs(e.deltaY) <= Math.abs(e.deltaX)) return;
      const max = el.scrollWidth - el.clientWidth;
      if ((e.deltaY < 0 && el.scrollLeft <= 0) || (e.deltaY > 0 && el.scrollLeft >= max - 1) || max <= 0) return;
      e.preventDefault();
      el.scrollLeft += e.deltaY;
    };
    el.addEventListener('wheel', wheel, { passive: false });
    return () => {
      el.removeEventListener('wheel', wheel);
      el.removeEventListener('touchstart', mark);
    };
  }, []);
  return {
    ref,
    touched,
    onPointerDown: (e) => {
      touched.current = true;
      if (e.pointerType !== 'mouse' || e.button !== 0) return;
      drag.current = { x: e.clientX, left: ref.current.scrollLeft, moved: false, id: e.pointerId };
    },
    onPointerMove: (e) => {
      const d = drag.current;
      if (!d || d.id !== e.pointerId) return;
      if (!d.moved && Math.abs(e.clientX - d.x) > 5) {
        d.moved = true;
        ref.current.setPointerCapture(e.pointerId);
        ref.current.classList.add('dragging');
      }
      if (d.moved) ref.current.scrollLeft = d.left - (e.clientX - d.x);
    },
    onPointerUp: () => {
      ref.current?.classList.remove('dragging');
      // moved bleibt bis zum folgenden Klick stehen, der dann verworfen wird
      if (drag.current && !drag.current.moved) drag.current = null;
    },
    onClickCapture: (e) => {
      if (drag.current?.moved) {
        e.stopPropagation();
        e.preventDefault();
      }
      drag.current = null;
    },
  };
}

// Läuft nur, solange das Netz zu sehen ist: Endlos-Animationen kosten am Handy sonst Akku im Hintergrund
function useInView(ref) {
  const [seen, setSeen] = useState(true);
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof IntersectionObserver === 'undefined') return undefined;
    const io = new IntersectionObserver(([entry]) => setSeen(entry.isIntersecting));
    io.observe(el);
    return () => io.disconnect();
  }, [ref]);
  return seen;
}

// So viele Kreise (mit der Mitte) stehen im ersten Bild, danach kommen je Bild so viele dazu
const FIRST_NODES = 9;
const NODES_PER_FRAME = 8;

// nodes: { key, name, imageId, size, group (1 bis 3), lines: [Text], still } – der erste ist die Mitte. onPick(node, Element) macht
// die Kreise zu Knöpfen; ohne onPick (oder mit node.still) bleibt ein Kreis reine Anzeige. Unter dem
// Netz die Legende der vorkommenden Gruppen.
function Net({ nodes, onPick, label }) {
  const { spots, width, height } = layoutNet(nodes);
  const hub = spots[0];
  const { touched, ...scroll } = useNetScroll();
  const live = useInView(scroll.ref);
  // Ist das Netz breiter als die Fläche (Handy, Tablet), steht die Mitte beim Öffnen in der Bildmitte statt rechts
  // davon. Kommen Mitwirkende nach (MusicBrainz), rückt sie mit, bis man selbst wischt.
  useLayoutEffect(() => {
    const el = scroll.ref.current;
    if (!el) return undefined;
    const centre = () => {
      const max = el.scrollWidth - el.clientWidth;
      if (touched.current || max <= 0) return;
      const pad = parseFloat(getComputedStyle(el).paddingLeft) || 0;
      el.scrollLeft = Math.min(max, Math.max(0, pad + hub.x - el.clientWidth / 2));
    };
    centre();
    // Drehen des Geräts ändert die Breite: auch dann die Mitte wieder in die Mitte
    window.addEventListener('resize', centre);
    return () => window.removeEventListener('resize', centre);
  }, [hub.x, width, scroll.ref, touched]);
  // Kreis unter Maus oder Fokus: seine Linie leuchtet, die anderen treten zurück
  const [hot, setHot] = useState(null);
  // Die Helix hat Hunderte Teilstücke: nur neu rechnen, wenn sich die Breite ändert (nicht bei jedem Zeigen auf einen Kreis)
  const dna = useMemo(() => helix(width), [width]);
  const groups = [...new Set(nodes.map((n) => n.group))].sort();
  const uid = useId().replace(/:/g, '');
  const delays = spots.map((spot, i) => Math.max(0, Math.round(revealDelay(spot, hub, i)) || 0));
  const halo = hub.node.size + 22;
  // Erst die Kreise rund um die Mitte, der Rest folgt in den nächsten Bildern: 30 Kreise mit Bild und Text auf einmal
  // waren am Handy eine einzige lange Aufgabe (rund 110 ms bei 4-facher Drosselung), das Öffnen hakte
  const [limit, setLimit] = useState(FIRST_NODES);
  useEffect(() => {
    if (limit >= spots.length) return undefined;
    const frame = requestAnimationFrame(() => setLimit((n) => n + NODES_PER_FRAME));
    return () => cancelAnimationFrame(frame);
  }, [limit, spots.length]);
  const shown = Math.min(limit, spots.length);
  // Linien nur zu den Kreisen, die isWired auswählt; die Kurve wird einmal gerechnet und für Linie und Lichtpunkt genutzt
  const wires = spots.flatMap((spot, i) => (i > 0 && i < shown && isWired(spot, hub, i, spots.length - 1) ? [{ spot, i, e: edge(hub, spot) }] : []));
  // Umlaufbahnen als eigene kleine Fläche um die Mitte (dreht sich als Ganzes, siehe dna.css „Bewegung“)
  const orbit = hub.node.size / 2 + 104;
  const orbitBox = Math.ceil(orbit * 2 + 4);
  return (
    <>
      <div className={`dna-net${live ? ' live' : ''}${hot ? ' focus' : ''}`} role="group" aria-label={label} {...scroll}>
        <div className="dna-net-in" style={{ width, height }}>
          {/* Bewegte Teile liegen je auf einer eigenen Ebene (eigenes svg), damit das Handy sie nur verschiebt oder dreht,
              statt in jedem Bild das ganze Netz neu zu zeichnen. Reihenfolge = Tiefe: Helix, Bahnen, Linien, Lichtpunkte. */}
          {spots.length > 1 && (
            // Feste Hülle mit weichen Enden links und rechts; darin gleitet die Helix
            <div className="dna-helix-box" style={{ width, height }} aria-hidden="true">
              <svg className="dna-helix" width={width + HELIX_WAVE} height={height} style={{ '--wave': `${HELIX_WAVE}px` }}>
                <path className="back" d={dna.back} />
                {dna.rungs.map((d, g) => (
                  <path key={g} className={`rung g${g + 1}`} d={d} />
                ))}
                <path className="front" d={dna.front} />
              </svg>
            </div>
          )}
          {spots.length > 1 && (
            <svg className="dna-orbits" width={orbitBox} height={orbitBox} aria-hidden="true" style={{ left: hub.x - orbitBox / 2, top: hub.y - orbitBox / 2 }}>
              <circle cx={orbitBox / 2} cy={orbitBox / 2} r={hub.node.size / 2 + 46} />
              <circle cx={orbitBox / 2} cy={orbitBox / 2} r={orbit} />
            </svg>
          )}
          <svg className="dna-wires" width={width} height={height} aria-hidden="true">
            <defs>
              {wires.map(({ spot, i, e }) => (
                <linearGradient key={spot.node.key} id={`dl-${uid}-${i}`} gradientUnits="userSpaceOnUse" x1={e.x1} y1={e.y1} x2={e.x2} y2={e.y2}>
                  <stop offset="0" className="dna-stop" stopOpacity="0.85" />
                  <stop offset="1" className={`dna-stop g${spot.node.group}`} stopOpacity="0.35" />
                </linearGradient>
              ))}
            </defs>
            {wires.map(({ spot, i, e }) => (
              <g key={spot.node.key} className={`dna-wire g${spot.node.group}${hot === spot.node.key ? ' hot' : ''}`} style={{ '--delay': `${delays[i]}ms` }}>
                <path
                  className="dna-link"
                  d={curve(e)}
                  pathLength="100"
                  stroke={`url(#dl-${uid}-${i})`}
                  strokeWidth={(1.2 + 1.8 * Math.min(1, Math.max(0, (spot.node.size - 80) / 40))).toFixed(2)}
                />
              </g>
            ))}
          </svg>
          {/* Lichtpunkte: das Einzige, was in jedem Bild neu gezeichnet werden muss, darum allein auf ihrer Ebene */}
          <svg className="dna-pulses" width={width} height={height} aria-hidden="true">
            {wires.map(({ spot, i, e }) => {
              const pulse = pulseOf(spot.node.key);
              return (
                <path
                  key={spot.node.key}
                  className={`dna-pulse g${spot.node.group}`}
                  d={curve(e)}
                  pathLength="100"
                  style={{ '--delay': `${delays[i]}ms`, '--pulse': `${pulse.duration}s`, '--pulse-delay': `${pulse.delay}s` }}
                />
              );
            })}
          </svg>
          {spots.length > 1 && (
            <span className="dna-halo" aria-hidden="true" style={{ left: hub.x - halo / 2, top: hub.y - halo / 2, width: halo, height: halo }} />
          )}
          {spots.slice(0, shown).map(({ node, x, y }, i) => {
            const Tag = onPick && !node.still ? 'button' : 'div';
            const mark = i === 0 ? undefined : () => setHot(node.key);
            const unmark = () => setHot((k) => (k === node.key ? null : k));
            return (
              <Tag
                key={node.key}
                className={`dna-node g${node.group}${i === 0 ? ' hub' : ''}${hot === node.key ? ' hot' : ''}`}
                style={{ left: x - (i === 0 ? NET_LABEL_HUB : NET_LABEL) / 2, top: y - node.size / 2, width: i === 0 ? NET_LABEL_HUB : NET_LABEL, '--size': `${node.size}px`, '--delay': `${delays[i]}ms` }}
                onClick={Tag === 'button' ? (e) => onPick(node, e.currentTarget) : undefined}
                onPointerEnter={(e) => e.pointerType === 'mouse' && mark?.()}
                onPointerLeave={unmark}
                onFocus={mark}
                onBlur={unmark}
              >
                <Face imageId={node.imageId} name={node.name} />
                <span className="dna-label">
                  <strong title={node.name}>{node.name}</strong>
                  {node.lines.map((line) => (
                    <small key={line}>{line}</small>
                  ))}
                </span>
              </Tag>
            );
          })}
        </div>
      </div>
      {groups.length > 1 && (
        <ul className="dna-legend">
          {groups.map((g) => (
            <li key={g} className={`g${g}`}>
              <i aria-hidden="true" />
              {GROUP_NAMES[g]}
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

// ── Song-Seite ──
const rolesText = (roles) => (roles.length > 1 ? `${roles[0]} + ${plural(roles.length - 1, 'Rolle', 'Rollen')}` : roles[0] || '');

export function DnaSongPane({ id, name, imageId, tintId, open }) {
  const { data, waiting, error, retry } = useDna(`/music/dna/song/${encodeURIComponent(id)}`);
  const [pop, setPop] = useState(null);
  const track = data?.track;
  const people = data?.people || [];
  const uses = data?.samples?.uses || [];
  const usedIn = data?.samples?.usedIn || [];
  const from = fromDna(id, track?.name || name);
  const play = usePlaySongs(from);
  const cover = track?.imageId || imageId || tintId;
  const tint = useTint(cover);
  const meta = track ? [track.year, (track.artists || []).join(', ')].filter(Boolean).join(' • ') : '';
  const main = people.find((p) => p.main) || people[0];
  const nodes = main
    ? [main, ...people.filter((p) => p !== main)].map((person) => ({
        key: person.key,
        name: person.name,
        imageId: person.imageId,
        size: person === main ? 128 : (person.roles || []).includes('Mitwirkender Künstler') ? 108 : plainSize(person.key),
        group: person === main ? 1 : groupOf((person.roles || [])[0]),
        lines: [rolesText(person.roles || []), person.songs > 0 ? plural(person.songs, 'Song', 'Songs') : null].filter(Boolean),
        person,
      }))
    : [];
  return (
    <div className="dna" style={tintStyle(tint)}>
      <Backdrop imageId={cover} />
      <header className="dna-head song">
        <span className="dna-cover">
          <Cover id={track?.imageId || imageId} size={400} />
        </span>
        <div>
          <p className="dna-kind">SongDNA</p>
          <h1 className={titleClass(track?.name || name)}>{track?.name || name}</h1>
          {meta && <p className="dna-meta">{meta}</p>}
          {track && (
            <div className="actions">
              <button className="primary" onClick={() => play([track], 0)}>
                <Icon name="play" size={16} /> <span className="btn-text">Abspielen</span>
              </button>
            </div>
          )}
        </div>
        {data && people.length > 0 && (
          <Stats
            items={[
              [people.length, 'Mitwirkender', 'Mitwirkende'],
              [people.length > 1 ? new Set(nodes.map((n) => n.group)).size : 0, 'Rollengruppe', 'Rollengruppen'],
              [uses.length + usedIn.length, 'Sample', 'Samples'],
            ]}
          />
        )}
      </header>

      {!data && <Waiting error={error} retry={retry}>Mitwirkende werden geladen …</Waiting>}
      {data?.complete === false && (
        <p className="widget-note dna-hint" role="status">
          {waiting ? 'Weitere Mitwirkende werden geladen …' : 'Weitere Mitwirkende kommen beim nächsten Öffnen dazu.'}
        </p>
      )}

      {nodes.length > 0 && (
        <section>
          <h2 className="section-title">Mitwirkende</h2>
          <Net nodes={nodes} label="Mitwirkende" onPick={(node, anchor) => setPop({ person: node.person, anchor })} />
        </section>
      )}

      {(uses.length > 0 || usedIn.length > 0) && (
        <section>
          <h2 className="section-title">Samples</h2>
          <SampleList list={uses} label="Sample" open={open} tintId={cover} />
          <SampleList list={usedIn} label="Gesampelt in" open={open} tintId={cover} />
        </section>
      )}

      {data && !people.length && !uses.length && !usedIn.length && <p className="widget-note">Zu diesem Titel gibt es noch keine Daten.</p>}

      {pop && <PersonPop person={pop.person} anchor={pop.anchor} main={main} tintId={cover} open={open} onClose={() => setPop(null)} />}
    </div>
  );
}

function SampleList({ list, label, open, tintId }) {
  if (!list.length) return null;
  return (
    <ul className="dna-samples">
      {list.map((sample, i) => {
        const body = (
          <>
            <Face imageId={sample.imageId} name={sample.title} round={false} size={96} />
            <span>
              <strong>{sample.title}</strong>
              <small>{sample.artist}</small>
              <small>{label}</small>
            </span>
          </>
        );
        return (
          <li key={`${sample.title}-${i}`} className={sample.id ? undefined : 'off'}>
            {sample.id ? (
              <button className="dna-sample-main" onClick={() => open(songView(sample.id, sample.title, sample.imageId, sample.imageId || tintId))}>
                {body}
              </button>
            ) : (
              <div className="dna-sample-main">{body}</div>
            )}
          </li>
        );
      })}
    </ul>
  );
}

// Satz im Fenster unter dem Namen, aus person.songs und person.partners (Zahlen vom Server, können fehlen oder 0 sein).
// Rückgabe: Text oder null (dann fällt die Zeile weg).
function popText(person) {
  const songs = Number(person.songs) || 0;
  const partners = Number(person.partners) || 0;
  // Ohne Zahlen keine Zeile; nur ein Song ist dieser hier
  if (!songs) return null;
  if (songs === 1) return 'Nur auf diesem Song in deiner Bibliothek';
  if (!partners) return `${plural(songs, 'Song', 'Songs')} in deiner Bibliothek`;
  return `${plural(songs, 'Song', 'Songs')} in deiner Bibliothek, mit ${plural(partners, 'Mitwirkendem', 'Mitwirkenden')}`;
}

// Fenster zu einer Person der Song-Seite: ein Kärtchen mit Pfeil direkt am angetippten Kreis (unter ihm, sonst über
// ihm), über der Fläche. Läuft als natives Dialog-Fenster (Dialog.jsx): Esc und Zurück am Handy schließen es, ein Tipp
// daneben auch, und der Fokus geht danach zurück zum Kreis.
function PersonPop({ person, anchor, main, tintId, open, onClose }) {
  const other = main && main.key !== person.key ? main : null;
  const card = useRef(null);
  const [place, setPlace] = useState(null);
  // Wie viele Songs die Person mit dem Hauptkünstler hat, fragt das Fenster erst beim Öffnen
  const [shared, setShared] = useState(null);
  useEffect(() => {
    if (!other) return undefined;
    let alive = true;
    ask(`/music/dna/pair?a=${encodeURIComponent(other.key)}&b=${encodeURIComponent(person.key)}`)
      .then((data) => alive && setShared(data.songs?.length || 0))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [other, person.key]);

  // Platz: unter dem Kreis, wenn dort die ganze Karte hinpasst (am Handy bleibt unten die Leiste frei), sonst darüber
  useLayoutEffect(() => {
    const measure = () => {
      const el = card.current;
      // Kreis ist weg (Titel gewechselt, Seite neu gezeichnet): sonst bliebe ein unsichtbares Fenster offen
      if (!anchor.isConnected) {
        onClose();
        return;
      }
      if (!el) return;
      const rect = (anchor.querySelector('.dna-face') || anchor).getBoundingClientRect();
      const width = el.offsetWidth;
      const height = el.offsetHeight;
      const margin = 12;
      const reserve = innerWidth <= 760 ? 150 : margin;
      const centre = rect.left + rect.width / 2;
      const left = Math.min(Math.max(centre - width / 2, margin), Math.max(margin, innerWidth - width - margin));
      const below = rect.bottom + 12 + height <= innerHeight - reserve;
      const above = rect.top - 12 - height >= margin;
      const up = !below && above;
      const top = up ? rect.top - 12 - height : Math.min(rect.bottom + 12, Math.max(margin, innerHeight - reserve - height));
      setPlace({ left, top, arrow: Math.min(Math.max(centre - left, 22), width - 22), up });
    };
    measure();
    // Auch beim Scrollen darunter (Mausrad über dem Fenster, Wischen im Netz) bleibt die Karte am Kreis
    window.addEventListener('resize', measure);
    window.addEventListener('scroll', measure, true);
    return () => {
      window.removeEventListener('resize', measure);
      window.removeEventListener('scroll', measure, true);
    };
  }, [anchor, shared, onClose]);

  const go = (view) => {
    onClose();
    open(view);
  };
  return (
    <Dialog className="dna-pop" label={person.name} onClose={onClose} closeOnBackdrop focusSelf>
      <div
        ref={card}
        className={place?.up ? 'dna-pop-card up' : 'dna-pop-card'}
        style={place ? { left: place.left, top: place.top, '--arrow': `${place.arrow}px` } : { visibility: 'hidden' }}
      >
        <button className="dna-pop-head" onClick={() => go(personView(person.key, person.name, person.imageId, tintId))}>
          <Face imageId={person.imageId} name={person.name} size={160} />
          <span>
            <strong>{person.name}</strong>
            <small>{(person.roles || []).join(', ')}</small>
          </span>
          <i aria-hidden="true">›</i>
        </button>
        {popText(person) && <p className="dna-pop-text">{popText(person)}</p>}
        {other && shared > 0 && (
          <button className="dna-pop-pair" onClick={() => go(pairView(other.key, person.key, [other.name, person.name], tintId))}>
            <span className="dna-mini">
              <Face imageId={other.imageId} name={other.name} size={64} />
              <Face imageId={person.imageId} name={person.name} size={64} />
            </span>
            <span>{plural(shared, 'Song', 'Songs')} gemeinsam ansehen</span>
          </button>
        )}
      </div>
    </Dialog>
  );
}

// ── Person-Seite ──
export function DnaPersonPane({ keyName, name, imageId, tintId, open }) {
  const { data, error, retry } = useDna(`/music/dna/person?key=${encodeURIComponent(keyName)}`);
  const person = data?.person;
  const songs = data?.songs || [];
  const partners = data?.partners || [];
  const from = fromDna(`person:${keyName}`, person?.name || name);
  const shownName = person?.name || name;
  const shownImage = person ? person.imageId : imageId;
  const tint = useTint(tintId || shownImage);
  const most = Math.max(1, ...partners.map((p) => p.count));
  const nodes = [
    { key: keyName, name: shownName, imageId: shownImage, size: 128, group: 1, lines: [], still: true },
    ...partners.map((p) => ({
      key: p.key,
      name: p.name,
      imageId: p.imageId,
      // Je mehr gemeinsame Songs, desto größer: 80 bis 108 px
      size: most > 1 ? Math.round(80 + (28 * (p.count - 1)) / (most - 1)) : 92,
      group: 1,
      lines: [plural(p.count, 'gemeinsamer Song', 'gemeinsame Songs')],
      partner: p,
    })),
  ];
  return (
    <div className="dna" style={tintStyle(tint)}>
      <Backdrop imageId={tintId || shownImage} />
      <header className="dna-head person">
        <Face imageId={shownImage} name={shownName} size={400} />
        <div>
          <p className="dna-kind">SongDNA</p>
          <h1 className={titleClass(shownName)}>{shownName}</h1>
          {data && (
            <p className="dna-meta">
              in deiner Bibliothek
            </p>
          )}
          {data && (
            <div className="actions">
              <PlayAll songs={songs} from={from} />
            </div>
          )}
        </div>
        {data && (
          <Stats
            items={[
              [partners.length, 'Mitwirkender', 'Mitwirkende'],
              [songs.length, 'Song', 'Songs'],
            ]}
          />
        )}
      </header>
      {!data && <Waiting error={error} retry={retry}>Mitwirkende werden geladen …</Waiting>}
      {data && !songs.length && !partners.length && <p className="widget-note">Zu dieser Person gibt es in deiner Bibliothek noch keine Songs.</p>}
      {partners.length > 0 && (
        <section>
          <h2 className="section-title">Mitwirkende</h2>
          <Net nodes={nodes} label="Mitwirkende" onPick={(node) => open(pairView(keyName, node.key, [shownName, node.name], tintId || shownImage))} />
        </section>
      )}
      {songs.length > 0 && (
        <section>
          <h2 className="section-title">Songs</h2>
          <SongRows songs={songs} lines={(song) => (song.roles?.length ? [{ name: shownName, roles: song.roles }] : [])} open={open} from={from} />
        </section>
      )}
    </div>
  );
}

// ── Paar-Seite ──
export function DnaPairPane({ a, b, names = [], tintId, open }) {
  const { data, error, retry } = useDna(`/music/dna/pair?a=${encodeURIComponent(a)}&b=${encodeURIComponent(b)}`);
  const nameA = data?.a?.name || names[0] || a;
  const nameB = data?.b?.name || names[1] || b;
  const songs = data?.songs || [];
  const from = fromDna(`pair:${a}:${b}`, `${nameA} • ${nameB}`);
  const tint = useTint(tintId || data?.a?.imageId);
  return (
    <div className="dna" style={tintStyle(tint)}>
      <Backdrop imageId={tintId || data?.a?.imageId} />
      <header className="dna-head pair">
        <span className="dna-duo">
          <span className="g1">
            <Face imageId={data?.a?.imageId} name={nameA} size={300} />
          </span>
          <svg className="dna-duo-link" viewBox="0 0 100 40" preserveAspectRatio="none" aria-hidden="true">
            <path d="M0,20C30,0 70,40 100,20" />
          </svg>
          <span className="g2">
            <Face imageId={data?.b?.imageId} name={nameB} size={300} />
          </span>
        </span>
        <div>
          <p className="dna-kind">SongDNA</p>
          <h1>
            <button className="link dna-pair-a" onClick={() => open(personView(a, nameA, data?.a?.imageId, tintId))}>
              {nameA}
            </button>
            {/* Der Punkt dazwischen hängt per CSS am ersten Namen (dna.css .dna-pair-a::after), damit er beim Umbruch
                nicht die zweite Zeile beginnt */}{' '}
            <button className="link" onClick={() => open(personView(b, nameB, data?.b?.imageId, tintId))}>
              {nameB}
            </button>
          </h1>
          {data && <p className="dna-meta">{plural(songs.length, 'Song', 'Songs')} gemeinsam</p>}
          {data && (
            <div className="actions">
              <PlayAll songs={songs} from={from} />
            </div>
          )}
        </div>
      </header>
      {!data && <Waiting error={error} retry={retry}>Gemeinsame Songs werden geladen …</Waiting>}
      {data && !songs.length && <p className="widget-note">Die beiden haben keine gemeinsamen Songs in deiner Bibliothek.</p>}
      {songs.length > 0 && (
        <section>
          <h2 className="section-title">Songs</h2>
          <SongRows
            songs={songs}
            lines={(song) => [song.rolesA?.length && { name: nameA, roles: song.rolesA }, song.rolesB?.length && { name: nameB, roles: song.rolesB }].filter(Boolean)}
            open={open}
            from={from}
          />
        </section>
      )}
    </div>
  );
}

// ── Karte im Player ──
// variant 'depth': großer Player am Handy (Optik von np-card), 'panel': rechte Spalte am PC (Optik von now-panel-card).
// onOpen(view) öffnet die Song-Seite; im großen Player schließt der Aufrufer dabei den Player (go in PlayerDepth.jsx).
export function DnaCard({ track, variant = 'depth', onOpen }) {
  const id = songPath(track) ? track.id : null;
  // Wie die Seite: fehlt MusicBrainz noch, fragt die Karte von selbst nach. Die Karte steht sofort da: Bis die
  // Antwort kommt, zeigt sie den Hauptkünstler aus dem Titel selbst. Nur bei Fehler oder ganz ohne Personen bleibt sie weg.
  const { data, error, retry } = useDna(id ? songPath(track) : null);
  const tint = useTint(id ? track.imageId : null);
  if (!id || (data && !data.people?.length)) return null;
  // Fehler: nicht stumm verschwinden (dann fragt man sich, wo SongDNA geblieben ist), sondern sagen, was los ist
  if (error) {
    const failure = (
      <p className="widget-note failure" role="alert">
        SongDNA lässt sich gerade nicht laden.{' '}
        <button className="link" onClick={retry}>
          Erneut versuchen
        </button>
      </p>
    );
    return variant === 'panel' ? (
      <section className="now-panel-card now-panel-dna" aria-label="SongDNA">
        <h4>SongDNA</h4>
        {failure}
      </section>
    ) : (
      <section className="np-card np-card-dna" aria-label="SongDNA">
        <h2>SongDNA</h2>
        {failure}
      </section>
    );
  }
  const people = data?.people || [{ key: 'main', name: track.mainArtist || track.artist || '', imageId: track.artistId || null, main: true }];
  const main = people.find((p) => p.main) || people[0];
  const others = people.length - 1;
  const samples = (data?.samples?.uses?.length || 0) + (data?.samples?.usedIn?.length || 0);
  const first = data?.samples?.uses?.[0] || data?.samples?.usedIn?.[0];
  const firstLabel = data?.samples?.uses?.[0] ? 'Sample' : 'Gesampelt in';
  const second = !first ? people.find((p) => p !== main) : null;
  const line = data
    ? [plural(people.length, 'Mitwirkender', 'Mitwirkende'), samples ? plural(samples, 'Sample', 'Samples') : null].filter(Boolean).join(' • ')
    : 'Mitwirkende werden geladen …';
  const go = () => onOpen(songView(id, track.name, track.imageId));
  // Karte leicht in der Coverfarbe; ohne Farbe bleibt es bei der Farbe der Karte
  const mix = tint ? `color-mix(in srgb, ${tint} 24%, ${variant === 'panel' ? 'var(--panel)' : '#121212'})` : null;
  const body = (
    <>
      <div className="dna-card-bg" aria-hidden="true">{track.imageId ? <Cover id={track.imageId} size={96} /> : null}</div>
      <div className="dna-card-pair">
        <figure className="g1">
          <Face imageId={main.imageId} name={main.name} size={160} />
          <figcaption>
            <strong>{main.name}</strong>
            <small>{others > 0 ? `Hauptkünstler und ${others} weitere` : 'Hauptkünstler'}</small>
          </figcaption>
        </figure>
        {(first || second) && (
          <svg className="dna-card-link" viewBox="0 0 40 20" aria-hidden="true">
            <path d="M0,10C12,-2 28,22 40,10" />
          </svg>
        )}
        {first && (
          <figure className="g3">
            <Face imageId={first.imageId} name={first.title} round={false} size={160} />
            <figcaption>
              <strong>{first.title}</strong>
              <small>{firstLabel}</small>
            </figcaption>
          </figure>
        )}
        {second && (
          <figure className="g2">
            <Face imageId={second.imageId} name={second.name} size={160} />
            <figcaption>
              <strong>{second.name}</strong>
              <small>{second.roles?.[0] || ''}</small>
            </figcaption>
          </figure>
        )}
      </div>
      <div className="dna-card-foot">
        <div>
          <strong>{track.name}</strong>
          <small aria-live="polite">{line}</small>
        </div>
        <button className="dna-card-go" onClick={go} aria-label={`SongDNA von ${track.name} entdecken`}>
          Entdecken
        </button>
      </div>
    </>
  );
  if (variant === 'panel')
    return (
      <section className="now-panel-card now-panel-dna" aria-label="SongDNA" style={mix ? { background: mix, '--dna-tint': tint } : undefined}>
        <h4>SongDNA</h4>
        {body}
      </section>
    );
  return (
    <section className="np-card np-card-dna" aria-label="SongDNA" style={mix ? { '--card': mix, '--dna-tint': tint } : undefined}>
      <h2>SongDNA</h2>
      {body}
    </section>
  );
}
