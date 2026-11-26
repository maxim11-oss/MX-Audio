import { useEffect, useState } from 'react';
import { clearErrors, readErrors } from '../errorLog.js';
import '../error-boundary.css';
import { Row, Switch } from './parts.jsx';

// Discord-Status, Fernbedienung und Updates der Android-App: unverändert aus der alten Einstellungsseite, nur in
// eigene Dateien gezogen.

const DISCORD_STATUS = {
  connected: 'Verbunden. Dein Discord-Profil zeigt, was läuft.',
  waiting: 'Wartet auf Discord. Läuft die Discord-App auf diesem PC?',
  invalid: 'Discord kennt diese Application-ID nicht. Prüf die Nummer.',
  off: 'Trag die Application-ID ein.',
};

// Discord-Status: an, aus und die Application-ID der eigenen Discord-Anwendung
export function Discord({ discord, onChange }) {
  const [clientId, setClientId] = useState(discord.clientId);
  const save = () => clientId.trim() !== discord.clientId && onChange({ enabled: true, clientId: clientId.trim() });
  return (
    <>
      <Row title="Discord-Status" hint="Dein Discord-Profil zeigt, was du gerade hörst, mit Restzeit. Bei Spotify-Titeln auch das Cover.">
        <Switch checked={discord.enabled} onChange={(on) => onChange({ enabled: on, clientId: clientId.trim() })} label="Discord-Status" />
      </Row>
      {discord.enabled && (
        <div className="set-discord">
          <ol className="steps">
            <li>
              <a className="link" href="https://discord.com/developers/applications" target="_blank" rel="noreferrer">
                discord.com/developers/applications
              </a>{' '}
              öffnen und mit „New Application“ eine Anwendung anlegen. Ihr Name steht später im Profil, also etwa „MX Audio“.
            </li>
            <li>Wahlweise unter „General Information“ ein „App Icon“ hochladen. Es erscheint, wenn sich zu einem Titel kein Cover findet.</li>
            <li>Die „Application ID“ von der Seite „General Information“ hier einfügen.</li>
          </ol>
          <label>
            Application-ID
            <input
              className="mono"
              value={clientId}
              onChange={(e) => setClientId(e.target.value)}
              onBlur={save}
              onKeyDown={(e) => e.key === 'Enter' && save()}
              inputMode="numeric"
              autoComplete="off"
              spellCheck={false}
              placeholder="18 bis 20 Ziffern"
            />
          </label>
          <p className="set-note" role="status">{DISCORD_STATUS[discord.clientId ? discord.status : 'off']}</p>
        </div>
      )}
    </>
  );
}

// Fernbedienung vom Handy: an, aus, Link und QR-Code zum Abfotografieren
export function Remote({ remote, platform, onChange }) {
  return (
    <>
      <Row title="Fernbedienung vom Handy" hint="Steuert die Wiedergabe aus dem Browser des Handys: Pause, Weiter, Lautstärke. Das Handy muss im selben WLAN sein.">
        <Switch checked={remote.enabled} onChange={(on) => onChange({ enabled: on })} label="Fernbedienung vom Handy" />
      </Row>
      {remote.enabled && (
        <div className="set-remote">
          {remote.link ? (
            <>
              {remote.qr && <img className="set-qr" src={remote.qr} alt="QR-Code zur Fernbedienung" />}
              <div>
                <p>Mit der Kamera des Handys den Code fotografieren oder diese Adresse im Browser öffnen:</p>
                <p className="mono set-link">{remote.link}</p>
                <p className="set-note">
                  Wer den Link hat, kann die Musik steuern.{' '}
                  {platform === 'linux'
                    ? 'Erreicht das Handy den PC nicht, muss die Firewall Port 4311 im Heimnetz durchlassen.'
                    : 'Fragt Windows beim ersten Mal nach der Firewall, „Private Netzwerke“ erlauben.'}
                </p>
                <button className="secondary" onClick={() => onChange({ renew: true })}>
                  Neuen Link erstellen
                </button>
              </div>
            </>
          ) : (
            <p className="set-note" role="status">Wird gestartet … Ist der PC mit einem Netzwerk verbunden?</p>
          )}
        </div>
      )}
    </>
  );
}

// Die letzten Fehler der Anzeige (errorLog.js). Bleibt die Oberfläche einmal hängen oder schwarz, steht hier der Grund
// zum Lesen und Kopieren. Die Fehler bleiben auf diesem Gerät.
export function ErrorLog() {
  const [list, setList] = useState(readErrors);
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    const update = () => setList(readErrors());
    window.addEventListener('app:errors', update);
    return () => window.removeEventListener('app:errors', update);
  }, []);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(list.map((entry) => `${new Date(entry.at).toLocaleString('de-DE')} · ${entry.source}\n${entry.text}`).join('\n\n---\n\n'));
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Ohne Zwischenablage lässt sich der Text unten markieren
    }
  };
  return (
    <>
      <Row
        title="Anzeige-Fehler"
        hint={list.length ? `${list.length} gemerkt. Das hilft bei der Fehlersuche, wenn die Oberfläche hängen bleibt.` : 'Bisher keine. Bleibt die Oberfläche hängen, steht der Grund hier.'}
      >
        {list.length > 0 && (
          <div className="eb-log-actions">
            <button className="secondary" onClick={copy}>
              {copied ? 'Kopiert' : 'Kopieren'}
            </button>
            <button className="secondary" onClick={clearErrors}>
              Löschen
            </button>
          </div>
        )}
      </Row>
      {list.length > 0 && (
        <div className="eb-log">
          {list.slice(0, 2).map((entry) => (
            <pre key={entry.at}>{`${new Date(entry.at).toLocaleString('de-DE')} · ${entry.source}\n${entry.text}`}</pre>
          ))}
        </div>
      )}
    </>
  );
}

// Android-App: Version und Updates aus dem Download-Repo (Autostart und Tastenkürzel gibt es dort nicht)
export function NativeUpdate() {
  const [info, setInfo] = useState(null); // Ergebnis von checkForUpdate
  const [state, setState] = useState('checking'); // checking | ready | loading | failed
  const check = () => {
    setState('checking');
    import('../native/update.js')
      .then((updater) => updater.checkForUpdate())
      .then((result) => {
        setInfo(result);
        setState('ready');
      })
      .catch(() => setState('failed'));
  };
  useEffect(check, []);
  const install = async () => {
    setState('loading');
    try {
      const updater = await import('../native/update.js');
      await updater.installUpdate(info.latest, (ok) => setState(ok ? 'ready' : 'failed'));
    } catch {
      setState('failed');
    }
  };

  const hint =
    state === 'checking'
      ? 'Suche nach Updates …'
      : state === 'loading'
        ? 'Wird geladen … Danach fragt Android, ob die App installiert werden darf.'
        : state === 'failed'
          ? 'Das hat nicht geklappt. Prüfe die Verbindung und versuche es noch einmal.'
          : info?.available
            ? `Version ${info.latest.version} ist da.`
            : info?.latest
              ? 'Du hast die neueste Version.'
              : 'Im Download-Repo liegt noch keine Android-Version.';
  return (
    <Row title={`Updates · Version ${info?.current.version || '…'}`} hint={hint}>
      {info?.available && state !== 'loading' ? (
        <button className="primary" onClick={install}>
          Installieren
        </button>
      ) : (
        <button className="secondary" onClick={check} disabled={state === 'checking' || state === 'loading'}>
          Jetzt suchen
        </button>
      )}
    </Row>
  );
}
