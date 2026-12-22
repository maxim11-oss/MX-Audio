import Waiting from '../../Waiting.jsx';
import { MyAvatar } from '../../MyAvatar.jsx';

// Solange noch nie Zahlen da waren: Profilbild, Meldung und die Umrisse der Seite an ihren späteren Plätzen, damit
// beim Eintreffen nichts springt. Bei einem Fehler oder ohne Musik steht der Text neben dem Profilbild.
export function WaitHead({ name, error, retry, note, children }) {
  return (
    <div className="sx-wait">
      <MyAvatar name={name} className="sx-face" />
      <div>
        {note ? <p className="widget-note stats-empty">{note}</p> : <Waiting error={error} retry={retry}>{children}</Waiting>}
        {!note && !error && <i className="sx-bone sx-bone-number" />}
      </div>
    </div>
  );
}

export function Bones() {
  return (
    <div className="sx-bones" aria-hidden="true">
      <div className="sx-bones-tiles">
        {[0, 1, 2].map((n) => (
          <i key={n} className="sx-bone" />
        ))}
      </div>
      <div className="sx-bones-row">
        {[0, 1, 2, 3, 4, 5].map((n) => (
          <i key={n} className="sx-bone round" />
        ))}
      </div>
    </div>
  );
}
