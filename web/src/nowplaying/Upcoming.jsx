import { memo, useMemo, useRef, useState } from 'react';
import { Cover } from '../Cover.jsx';
import { clock } from '../format.js';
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
      <button className="icon-btn queue-grip" data-queue-edit aria-label={`${t.name} verschieben`} {...gestures.grip}>
        <Icon name="menu" size={18} />
      </button>
    </li>
  );
});

// bare: Die Knöpfe stehen schon woanders (Leiste im Sheet am Handy)
export function Upcoming({ go, bare = false }) {
  const queue = usePlayerValue((p) => p.queue);
  const index = usePlayerValue((p) => p.index);
  const p = usePlayerActions();
  const upcoming = useMemo(() => queue.slice(index + 1, index + 41), [queue, index]);
  const keys = useMemo(() => queueKeys(upcoming), [upcoming]);
  // Am Handy: nach links wischen entfernt, am Griff (≡) ziehen sortiert um (Stellen sind Plätze in dieser Liste)
  const [dragging, setDragging] = useState(null);
  const [over, setOver] = useState(null);
  const host = useRef({});
  const move = (from, to) => p.moveInQueue(index + 1 + from, index + 1 + to);
  const remove = (i) => p.removeFromQueue(index + 1 + i);
  const touch = useQueueGestures({ move: (from, to) => host.current.move(from, to), remove: (i) => host.current.remove(i), setDragging, setOver });
  host.current = { touch, move, remove, jump: (i) => p.jumpTo(index + 1 + i) };
  // go kommt bei jedem Zeichnen des Players neu; die Zeilen halten eine feste Hülle
  const goNow = useRef(go);
  goNow.current = go;
  const goTo = useMemo(() => (go ? (target) => goNow.current(target) : undefined), [Boolean(go)]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!upcoming.length) return <p className="np-empty">Danach ist die Warteschlange zu Ende.</p>;
  return (
    <div className="np-queue-wrap">
      {!bare && <QueueActions />}
      <ol className="np-queue">
        {upcoming.map((t, i) => (
          <UpcomingRow
            key={keys[i]}
            t={t}
            i={i}
            last={i === upcoming.length - 1}
            mark={dragging === null ? '' : dragging === i ? 'dragging' : over === i ? (dragging < i ? 'drop-after' : 'drop-before') : ''}
            host={host}
            go={goTo}
          />
        ))}
      </ol>
    </div>
  );
}
