import { useEffect, useState, useSyncExternalStore } from 'react';
import { jf } from './api.js';
import { afterFirstScreenDelay } from './startGate.js';
import Dialog from './Dialog.jsx';
import { Icon } from './icons.jsx';
import './credits.css';

// Credits eines Titels wie bei Spotify: wer mitgewirkt hat, aus den Tags der Datei (Jellyfin liest Komponist,
// Texter, Produzent usw. als People). Genutzt von der Karte im großen Player am Handy (PlayerDepth.jsx), der Karte
// in der rechten Spalte am PC (NowPanel.jsx) und dem Fenster „Credits“ (openCredits, auch aus dem Titelmenü).

// Jellyfin-Art → Bezeichnung und Gruppe im Fenster
export const ROLES = [
  ['Composer', 'Komponist', 'write'],
  ['Lyricist', 'Texter', 'write'],
  ['Writer', 'Autor', 'write'],
  ['Producer', 'Produzent', 'make'],
  ['Arranger', 'Arrangeur', 'make'],
  ['Mixer', 'Mix', 'make'],
  ['Engineer', 'Technik', 'make'],
  ['Conductor', 'Dirigent', 'make'],
  ['Remixer', 'Remix', 'make'],
];
const GROUPS = [
  ['artist', 'Künstler'],
  ['write', 'Text und Komposition'],
  ['make', 'Produktion und Technik'],
];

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

// Eine Zeile je Person, in der Reihenfolge: erst die Interpreten, dann wie in den Tags. Wer mehreres gemacht hat,
// steht einmal mit allen Rollen („Interpret • Autor • Produzent“).
export function creditPeople(track, item) {
  const people = new Map();
  const add = (name, role, group) => {
    const key = name.trim().toLowerCase();
    if (!key) return;
    const person = people.get(key) || { name: name.trim(), roles: [], groups: new Set() };
    if (!person.roles.includes(role)) person.roles.push(role);
    person.groups.add(group);
    people.set(key, person);
  };
  for (const name of String(track?.artist || '').split(', ')) add(name, 'Interpret', 'artist');
  for (const person of item?.People || []) {
    const role = ROLES.find(([type]) => type === person.Type);
    if (role && person.Name) add(person.Name, role[1], role[2]);
  }
  return [...people.values()];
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
  const roleOf = (group) => new Set(ROLES.filter((role) => role[2] === group).map((role) => role[1]).concat(group === 'artist' ? ['Interpret'] : []));
  return (
    <Dialog className="picker credits-dialog" label={`Credits: ${track.name}`} onClose={close} closeOnBackdrop focusSelf>
      <header className="credits-head">
        <div>
          <h2>Credits</h2>
          <p>{track.name}</p>
        </div>
        <button className="icon-btn" onClick={close} aria-label="Schließen" title="Schließen">
          <Icon name="close" size={18} />
        </button>
      </header>
      <div className="credits-body">
        {GROUPS.map(([group, title]) => {
          const roles = roleOf(group);
          const here = people.filter((person) => person.groups.has(group));
          if (!here.length) return null;
          return (
            <section key={group}>
              <h3>{title}</h3>
              <ul>
                {here.map((person) => (
                  <li key={person.name}>
                    <strong>{person.name}</strong>
                    <small>{person.roles.filter((role) => roles.has(role)).join(' • ')}</small>
                  </li>
                ))}
              </ul>
            </section>
          );
        })}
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
            <small>{person.roles.join(' • ')}</small>
          </li>
        ))}
      </ul>
    </section>
  );
}
