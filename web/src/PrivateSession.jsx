// Private Sitzung umschalten (privateSession.js): am PC im Kontomenü, am Handy im Seitenmenü
import { Icon } from './icons.jsx';
import { Switch } from './settings/parts.jsx';
import { notice } from './toast.js';
import { endPrivateSession, SESSION_HOURS, startPrivateSession, usePrivateSession } from './privateSession.js';

const clock = (ms) => new Date(ms).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });

function toggle(on) {
  const run = on ? startPrivateSession() : endPrivateSession();
  run
    .then(() => notice(on ? `Private Sitzung bis ${clock(Date.now() + SESSION_HOURS * 60 * 60 * 1000)}` : 'Private Sitzung beendet', 2500))
    .catch(() => notice('Das hat nicht geklappt.', 3000));
}

// Eintrag im Kontomenü (PC)
export function PrivateItem() {
  const until = usePrivateSession();
  return (
    <button role="menuitemcheckbox" aria-checked={Boolean(until)} className="menu-private" onClick={() => toggle(!until)}>
      Private Sitzung
      {until ? (
        <small className="menu-private-until">bis {clock(until)}</small>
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
        <small>{until ? `Bis ${clock(until)} sieht niemand, was du hörst.` : `${SESSION_HOURS} Stunden lang sieht niemand, was du hörst.`}</small>
      </span>
      <Switch checked={Boolean(until)} onChange={toggle} label="Private Sitzung" />
    </label>
  );
}
