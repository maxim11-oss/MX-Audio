// Private Sitzung umschalten (privateSession.js): am PC im Kontomenü, am Handy im Seitenmenü
import { timeOfDay } from './format.js';
import { Icon } from './icons.jsx';
import { Switch } from './settings/parts.jsx';
import { notice } from './toast.js';
import { endPrivateSession, SESSION_HOURS, startPrivateSession, usePrivateSession } from './privateSession.js';

function toggle(on) {
  const run = on ? startPrivateSession() : endPrivateSession();
  run
    .then(() => notice(on ? `Private Sitzung bis ${timeOfDay(Date.now() + SESSION_HOURS * 60 * 60 * 1000)}` : 'Private Sitzung beendet', 2500))
    .catch(() => notice('Das hat nicht geklappt.', 3000));
}

// Eintrag im Kontomenü (PC)
export function PrivateItem() {
  const until = usePrivateSession();
  return (
    <button role="menuitemcheckbox" aria-checked={Boolean(until)} title="Niemand sieht, was du hörst, und es prägt deine Empfehlungen nicht. Gut auch für Gäste." className="menu-private" onClick={() => toggle(!until)}>
      Private Sitzung
      {until ? (
        <small className="menu-private-until">bis {timeOfDay(until)}</small>
      ) : null}
      {until ? <Icon name="check" size={16} /> : null}
    </button>
  );
}

// Zeile im Seitenmenü (Handy), wie der Schalter zur Höraktivität
export function PrivateRow() {
  const until = usePrivateSession();
  return (
    <label className="act-switch private-switch">
      <span>
        <strong>Private Sitzung</strong>
        <small>{until ? `Bis ${timeOfDay(until)} sieht niemand, was du hörst, und es prägt deine Empfehlungen nicht.` : `${SESSION_HOURS} Stunden lang sieht niemand, was du hörst, und es prägt deine Empfehlungen nicht. Gut auch für Gäste.`}</small>
      </span>
      <Switch checked={Boolean(until)} onChange={toggle} label="Private Sitzung" />
    </label>
  );
}
