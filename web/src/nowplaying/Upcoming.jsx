import { memo, useMemo, useRef, useState } from 'react';
import { Cover } from '../Cover.jsx';
import { clock } from '../format.js';
import { useRowGlide } from '../glide.js';
import { canSaveQueue, saveQueueAsPlaylist } from './queueSave.js';
import { Icon } from '../icons.jsx';
import Menu, { openContextMenu } from '../Menu.jsx';
import { TrackMenuItems } from '../TrackMenu.jsx';
import { useQueueGestures } from '../queueGestures.js';
import { queueKeys } from '../queueKeys.js';
import { usePlayerActions, usePlayerValue } from '../player.jsx';

// Zwei dezente Textknöpfe im Kopf der Warteschlange: leeren (mit Rückgängig) und als Playlist speichern.
// Nur da, wenn Titel folgen. Spotify-Titel und lokale Dateien gehören nicht in Jellyfin-Playlists und fallen heraus.
// short: kurze Beschriftung für die schmale Leiste im Sheet am Handy (volle Namen als Hilfetext)
export function QueueActions({ short = false }) {
  const upcoming = usePlayerValue((p) => p.queue.length > p.index + 1);
  const queue = usePlayerValue((p) => p.queue);
  const index = usePlayerValue((p) => p.index);
  const { clearQueue } = usePlayerActions();
  if (!upcoming) return null;
  const save = () => saveQueueAsPlaylist(queue, index);
  const savable = canSaveQueue(queue, index);
  return (
    <div className="queue-actions">
      {savable && (
        <button type="button" className="link" onClick={save} aria-label="Als Playlist speichern" title="Als Playlist speichern">
          {short ? 'Speichern' : 'Als Playlist speichern'}
        </button>
      )}
      <button type="button" className="link" onClick={clearQueue} data-queue-edit aria-label="Warteschlange leeren" title="Warteschlange leeren">
        {short ? 'Leeren' : 'Warteschlange leeren'}
      </button>
    </div>
  );
}

// Eine Zeile von „Als Nächstes“, gemerkt. host hält Gesten und Befehle mit dem jeweils aktuellen Stand, damit eine Zeile
// nicht neu zeichnet, nur weil sich anderswo etwas ändert. i: Platz in dieser Liste (0 = der nächste Titel)
const UpcomingRow = memo(function UpcomingRow({ t, i, last, mark, host, go }) {
  // Die Geste der Zeile wird nur neu gebaut, wenn die Zeile ihren Platz wechselt
  const gestures = useMemo(() => ({ row: host.current.touch.row(i), grip: host.current.touch.grip(i) }), [host, i]);
  return (
    <li
      className={mark || undefined}
      {...gestures.row}
      onContextMenu={(e) => {
        if (!openContextMenu(e, { atPointer: true })) e.preventDefault();
      }}
    >
      <button className="np-row" onClick={() => host.current.jump(i)}>
        <Cover id={t.imageId} size={80} />
        <span>
          <strong title={t.name}>{t.name}</strong>
          <small title={t.artist}>{t.jamBy ? `${t.artist} · von ${t.jamBy}` : t.suggested ? `${t.artist} · Empfohlen` : t.artist}</small>
        </span>
        <span className="mono">{clock(t.durationMs / 1000)}</span>
      </button>
      {/* Ziehen geht nur mit der Maus; hier lässt sich die Reihenfolge auch mit Finger und Tastatur ändern */}
      <Menu label={`${t.name}: mehr`} head={{ imageId: t.imageId, title: t.name, subtitle: t.artist }}>
        <TrackMenuItems track={t} go={go} queue={false} onNext={i > 0 ? () => host.current.move(i, 0) : null}>
          {i > 0 && (
            <button role="menuitem" data-queue-edit onClick={() => host.current.move(i, i - 1)}>
              Nach oben
            </button>
          )}
          {!last && (
            <button role="menuitem" data-queue-edit onClick={() => host.current.move(i, i + 1)}>
              Nach unten
            </button>
          )}
          <button role="menuitem" onClick={() => host.current.remove(i)}>
            Aus der Warteschlange entfernen
          </button>
        </TrackMenuItems>
      </Menu>
      {/* Mit der Tastatur sortiert das Menü daneben um, der Griff ist nur zum Ziehen da */}
      <button className="icon-btn queue-grip" tabIndex={-1} data-queue-edit aria-label={`${t.name} verschieben`} {...gestures.grip}>
        <Icon name="menu" size={18} />
      </button>
    </li>
  );
});

// Platz machen, solange eine Zeile über der Liste schwebt: Die Zeilen zwischen ihrem alten und neuen Platz rücken eine
// Zeilenhöhe auf (songtext-plus.css), die Lücke wandert also mit dem Finger
function markOf(i, dragging, over) {
  if (dragging === null) return '';
  if (i === dragging) return 'dragging';
  if (over === null) return '';
  if (i > dragging && i <= over) return 'row-up';
  if (i < dragging && i >= over) return 'row-down';
  return '';
}

const SHOWN = 40;

// Kopf im großen Player am PC und Tablet: oben, was läuft, darunter abgesetzt „Als Nächstes“ mit den Aktionen
function QueueHead({ now }) {
  const track = usePlayerValue((p) => p.track);
  return (
    <>
      {now && track && (
        <section className="queue-now" aria-label="Läuft gerade">
          <h3>Läuft gerade</h3>
          <div className="queue-now-row">
            <Cover id={track.imageId} size={96} />
            <span>
              <strong title={track.name}>{track.name}</strong>
              <small title={track.artist}>{track.artist}</small>
            </span>
          </div>
        </section>
      )}
      <div className="queue-next-head">
        <h3>Als Nächstes</h3>
        <QueueActions short />
      </div>
    </>
  );
}

// bare: Kopf und Knöpfe stehen schon woanders (Leiste im Sheet am Handy)
// now: auch den laufenden Titel zeigen
export function Upcoming({ go, bare = false, now = true }) {
  const queue = usePlayerValue((p) => p.queue);
  const index = usePlayerValue((p) => p.index);
  const p = usePlayerActions();
  const upcoming = useMemo(() => queue.slice(index + 1, index + 1 + SHOWN), [queue, index]);
  const more = queue.length - index - 1 - upcoming.length;
  const keys = useMemo(() => queueKeys(upcoming), [upcoming]);
  // Am Handy: nach links wischen entfernt, am Griff (≡) ziehen sortiert um (Stellen sind Plätze in dieser Liste)
  const [dragging, setDragging] = useState(null);
  const [over, setOver] = useState(null);
  const list = useRef(null);
  // Entfernt, umsortiert oder ein Titel weiter: Die Zeilen gleiten an ihren neuen Platz
  const hold = useRowGlide(list, keys, dragging);
  const host = useRef({});
  const move = (from, to) => p.moveInQueue(index + 1 + from, index + 1 + to);
  const remove = (i) => p.removeFromQueue(index + 1 + i);
  const touch = useQueueGestures({ move: (from, to) => host.current.move(from, to), remove: (i) => host.current.remove(i), setDragging, setOver });
  host.current = { touch, move, remove, jump: (i) => p.jumpTo(index + 1 + i) };
  // go kommt bei jedem Zeichnen des Players neu; die Zeilen halten eine feste Hülle
  const goNow = useRef(go);
  goNow.current = go;
  const goTo = useMemo(() => (go ? (target) => goNow.current(target) : undefined), [Boolean(go)]); // eslint-disable-line react-hooks/exhaustive-deps
  // Vor dem Loslassen merken, wo die Zeilen stehen: Von dort gleiten sie an ihren Platz
  const drop = () => dragging !== null && hold();
  return (
    <div className="np-queue-wrap">
      {!bare && <QueueHead now={now} />}
      {!upcoming.length ? (
        <p className="queue-end">Danach ist die Warteschlange zu Ende.</p>
      ) : (
        <ol ref={list} className={dragging === null ? 'np-queue' : 'np-queue sorting'} onPointerUpCapture={drop} onPointerCancelCapture={drop}>
          {upcoming.map((t, i) => (
            <UpcomingRow key={keys[i]} t={t} i={i} last={i === upcoming.length - 1} mark={markOf(i, dragging, over)} host={host} go={goTo} />
          ))}
        </ol>
      )}
      {more > 0 && <p className="queue-end">{more === 1 ? 'und ein weiterer Titel' : `und ${more} weitere Titel`}</p>}
    </div>
  );
}
