import { memo } from 'react';
import { Icon } from '../icons.jsx';
import { PlaylistArt } from '../playlistArt.jsx';
import { defaultChoice, songsText } from '../playlistMembership.js';

// Eine Zeile: Cover, Name, Anzahl und rundes Häkchen. Nur einfache Werte als Eigenschaften, damit eine Auswahl
// nur die geänderte Zeile neu zeichnet (große Bibliotheken).
export const Row = memo(function Row({ id, kind, name, count, imageId, initial, choice, tab, onToggle, onFocusRow }) {
  const pending = initial === 'pending';
  const broken = initial === 'error';
  // Ungeprüfte Zeilen sind antippbar; das Häkchen zeigt "Prüft", bis etwas angetippt ist
  const mark = pending && choice === 'off' ? 'pending' : broken ? 'error' : choice;
  // Sagt gleich beim Antippen, was „Fertig“ tun wird
  const turned = !broken && choice !== defaultChoice(initial);
  const sub = kind === 'new' ? 'Wird mit „Fertig“ angelegt' : turned ? (choice === 'on' ? 'Wird hinzugefügt' : 'Wird entfernt') : broken ? 'Konnte nicht geprüft werden' : count != null ? songsText(count) : pending ? 'Prüft …' : '';
  return (
    <button
      type="button"
      className={turned ? 'atp-row turned' : 'atp-row'}
      role="checkbox"
      aria-checked={choice === 'partial' ? 'mixed' : choice === 'on'}
      aria-disabled={broken || undefined}
      data-nav
      data-row={id}
      tabIndex={tab ? 0 : -1}
      onClick={() => onToggle(id)}
      onFocus={() => onFocusRow(id)}
    >
      <span className="atp-art" aria-hidden="true">
        {kind === 'favorites' ? (
          <span className="atp-liked liked-art">
            <Icon name="heart-full" size={20} />
          </span>
        ) : kind === 'new' ? (
          <span className="atp-liked plain">
            <Icon name="plus" size={20} />
          </span>
        ) : (
          <PlaylistArt id={id} imageId={imageId} size={96} />
        )}
      </span>
      <span className="atp-text">
        <strong>{name}</strong>
        {sub && <small>{sub}</small>}
      </span>
      <span className={`atp-check ${mark}`} aria-hidden="true">
        {choice === 'on' && !broken && <Icon name="check" size={13} />}
      </span>
    </button>
  );
});
