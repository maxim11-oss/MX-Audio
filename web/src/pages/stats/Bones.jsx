import Waiting from '../../Waiting.jsx';

// Solange noch nie Zahlen da waren: Meldung und die Umrisse der Seite an ihren späteren Plätzen, damit beim Eintreffen
// nichts springt. Bei einem Fehler oder ohne Musik steht nur der Text.
export function WaitHead({ error, retry, note, children }) {
  return (
    <div className="sx-wait">
      {!note && !error && <i className="sx-bone sx-bone-number" />}
      {note ? <p className="widget-note stats-empty">{note}</p> : <Waiting error={error} retry={retry}>{children}</Waiting>}
    </div>
  );
}

export function Bones() {
  return (
    <div className="sx-bones" aria-hidden="true">
      {[0, 1, 2, 3, 4].map((n) => (
        <span key={n}>
          <i className="sx-bone" />
          <i className="sx-bone" />
        </span>
      ))}
    </div>
  );
}
