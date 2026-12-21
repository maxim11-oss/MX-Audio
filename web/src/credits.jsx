import { useEffect, useState, useSyncExternalStore } from 'react';
import { jf } from './api.js';
import { afterFirstScreenDelay } from './startGate.js';
import { Cover } from './Cover.jsx';
import Dialog from './Dialog.jsx';
import { creditPeople, creditRows } from './creditRows.js';
import { Icon } from './icons.jsx';
import './credits.css';

export { ROLES, creditPeople } from './creditRows.js';

// Credits eines Titels wie bei Spotify: wer mitgewirkt hat, aus den Tags der Datei (Jellyfin liest Komponist,
// Texter, Produzent usw. als People). Genutzt von der Karte im großen Player am Handy (PlayerDepth.jsx), der Karte
// in der rechten Spalte am PC (NowPanel.jsx) und dem Fenster „Credits“ (openCredits, auch aus dem Titelmenü).

// Eintrag des Titels aus Jellyfin samt Mitwirkenden. Titel von Spotify und lokale Dateien kennt Jellyfin nicht.
export function useTrackItem(track) {
  const [item, setItem] = useState(null);
  const id = !track || track.spotify || track.local ? null : track.id;
  useEffect(() => {
    let alive = true;
    setItem(null);
    if (!id) return undefined;
    afterFirstScreenDelay(150)
      .then(() => alive && jf(`Items/${id}`, { fields: 'People' }))
      .then((data) => data && alive && setItem(data))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [id]);
  return item;
}

// ── Ein Fenster für die ganze App ──
let open = null;
const watchers = new Set();
const emit = () => watchers.forEach((fn) => fn());
export function openCredits(track) {
  if (!track || track.spotify || track.local) return;
  open = { track, key: Date.now() };
  emit();
}
const close = () => {
  open = null;
  emit();
};

export function CreditsHost() {
  const current = useSyncExternalStore(
    (fn) => {
      watchers.add(fn);
      return () => watchers.delete(fn);
    },
    () => open
  );
  return current ? <CreditsDialog key={current.key} track={current.track} /> : null;
}

function CreditsDialog({ track }) {
  const item = useTrackItem(track);
  const people = creditPeople(track, item);
  const album = track.album || item?.Album;
  return (
    <Dialog className="picker credits-dialog" label={`Credits: ${track.name}`} onClose={close} closeOnBackdrop focusSelf>
      <header className="credits-head">
        {track.imageId && <Cover id={track.imageId} size={160} eager />}
        <div>
          <h2>Credits</h2>
          <p>{track.name}</p>
          {album && <small>{album}</small>}
        </div>
        <button className="icon-btn" onClick={close} aria-label="Schließen" title="Schließen">
          <Icon name="close" size={18} />
        </button>
      </header>
      <div className="credits-body">
        {creditRows(people).map(({ group, title, rows }) => (
          <section key={group}>
            <h3>{title}</h3>
            <dl>
              {rows.map(({ role, names }) => (
                <div key={role}>
                  <dt>{role}</dt>
                  {names.map((name) => (
                    <dd key={name}>{name}</dd>
                  ))}
                </div>
              ))}
            </dl>
          </section>
        ))}
        {item && people.every((person) => person.groups.size === 1 && person.groups.has('artist')) && (
          <p className="credits-none">In den Tags dieser Datei stehen keine weiteren Mitwirkenden.</p>
        )}
      </div>
    </Dialog>
  );
}

// Karte in der rechten Spalte am PC: die ersten drei Personen, „Alle anzeigen“ öffnet das Fenster
export function CreditsPanelCard({ track }) {
  const item = useTrackItem(track);
  if (!track || track.spotify || track.local) return null;
  const people = creditPeople(track, item);
  if (!people.length) return null;
  return (
    <section className="now-panel-card now-panel-credits" aria-label="Credits">
      <header>
        <h4>Credits</h4>
        <button className="link" onClick={() => openCredits(track)}>
          Alle anzeigen
        </button>
      </header>
      <ul>
        {people.slice(0, 3).map((person) => (
          <li key={person.name}>
            <strong>{person.name}</strong>
            <small>{person.roles.join(' · ')}</small>
          </li>
        ))}
      </ul>
    </section>
  );
}
