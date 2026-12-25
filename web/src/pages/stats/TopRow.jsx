import Art from '../../Art.jsx';
import { Cover } from '../../Cover.jsx';
import { Eq } from '../../Eq.jsx';
import { openContextMenu } from '../../Menu.jsx';
import { toTrack } from '../../player.jsx';
import { TrackContextMenu } from '../../TrackMenu.jsx';
import { groupWho, listenersOf, songWho, whoProps } from '../music/PlaysWho.jsx';
import { amountText, pictureOf } from './tops.js';

// Wer wie oft: bei den Freunden aus den Hörern der Zeile, bei „Ich“ vom Server. Ohne Bibliotheks-Id bleibt die Zahl Text
function whoOf(show, { kind, entry, range, group, meId, spot }) {
  if (group) return entry.listeners?.length ? whoProps(show, { key: spot, people: listenersOf(entry.listeners, meId) }) : null;
  if (kind === 'tracks') return entry.item?.Id ? whoProps(show, { key: spot, load: songWho(entry.item.Id) }) : null;
  return entry.id ? whoProps(show, { key: spot, load: groupWho(kind === 'artists' ? 'artist' : 'album', entry.id, range) }) : null;
}

// Ein Platz einer Rangliste. Ob er als Zeile, als große Karte oder als Bild in einer wischbaren Reihe erscheint, regelt
// allein stats-tops.css nach Breite und Platz.
// item: der Titel aus der Bibliothek (Abspielen, Menü); now: was gerade läuft (useNow)
export function TopRow({ kind, entry, place, size = 300, item, now, onPick, showWho, range, group, meId }) {
  const picture = pictureOf(kind, entry);
  const round = kind === 'artists';
  const track = item ? toTrack(item) : null;
  const current = Boolean(track && now?.trackId === track.id);
  const who = whoOf(showWho, { kind, entry, range, group, meId, spot: `${kind}-${place}` });
  return (
    <li className={current ? 'top-row on' : 'top-row'} onContextMenu={track ? (e) => openContextMenu(e, { atPointer: true }) : undefined}>
      <button className="top-hit" onClick={onPick || undefined} disabled={!onPick}>
        <span className="top-no">{current ? <Eq still={!now.playing} label={now.playing ? 'läuft' : 'pausiert'} /> : place}</span>
        <span className={round ? 'top-pic round' : 'top-pic'}>{'src' in picture ? <Art src={picture.src} round={round} /> : <Cover id={picture.id} size={size} className={round ? 'round' : ''} />}</span>
        <span className="top-text">
          <strong title={entry.name}>{entry.name}</strong>
          {!round && entry.artist && <small>{entry.artist}</small>}
        </span>
        <span className={who ? 'top-amount stat-who' : 'top-amount'} {...(who || {})}>
          {amountText(kind, entry)}
        </span>
      </button>
      {track && <TrackContextMenu track={track} />}
    </li>
  );
}
