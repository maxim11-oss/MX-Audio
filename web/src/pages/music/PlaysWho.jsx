import { useEffect, useState } from 'react';
import { api } from '../../api.js';
import Dialog from '../../Dialog.jsx';
import { Icon } from '../../icons.jsx';
import { Avatar } from '../../ShareSheet.jsx';

// Antippen der Zahl „Wiedergaben“ (Maxim 8.12.): wer den Song wie oft gehört hat, über alle Versionen zusammen und
// nach derselben Regel wie die Zahl selbst (server/music.js /plays/who). Konten, die ihre Hördaten nicht teilen,
// fehlen hier wie in der Zahl.
export default function PlaysWho({ item, onClose }) {
  const [state, setState] = useState({ data: null, error: null });
  useEffect(() => {
    let alive = true;
    api(`/music/plays/who?id=${item.Id}`)
      .then((data) => alive && setState({ data, error: null }))
      .catch((err) => alive && setState({ data: null, error: err.status === 409 ? err.message : 'Die Zahlen lassen sich gerade nicht laden.' }));
    return () => {
      alive = false;
    };
  }, [item.Id]);
  const { data, error } = state;
  const times = (n) => `${n.toLocaleString('de-DE')} ${n === 1 ? 'Wiedergabe' : 'Wiedergaben'}`;
  return (
    <Dialog className="picker plays-who" label={`Wer ${item.Name} gehört hat`} onClose={onClose} closeOnBackdrop>
      <div className="picker-body">
        <header className="plays-who-head">
          <span>
            <h2>{item.Name}</h2>
            <small className="dim">{data ? times(data.total) : 'Wiedergaben'}</small>
          </span>
          <button className="icon-btn" onClick={onClose} aria-label="Schließen">
            <Icon name="close" size={18} />
          </button>
        </header>
        {!data && !error && <p className="widget-note" role="status">Wird geladen …</p>}
        {error && <p className="error" role="alert">{error}</p>}
        {data && !data.people.length && <p className="dim">Noch hat niemand diesen Song ganz gehört.</p>}
        {data?.people.length > 0 && (
          <ol className="plays-who-list">
            {data.people.map((person) => (
              <li key={person.id}>
                <Avatar id={person.id} name={person.name} />
                <strong>{person.me ? 'Du' : person.name}</strong>
                <span className="mono">{person.plays.toLocaleString('de-DE')}</span>
              </li>
            ))}
          </ol>
        )}
      </div>
    </Dialog>
  );
}
