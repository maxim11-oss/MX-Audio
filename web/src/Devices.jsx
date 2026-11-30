import { useEffect, useRef, useState } from 'react';
import Dialog from './Dialog.jsx';
import { Icon } from './icons.jsx';
import { tap } from './haptics.js';
import { sleep } from './util.js';
import { notice } from './toast.js';
import { usePlayerValue } from './player.jsx';
import { isNative } from './api.js';
import { captureVolumeKeys, onVolumeKey, stepVolume } from './native/volumeKeys.js';
import { castTo, connectDevice, defaultDeviceName, disconnectDevice, deviceIsTablet, deviceKind, handoffTo, NAME_MAX, setDeviceName, useDeviceName, pullFrom, retryDevices, sendToDevice, startDevices, useDevices, useWatchDevices } from './devices.js';
import { activeDevice, tapAction } from './devicesClaim.js';

// Geräte des eigenen Kontos steuern und die Wiedergabe umziehen (devices.js): der Knopf im Player, der Hinweis
// und das Fenster "MX Connect" mit allen Geräten, gebaut wie Spotify Connect: oben das aktuelle Gerät, darunter
// "Geräte auswählen". Tippen zieht die Wiedergabe immer dorthin um; danach spielt jede Titelwahl dort. Öffnet über
// app:devices. Die Leiste unten für ein anderes Gerät ist die Player-Leiste selbst (PlayerSlot.jsx).

const openDevices = () => window.dispatchEvent(new Event('app:devices'));
const send = (id, name, arg) => sendToDevice(id, name, arg).catch((err) => notice(err.message || 'Das Gerät antwortet nicht.', 2500));

// Wiedergabe umziehen: "cast" schickt sie von hier auf das Gerät, "pull" holt sie von dort hierher, "handoff" schickt
// sie von einem Gerät (from) auf ein anderes (device). busy nennt, was gerade läuft (Art und Gerät), damit nichts
// doppelt ausgelöst wird.
function useMove() {
  const [busy, setBusy] = useState(null);
  const move = async (kind, device, from) => {
    if (busy) return;
    setBusy(`${kind}:${device.id}`);
    try {
      // Wer auf ein anderes Gerät umzieht, steuert danach das Ziel; ein "hierher holen" verbindet hier nichts
      if (kind === 'cast') {
        await castTo(device.id);
        connectDevice(device.id);
      } else if (kind === 'handoff') await handoffTo(from.id, device.id);
      else await pullFrom(device.id);
      notice(kind === 'pull' ? 'Spielt jetzt hier' : `Spielt jetzt auf ${device.name}`, 2500);
    } catch (err) {
      notice(err.message || 'Das hat nicht geklappt.', 3500);
    } finally {
      setBusy(null);
    }
  };
  return [busy, move];
}

// Symbol nach Art des Geräts. Ältere Apps und Dienste kennen das Feld tablet nicht: Dann gilt der Name "Tablet…".
const iconOf = (name, kind, tablet) => (tablet || /^tablet/i.test(name || '') ? 'tablet' : kind === 'phone' ? 'phone' : 'computer');

// Knopf für die Player-Leiste und den großen Player; leuchtet, solange woanders Musik läuft. Er ist immer da:
// Fehlt der Vergleichsdienst gerade, erklärt das Fenster den Zustand und bietet "Nochmal versuchen" an.
export function DevicesButton({ size = 20 }) {
  const { others } = useDevices();
  const active = others.some((device) => device.playing);
  return (
    <button className={active ? 'icon-btn lit dev-btn' : 'icon-btn dev-btn'} onClick={openDevices} aria-label={active ? 'MX Connect (auf einem anderen Gerät läuft Musik)' : 'MX Connect'} title="MX Connect">
      <Icon name="devices" size={size} />
    </button>
  );
}

// Symbol und Name eines Geräts in einer Zeile, für den Mini-Player und die Leiste (in Grün, siehe PlayerBar.jsx)
export function DeviceLine({ name, kind, tablet, size = 14 }) {
  return (
    <>
      <Icon name={iconOf(name, kind, tablet)} size={size} />
      <span>{name}</span>
    </>
  );
}

// Drei Balken, die tanzen, solange das Gerät spielt
const Equalizer = () => (
  <i className="dev-eq" aria-hidden="true">
    <b />
    <b />
    <b />
  </i>
);

// Lautstärke des aktiven anderen Geräts; beim Ziehen gilt der eigene Wert, nicht der vom Gerät gemeldete
function DeviceVolume({ device }) {
  const [volume, setVolume] = useState(null);
  const shown = volume ?? device.volume ?? 0;
  const hold = useRef(null);
  useEffect(() => () => clearTimeout(hold.current), []);
  const release = () => {
    clearTimeout(hold.current);
    hold.current = setTimeout(() => setVolume(null), 1500);
  };
  return (
    <label className="dev-volume">
      <Icon name="volume" size={20} />
      <input
        type="range"
        min={0}
        max={1}
        step={0.02}
        value={shown}
        style={{ '--fill': `${shown * 100}%` }}
        onChange={(e) => {
          const value = Number(e.target.value);
          setVolume(value);
          send(device.id, 'setVolume', value);
        }}
        onPointerUp={release}
        onKeyUp={release}
        aria-label={`Lautstärke auf ${device.name}`}
      />
    </label>
  );
}

// Was in der Zeile eines Geräts unter dem Namen steht
function deviceStatus(device, { moving, connected, hint }) {
  const { track } = device;
  let status = 'Bereit';
  if (moving) status = moving;
  else if (track) status = device.playing ? `${track.name} · ${track.artist}` : `Pausiert · ${track.name}`;
  else if (hint) status = hint;
  if (connected && !moving && !track) status = 'Verbunden · Wähle einen Titel';
  return status;
}

// Ein Gerät als Zeile: Tippen zieht die Wiedergabe dorthin (was dabei geschieht, entscheidet tapAction)
function DeviceRow({ device, action, hint, connected, disabled, moving, onPick }) {
  return (
    <li className={device.playing || connected ? 'dev-row playing' : 'dev-row'}>
      <div className="dev-row-main">
        <button
          className="dev-row-pick"
          disabled={disabled}
          aria-pressed={connected}
          onClick={() => {
            tap();
            onPick();
          }}
          aria-label={action === 'connect' ? `Mit ${device.name} verbinden` : `Auf ${device.name} abspielen`}
        >
          <Icon name={iconOf(device.name, device.kind, device.tablet)} size={24} />
          <span>
            <strong>{device.name}</strong>
            <small>{deviceStatus(device, { moving, connected, hint })}</small>
          </span>
          {device.playing && <Equalizer />}
        </button>
      </div>
    </li>
  );
}

// Wenn die Liste leer ist: sagt, woran es liegt, und bietet bei Störungen "Nochmal versuchen" an
function DevicesState({ available, failed }) {
  const [trying, setTrying] = useState(false);
  const retry = async () => {
    setTrying(true);
    await Promise.all([retryDevices(), sleep(600)]);
    setTrying(false);
  };
  const button = (
    <button className="secondary dev-retry" onClick={retry} disabled={trying}>
      {trying ? 'Versuche es …' : 'Nochmal versuchen'}
    </button>
  );
  if (available === false) {
    return (
      <div className="dev-state" role="status">
        <Icon name="devices" size={32} />
        <strong>Geräte-Steuerung braucht den Vergleichsdienst am Server</strong>
        <p>Er wurde noch nicht gefunden, oder die Anmeldung war noch nicht fertig. Sobald er antwortet, erscheinen hier deine Geräte.</p>
        {button}
      </div>
    );
  }
  if (failed) {
    return (
      <div className="dev-state" role="status">
        <Icon name="devices" size={32} />
        <strong>Der Server antwortet gerade nicht</strong>
        <p>Prüfe die Verbindung. Danach erscheinen deine Geräte von selbst.</p>
        {button}
      </div>
    );
  }
  if (available === null) {
    return (
      <div className="dev-state" role="status">
        <strong>Suche Geräte …</strong>
      </div>
    );
  }
  return (
    <div className="dev-state" role="status">
      <Icon name="devices" size={32} />
      <strong>Kein anderes Gerät gefunden</strong>
      <p>Öffne MX Audio auf einem zweiten Gerät mit demselben Konto. Dann erscheint es hier, und du kannst die Wiedergabe dorthin schicken.</p>
    </div>
  );
}

// Eigenen Gerätenamen ändern: Enter oder Häkchen speichert, Esc bricht ab, leer = Standardname
function RenameForm({ name, onDone }) {
  const [draft, setDraft] = useState(name);
  return (
    <form
      className="dev-rename-form"
      onSubmit={(e) => {
        e.preventDefault();
        tap();
        setDeviceName(draft);
        onDone();
      }}
    >
      <input
        className="dev-rename-input"
        value={draft}
        maxLength={NAME_MAX}
        autoFocus
        onFocus={(e) => e.target.select()}
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={(e) => {
          // Esc soll nur das Umbenennen beenden, nicht das ganze Fenster schließen
          if (e.key === 'Escape') {
            e.preventDefault();
            e.stopPropagation();
            onDone();
          }
        }}
        placeholder="Name des Geräts"
        aria-label="Gerätename"
      />
      <button type="submit" className="icon-btn dev-rename" aria-label="Name speichern">
        <Icon name="check" size={20} />
      </button>
      <button type="button" className="icon-btn dev-rename" onClick={onDone} aria-label="Abbrechen">
        <Icon name="close" size={20} />
      </button>
    </form>
  );
}

const RenameButton = ({ onClick }) => (
  <button className="icon-btn dev-rename" onClick={onClick} aria-label="Gerät umbenennen" title="Gerät umbenennen">
    <Icon name="edit" size={20} />
  </button>
);

function DevicesSheet({ onClose }) {
  const deviceName = useDeviceName();
  const { others, available, failed, target } = useDevices();
  // Einzeln gelesen: usePlayerValue vergleicht nur die Werte selbst, ein neues Objekt gälte immer als geändert
  const track = usePlayerValue((p) => p.track);
  const playing = usePlayerValue((p) => p.playing);
  // Übertragbar ist, was hier geladen ist und nicht von Spotify kommt
  const canCast = Boolean(track && !track.spotify);
  const spotify = Boolean(track?.spotify);
  const [busy, move] = useMove();
  const [renaming, setRenaming] = useState(false);
  useWatchDevices(true);
  // Das aktive Gerät: ein anderes (verbunden oder spielt dort) oder dieses (dann null)
  const active = activeDevice(others, target, playing);
  const activeInfo = active && { id: active.id, hasTrack: Boolean(active.track) };
  const hereIcon = iconOf(defaultDeviceName, deviceKind, deviceIsTablet);
  const hereStatus = track ? `${playing ? 'Läuft' : 'Pausiert'}: ${track.name}` : 'Hier läuft nichts';
  // Ein Tipp zieht die Wiedergabe dorthin; was dabei geschieht, steht in tapAction (devicesClaim.js)
  const pick = (tapped, device) => {
    const action = tapAction({ tapped, active: activeInfo, canCast });
    if (action === 'cast') move('cast', device);
    else if (action === 'pull') move('pull', active);
    else if (action === 'handoff') move('handoff', device, active);
    else if (action === 'disconnect') disconnectDevice();
    else if (action === 'connect') {
      connectDevice(device.id);
      notice(`Verbunden mit ${device.name}`, 2500);
    }
  };
  const list = active ? others.filter((device) => device.id !== active.id) : others;
  return (
    <Dialog className="dev-sheet" label="MX Connect" onClose={onClose} closeOnBackdrop>
      <header className="dev-head">
        <h2>MX Connect</h2>
        <button className="icon-btn" onClick={onClose} aria-label="Schließen">
          <Icon name="close" size={22} />
        </button>
      </header>
      <h3 className="dev-label">Aktuelles Gerät</h3>
      {/* Das aktive Gerät in Grün: ein anderes (mit Lautstärke) oder dieses */}
      {active ? (
        <>
          <div className="dev-here current">
            <Icon name={iconOf(active.name, active.kind, active.tablet)} size={26} />
            <p>
              <strong>{active.name}</strong>
              <small>{deviceStatus(active, { connected: active.id === target })}</small>
            </p>
            {active.playing && <Equalizer />}
          </div>
          <DeviceVolume device={active} />
        </>
      ) : (
        <div className="dev-here current">
          <Icon name={hereIcon} size={26} />
          {renaming ? (
            <RenameForm name={deviceName} onDone={() => setRenaming(false)} />
          ) : (
            <>
              <p>
                <strong>{deviceName}</strong>
                <small>{`Dieses Gerät · ${hereStatus}`}</small>
              </p>
              {playing && <Equalizer />}
              <RenameButton onClick={() => setRenaming(true)} />
            </>
          )}
        </div>
      )}
      {spotify && !active && <p className="dev-hint">Spotify-Titel lassen sich nicht auf ein anderes Gerät mitnehmen.</p>}
      {others.length > 0 ? (
        <>
          <h3 className="dev-label">Geräte auswählen</h3>
          <ul className="dev-list">
            {/* Ist ein anderes Gerät aktiv, steht dieses Gerät in der Liste: Tippen holt die Wiedergabe zurück */}
            {active && (
              <li className="dev-row">
                <div className="dev-row-main">
                  {renaming ? (
                    <RenameForm name={deviceName} onDone={() => setRenaming(false)} />
                  ) : (
                    <>
                      <button className="dev-row-pick" disabled={Boolean(busy)} onClick={() => { tap(); pick('self'); }} aria-label={`Hier auf ${deviceName} abspielen`}>
                        <Icon name={hereIcon} size={24} />
                        <span>
                          <strong>{deviceName}</strong>
                          <small>{busy?.startsWith('pull') ? 'Wird geholt …' : `Dieses Gerät · ${hereStatus}`}</small>
                        </span>
                      </button>
                      <RenameButton onClick={() => setRenaming(true)} />
                    </>
                  )}
                </div>
              </li>
            )}
            {list.map((device) => {
              const moving = busy === `cast:${device.id}` ? 'Wird gesendet …' : busy === `handoff:${device.id}` ? 'Wird umgezogen …' : null;
              const action = tapAction({ tapped: device.id, active: activeInfo, canCast });
              return (
                <DeviceRow
                  key={device.id}
                  device={device}
                  action={action}
                  hint={canCast && !active ? 'Tippen zum Abspielen' : null}
                  connected={false}
                  disabled={Boolean(busy) || (spotify && !active && !device.track)}
                  moving={moving}
                  onPick={() => pick(device.id, device)}
                />
              );
            })}
          </ul>
        </>
      ) : (
        <DevicesState available={available} failed={failed} />
      )}
      <div className="dev-help">
        <details>
          <summary>Gerät nicht dabei?</summary>
          <p>
            Auf dem anderen Gerät muss MX Audio offen sein, mit demselben Konto. Handy und Tablet melden sich, solange die App offen ist oder dort Musik läuft; ein pausiertes Gerät bleibt im Hintergrund noch kurz in der Liste.
          </p>
        </details>
        <details>
          <summary>So funktioniert MX Connect</summary>
          <p>Es spielt immer nur ein Gerät. Tippe eins an, dann zieht die Wiedergabe dorthin, und was du danach wählst, spielt auch dort. Das Handy darf dabei ausgehen. Mit „Dieses Gerät“ kommt die Wiedergabe zurück.</p>
        </details>
      </div>
    </Dialog>
  );
}

// Streifen unter der Player-Leiste (ab 761 px), solange ein anderes Gerät spielt oder verbunden ist: Er ist Teil des
// Layouts (grüne Zeile wie bei Spotify), ein Klick öffnet MX Connect. Am Handy gibt es ihn nicht (devices.css).
// Für ein verbundenes Gerät ohne Titel kommt am Handy die schlichte Leiste "Verbunden mit …" dazu, die dort den
// Mini-Player ersetzt.
export function ConnectHint({ device }) {
  const track = device.track;
  const text = track ? `Wiedergabe auf ${device.name}` : `Verbunden mit ${device.name}`;
  return (
    <>
      <button className="connect-strip" onClick={openDevices} aria-label={`${text}. MX Connect öffnen`}>
        <Icon name={iconOf(device.name, device.kind, device.tablet)} size={16} />
        <span>{text}</span>
      </button>
      {!track && (
        <button className="remote-bar" onClick={openDevices} aria-label={`Verbunden mit ${device.name}. MX Connect öffnen`}>
          <Icon name={iconOf(device.name, device.kind, device.tablet)} size={18} />
          <span>
            <strong>Verbunden mit {device.name}</strong>
            <small>Wähle einen Titel</small>
          </span>
        </button>
      )}
    </>
  );
}

// Lautstärketasten am Handy (wie bei Spotify Connect): Steuert man ein anderes Gerät und spielt hier nichts, regeln
// sie dessen Lautstärke. Es gilt dasselbe Gerät wie in der Leiste. Android setzt das Abfangen beim Wechsel in den
// Hintergrund zurück, darum beim Zurückkehren neu einschalten.
function useVolumeKeys() {
  const { others, target } = useDevices();
  const playingHere = usePlayerValue((p) => p.playing);
  const device = activeDevice(others, target, playingHere);
  const steer = device?.track && !playingHere ? device : null;
  const current = useRef(null);
  current.current = steer;
  const sent = useRef(null);
  const on = Boolean(steer);
  useEffect(() => {
    if (!isNative) return undefined;
    captureVolumeKeys(on);
    if (!on) return undefined;
    const again = () => !document.hidden && captureVolumeKeys(true);
    document.addEventListener('visibilitychange', again);
    const off = onVolumeKey(({ direction }) => {
      const dev = current.current;
      if (!dev) return;
      // Beim Gedrückthalten kommen die Tasten schneller als neue Stände: auf dem zuletzt geschickten Wert aufbauen
      const recent = sent.current?.id === dev.id && Date.now() - sent.current.at < 2000;
      const value = stepVolume(recent ? sent.current.value : dev.volume, direction);
      sent.current = { id: dev.id, value, at: Date.now() };
      send(dev.id, 'setVolume', value);
      notice(`Lautstärke ${dev.name}: ${Math.round(value * 100)} %`, 1200);
    });
    return () => {
      off();
      document.removeEventListener('visibilitychange', again);
      captureVolumeKeys(false);
    };
  }, [on]);
}

// Einmal in der App: meldet dieses Gerät und zeigt auf Wunsch das Fenster
export default function Devices() {
  useVolumeKeys();
  const [open, setOpen] = useState(false);
  useEffect(() => startDevices(), []);
  useEffect(() => {
    const show = () => setOpen(true);
    window.addEventListener('app:devices', show);
    return () => window.removeEventListener('app:devices', show);
  }, []);
  return open ? <DevicesSheet onClose={() => setOpen(false)} /> : null;
}
