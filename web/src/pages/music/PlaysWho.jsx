import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { api } from '../../api.js';
import { count } from '../../format.js';
import { Avatar } from '../../ShareSheet.jsx';

// Wer etwas wie oft gehört hat (Maxim 8.12.: „überall wo man die Wiedergaben hat“). Ein kleines Feld direkt an der
// angetippten Stelle, ohne die Seite abzudunkeln (das erste, ein Fenster in der Mitte, fand Maxim hässlich). Schließt
// bei Klick daneben, Esc und wenn die Stelle beim Scrollen wegrutscht; dieselbe Stelle noch einmal schließt es auch.
// Die Zahlen kommen auf zwei Wegen:
//   load:   holt { total, people } selbst, für einen Song über alle Versionen (server/music.js /plays/who)
//   people: schon bekannt, etwa die Hörer einer Rangliste der Freunde-Statistik ({ id, name, plays, me })
// Konten, die ihre Hördaten nicht teilen, fehlen hier wie in der Zahl.

export const songWho = (id) => () => api(`/music/plays/who?id=${id}`);
// Künstler oder Album im Zeitraum der Statistik (server/music.js /plays/in)
export const groupWho = (kind, id, range) => () => api(`/music/plays/in?${new URLSearchParams({ range, [kind]: id })}`);

// unit: was gezählt wird, sonst Wiedergaben; die Profilbilder der Freunde-Statistik zeigen so Minuten
const PLAYS = { one: 'Wiedergabe', many: 'Wiedergaben' };

// Ab so vielen Pixeln gilt die angetippte Stelle als verschoben (Feld steht dann falsch und schließt)
const MOVED = 24;

// Hat sich die angetippte Stelle merklich bewegt? Ohne Element (oder nicht mehr auf der Seite) gilt: ja
export function anchorMoved(el, anchor, limit = MOVED) {
  if (!el?.isConnected) return true;
  const now = el.getBoundingClientRect();
  return Math.abs(now.top - anchor.top) >= limit || Math.abs(now.left - anchor.left) >= limit;
}

function WhoPopover({ anchor, el, load, people: given, unit = PLAYS, align = 'right', host = document.body, onClose }) {
  const [state, setState] = useState(() => (given ? { data: { total: given.reduce((n, p) => n + p.plays, 0), people: given }, error: null } : { data: null, error: null }));
  const box = useRef(null);
  const [place, setPlace] = useState(null);

  useEffect(() => {
    if (given || !load) return undefined;
    let alive = true;
    load()
      .then((data) => alive && setState({ data, error: null }))
      .catch((err) => alive && setState({ data: null, error: err.status === 409 ? err.message : 'Lässt sich gerade nicht laden.' }));
    return () => {
      alive = false;
    };
  }, [load, given]);

  // Unter der Stelle, rechtsbündig mit ihr (align 'left': linksbündig, etwa an den Profilbildern ganz links, sonst ragt
  // es über die Seitenleiste); passt es unten nicht, darüber. Immer ganz im Fenster.
  useLayoutEffect(() => {
    const element = box.current;
    if (!element) return;
    const { width, height } = element.getBoundingClientRect();
    const gap = 8;
    const left = Math.min(Math.max(12, align === 'left' ? anchor.left : anchor.right - width), window.innerWidth - width - 12);
    const below = anchor.bottom + gap + height <= window.innerHeight - 12;
    const top = below ? anchor.bottom + gap : Math.max(12, anchor.top - gap - height);
    setPlace({ left, top, below });
  }, [anchor, state, align]);

  // Fokus ins Feld, sobald es steht (sonst bliebe er am Auslöser und das Feld am Ende der Tab-Reihenfolge);
  // beim Schließen zurück zum Auslöser, falls der Fokus noch im Feld oder verloren war
  const placed = Boolean(place);
  useEffect(() => {
    const element = box.current;
    if (!placed || !element) return undefined;
    const before = document.activeElement;
    element.focus({ preventScroll: true });
    return () => {
      const now = document.activeElement;
      if ((!now || now === document.body || element.contains(now)) && before?.isConnected && before !== document.body) before.focus({ preventScroll: true });
    };
  }, [placed]);

  useEffect(() => {
    // Ein Klick auf eine Stelle mit Zahlen regelt das selbst (dieselbe schließt, eine andere öffnet dort)
    const away = (e) => !box.current?.contains(e.target) && !e.target.closest?.('[data-who]') && onClose();
    const key = (e) => e.key === 'Escape' && onClose();
    // Am Handy kommen ständig kleine Scroll- und Größen-Ereignisse (Finger zuckt beim Antippen, Liste rückt beim
    // Nachladen der Zahlen, Systemleiste blendet ein und aus). Maxim 9.12.: „geht schnell weg, obwohl man noch drauf
    // ist“. Darum schließt es nur, wenn die Stelle wirklich weggerutscht ist bzw. das Fenster breiter oder schmaler wird.
    const scroll = (e) => !box.current?.contains(e.target) && anchorMoved(el, anchor) && onClose();
    const width = window.innerWidth;
    const resize = () => window.innerWidth !== width && onClose();
    document.addEventListener('pointerdown', away, true);
    document.addEventListener('keydown', key);
    window.addEventListener('scroll', scroll, true);
    window.addEventListener('resize', resize);
    return () => {
      document.removeEventListener('pointerdown', away, true);
      document.removeEventListener('keydown', key);
      window.removeEventListener('scroll', scroll, true);
      window.removeEventListener('resize', resize);
    };
  }, [onClose, el, anchor]);

  const { data, error } = state;
  const list = data ? [...data.people].sort((a, b) => b.plays - a.plays) : [];
  const top = list[0]?.plays || 1;
  // An den Körper der Seite gehängt (in einer Liste lag es in deren Ebene, spätere Abschnitte malten darüber), in
  // einem offenen <dialog> an dieses: Das liegt über allem, ein Feld am Körper wäre darunter unsichtbar
  return createPortal(
    <div ref={box} className={place?.below === false ? 'plays-who above' : 'plays-who'} role="dialog" tabIndex={-1} aria-label={unit === PLAYS ? 'Wer wie oft gehört hat' : `Wer wie viele ${unit.many} gehört hat`} style={place ? { left: place.left, top: place.top } : { visibility: 'hidden', left: 0, top: 0 }}>
      <p className="plays-who-sum">
        {data ? (
          <>
            <strong>{count(data.total)}</strong> {data.total === 1 ? unit.one : unit.many}
            {list.length > 1 && <span> · {list.length} Personen</span>}
          </>
        ) : (
          <span>{error || 'Wird geladen …'}</span>
        )}
      </p>
      {data && !list.length && <p className="plays-who-none">Noch hat das niemand gehört.</p>}
      {list.length > 0 && (
        <ol className="plays-who-list">
          {list.map((person) => (
            <li key={person.id} className={person.me ? 'me' : undefined}>
              <Avatar id={person.id} name={person.name} />
              <span className="plays-who-name">{person.me ? 'Du' : person.name}</span>
              <span className="plays-who-n">{count(person.plays)}</span>
              {/* Anteil am Meistgehörten, damit man die Verteilung ohne Rechnen sieht */}
              <span className="plays-who-bar" aria-hidden="true">
                <i style={{ width: `${Math.max(4, (person.plays / top) * 100)}%` }} />
              </span>
            </li>
          ))}
        </ol>
      )}
    </div>,
    host
  );
}

// Für jede Seite: [Feld, öffnen]. whoProps(öffnen, { key, load | people }) macht eine Stelle antippbar; sie darf in
// einem Knopf liegen (die Zeile selbst reagiert dann nicht).
export function useWho() {
  const [who, setWho] = useState(null);
  const close = useCallback(() => setWho(null), []);
  const show = useCallback((e, spec) => {
    e.stopPropagation();
    e.preventDefault();
    const el = e.currentTarget;
    const anchor = el.getBoundingClientRect();
    const host = el.closest('dialog[open]') || document.body;
    // Dieselbe Stelle noch einmal schließt; eine andere (etwa Zahl statt Profilbilder derselben Zeile) öffnet dort
    setWho((open) => (open?.el === el ? null : { ...spec, anchor, host, el }));
  }, []);
  return [who ? <WhoPopover key={`${who.key}-${who.anchor.left}-${who.anchor.top}`} anchor={who.anchor} el={who.el} load={who.load} people={who.people} unit={who.unit} align={who.align} host={who.host} onClose={close} /> : null, show];
}

export const whoProps = (show, spec, label = 'Wer wie oft gehört hat') => ({
  role: 'button',
  tabIndex: 0,
  'data-who': '',
  'aria-label': label,
  title: label,
  onClick: (e) => show(e, spec),
  onDoubleClick: (e) => e.stopPropagation(),
  onKeyDown: (e) => {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    show(e, spec);
  },
});

// Hörer einer Rangliste (Freunde-Statistik), „du“ markiert
export const listenersOf = (listeners, meId) => (listeners || []).map((l) => ({ id: l.id, name: l.name, plays: l.plays, me: l.id === meId }));

// Die Zahl in Titellisten (TrackList.jsx)
export default function PlaysWho({ item, anchor, el, host, onClose }) {
  const load = useRef(songWho(item.Id)).current;
  return <WhoPopover anchor={anchor} el={el} load={load} host={host} onClose={onClose} />;
}
