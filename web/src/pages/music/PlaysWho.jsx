import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { api } from '../../api.js';
import { Avatar } from '../../ShareSheet.jsx';

// Antippen der Zahl „Wiedergaben“ (Maxim 8.12.): wer den Song wie oft gehört hat, über alle Versionen zusammen und
// nach derselben Regel wie die Zahl selbst (server/music.js /plays/who). Konten, die ihre Hördaten nicht teilen,
// fehlen hier wie in der Zahl. Ein kleines Feld direkt an der Zahl, ohne die Seite abzudunkeln (das erste, ein
// Fenster in der Mitte, fand Maxim hässlich). Schließt bei Klick daneben, Esc und Scrollen.
// anchor: getBoundingClientRect() der angetippten Zahl
export default function PlaysWho({ item, anchor, onClose }) {
  const [state, setState] = useState({ data: null, error: null });
  const box = useRef(null);
  const [place, setPlace] = useState(null);

  useEffect(() => {
    let alive = true;
    api(`/music/plays/who?id=${item.Id}`)
      .then((data) => alive && setState({ data, error: null }))
      .catch((err) => alive && setState({ data: null, error: err.status === 409 ? err.message : 'Lässt sich gerade nicht laden.' }));
    return () => {
      alive = false;
    };
  }, [item.Id]);

  // Unter der Zahl, rechtsbündig mit ihr; passt es unten nicht, darüber. Immer ganz im Fenster.
  useLayoutEffect(() => {
    const element = box.current;
    if (!element) return;
    const { width, height } = element.getBoundingClientRect();
    const gap = 8;
    const left = Math.min(Math.max(12, anchor.right - width), window.innerWidth - width - 12);
    const below = anchor.bottom + gap + height <= window.innerHeight - 12;
    const top = below ? anchor.bottom + gap : Math.max(12, anchor.top - gap - height);
    setPlace({ left, top, below });
  }, [anchor, state]);

  useEffect(() => {
    // Ein Klick auf eine Zahl regelt das selbst (dieselbe schließt, eine andere öffnet dort)
    const away = (e) => !box.current?.contains(e.target) && !e.target.closest?.('.track-plays.who') && onClose();
    const key = (e) => e.key === 'Escape' && onClose();
    document.addEventListener('pointerdown', away, true);
    document.addEventListener('keydown', key);
    window.addEventListener('scroll', onClose, true);
    window.addEventListener('resize', onClose);
    return () => {
      document.removeEventListener('pointerdown', away, true);
      document.removeEventListener('keydown', key);
      window.removeEventListener('scroll', onClose, true);
      window.removeEventListener('resize', onClose);
    };
  }, [onClose]);

  const { data, error } = state;
  const top = data?.people[0]?.plays || 1;
  const people = data?.people.length || 0;
  // An den Körper der Seite gehängt: In der Liste lag es in deren Ebene, spätere Abschnitte malten darüber
  return createPortal(
    <div
      ref={box}
      className={place?.below === false ? 'plays-who above' : 'plays-who'}
      role="dialog"
      aria-label={`Wer ${item.Name} gehört hat`}
      style={place ? { left: place.left, top: place.top } : { visibility: 'hidden', left: 0, top: 0 }}
    >
      <p className="plays-who-sum">
        {data ? (
          <>
            <strong>{data.total.toLocaleString('de-DE')}</strong> {data.total === 1 ? 'Wiedergabe' : 'Wiedergaben'}
            {people > 1 && <span> · {people} Personen</span>}
          </>
        ) : (
          <span>{error || 'Wird geladen …'}</span>
        )}
      </p>
      {data && !people && <p className="plays-who-none">Noch hat niemand den Song ganz gehört.</p>}
      {people > 0 && (
        <ol className="plays-who-list">
          {data.people.map((person) => (
            <li key={person.id} className={person.me ? 'me' : undefined}>
              <Avatar id={person.id} name={person.name} />
              <span className="plays-who-name">{person.me ? 'Du' : person.name}</span>
              <span className="plays-who-n">{person.plays.toLocaleString('de-DE')}</span>
              {/* Anteil am Meistgehörten, damit man die Verteilung ohne Rechnen sieht */}
              <span className="plays-who-bar" aria-hidden="true">
                <i style={{ width: `${Math.max(4, (person.plays / top) * 100)}%` }} />
              </span>
            </li>
          ))}
        </ol>
      )}
    </div>,
    document.body
  );
}
