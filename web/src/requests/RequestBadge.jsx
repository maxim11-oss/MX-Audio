import { openInMusic } from '../musicNav.js';
import { stateLabel, viewOf } from './states.js';
import './requests.css';

// Stand einer eigenen Anfrage anstelle des Knopfs „Anfragen“. Ist das Album da, führt er hin
export default function RequestBadge({ entry }) {
  if (entry.state === 'here' && entry.itemId) {
    return (
      <button className="secondary" onClick={() => openInMusic(viewOf(entry))} aria-label={`${entry.title} öffnen, ist jetzt da`}>
        Öffnen
      </button>
    );
  }
  return (
    <span className={entry.state === 'problem' ? 'request-state bad' : 'request-state good'} title={entry.text || undefined}>
      {stateLabel(entry)}
    </span>
  );
}
