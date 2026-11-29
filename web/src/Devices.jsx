import { useCallback, useEffect, useRef, useState } from 'react';
import { Cover } from './Cover.jsx';
import Dialog from './Dialog.jsx';
import { Icon } from './icons.jsx';
import { tap } from './haptics.js';
import { sleep } from './util.js';
import { notice } from './toast.js';
import { usePlayerValue } from './player.jsx';
import RemotePlayer from './RemotePlayer.jsx';
import { isNative } from './api.js';
import { captureVolumeKeys, onVolumeKey, stepVolume } from './native/volumeKeys.js';
import { castTo, connectDevice, defaultDeviceName, disconnectDevice, deviceIsTablet, deviceKind, NAME_MAX, setDeviceName, useDeviceName, pullFrom, retryDevices, sendToDevice, startDevices, useDevices, watchDevicesClosely } from './devices.js';

// Geräte des eigenen Kontos steuern und die Wiedergabe umziehen (devices.js): der Knopf im Player, der Hinweis
// und das Fenster "MX Connect" mit allen Geräten, gebaut wie Spotify Connect: eine Zeile pro Gerät. Tippen wählt
// das Gerät (läuft hier etwas, zieht es dorthin um); danach spielt jede Titelwahl dort. Öffnet über app:devices.

const openDevices = () => window.dispatchEvent(new Event('app:devices'));
const clock = (seconds) => {
  const s = Math.max(0, Math.floor(seconds || 0));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};
const send = (id, name, arg) => sendToDevice(id, name, arg).catch((err) => notice(err.message || 'Das Gerät antwortet nicht.', 2500));

// Wiedergabe umziehen: "cast" schickt sie von hier auf das Gerät, "pull" holt sie von dort hierher.
// busy nennt, was gerade läuft (Art und Gerät), damit nichts doppelt ausgelöst wird.
function useMove() {
  const [busy, setBusy] = useState(null);
  const move = async (kind, device) => {
    if (busy) return;
    setBusy(`${kind}:${device.id}`);
    try {
      if (kind === 'cast') {
        await castTo(device.id);
        // Nur wer selbst umzieht, steuert danach das Ziel; ein "hierher holen" von dort verbindet hier nichts
        connectDevice(device.id);
      } else await pullFrom(device.id);
      notice(kind === 'cast' ? `Spielt jetzt auf ${device.name}` : 'Spielt jetzt hier', 2500);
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

// Die Stelle im Titel läuft zwischen zwei Abfragen von selbst weiter
function useTicking(device) {
  const [, tick] = useState(0);
  const base = useRef({ position: device.position, at: Date.now() });
  if (base.current.position !== device.position) base.current = { position: device.position, at: Date.now() };
  useEffect(() => {
    if (!device.playing) return undefined;
    const timer = setInterval(() => tick((n) => n + 1), 1000);
    return () => clearInterval(timer);
  }, [device.playing]);
  const position = device.playing ? base.current.position + (Date.now() - base.current.at) / 1000 : device.position;
  return Math.min(device.duration || position, position);
}

// Drei Balken, die tanzen, solange das Gerät spielt
const Equalizer = () => (
  <i className="dev-eq" aria-hidden="true">
    <b />
    <b />
    <b />
  </i>
);

// Pause, Weiter, Lautstärke und Stelle eines anderen Geräts; klappt unter der Zeile auf
function Remote({ device, id }) {
  const position = useTicking(device);
  // Während des Ziehens gilt der eigene Wert, nicht der vom Gerät gemeldete
  const [volume, setVolume] = useState(null);
  const shownVolume = volume ?? device.volume ?? 0;
  const filled = device.duration ? (position / device.duration) * 100 : 0;
  return (
    <div className="dev-ctl" id={id}>
      <div className="dev-track">
        <Cover id={device.track.imageId} size={112} />
        <p>
          <strong>{device.track.name}</strong>
          <small>{device.track.artist}</small>
        </p>
      </div>
      <div className="dev-progress" aria-hidden="true">
        <i style={{ width: `${filled}%` }} />
      </div>
      <div className="dev-times mono" aria-hidden="true">
        <span>{clock(position)}</span>
        <span>{clock(device.duration)}</span>
      </div>
      <div className="dev-buttons">
        <button className="icon-btn" onClick={() => send(device.id, 'previous')} aria-label={`Zurück auf ${device.name}`}>
          <Icon name="previous" size={26} />
        </button>
        <button
          className="play-btn"
          onClick={() => {
            tap();
            send(device.id, device.playing ? 'pause' : 'play');
          }}
          aria-label={device.playing ? `Pause auf ${device.name}` : `Abspielen auf ${device.name}`}
        >
          <Icon name={device.playing ? 'pause' : 'play'} size={24} />
        </button>
        <button className="icon-btn" onClick={() => send(device.id, 'next')} aria-label={`Weiter auf ${device.name}`}>
          <Icon name="next" size={26} />
        </button>
      </div>
      <label className="dev-volume">
        <Icon name="volume" size={20} />
        <input
          type="range"
          min={0}
          max={1}
          step={0.02}
          value={shownVolume}
          style={{ '--fill': `${shownVolume * 100}%` }}
          onChange={(e) => {
            const value = Number(e.target.value);
            setVolume(value);
            send(device.id, 'setVolume', value);
          }}
          onPointerUp={() => setTimeout(() => setVolume(null), 1500)}
          onKeyUp={() => setTimeout(() => setVolume(null), 1500)}
          aria-label={`Lautstärke auf ${device.name}`}
        />
      </label>
    </div>
  );
}

// Ein Gerät als Zeile: Tippen zieht die Wiedergabe um. Läuft hier etwas Übertragbares, geht es auf das Gerät;
// sonst wird geholt, was dort läuft. Der Pfeil klappt die Fernbedienung auf.
function DeviceRow({ device, canCast, playingHere, connected, spotify, busy, move, open, toggle }) {
  const controls = `dev-ctl-${device.id}`;
  const hasTrack = Boolean(device.track);
  // Läuft hier etwas, oder ist dort Ruhe, geht der hiesige Titel mit; spielt nur das andere Gerät, wird es gesteuert
  const action = canCast && (playingHere || !device.playing) ? 'cast' : 'connect';
  const moving = busy === `cast:${device.id}` || busy === `pull:${device.id}`;
  let status = 'Bereit';
  if (moving) status = busy.startsWith('cast') ? 'Wird gesendet …' : 'Wird geholt …';
  else if (hasTrack) status = device.playing ? `${device.track.name} · ${device.track.artist}` : `Pausiert · ${device.track.name}`;
  else if (canCast) status = 'Tippen zum Abspielen';
  if (connected && !moving) status = hasTrack ? `Verbunden · ${status}` : 'Verbunden · Wähle einen Titel';
  return (
    <li className={device.playing || connected ? 'dev-row playing' : 'dev-row'}>
      <div className="dev-row-main">
        <button
          className="dev-row-pick"
          disabled={Boolean(busy) || (spotify && !hasTrack)}
          aria-pressed={connected}
          onClick={() => {
            tap();
            if (action === 'cast') move('cast', device);
            else {
              connectDevice(device.id);
              notice(`Verbunden mit ${device.name}`, 2500);
            }
          }}
          aria-label={action === 'cast' ? `Auf ${device.name} abspielen` : `Mit ${device.name} verbinden`}
        >
          <Icon name={iconOf(device.name, device.kind, device.tablet)} size={24} />
          <span>
            <strong>{device.name}</strong>
            <small>{status}</small>
          </span>
          {device.playing && <Equalizer />}
        </button>
        {hasTrack && (
          <button className="icon-btn dev-row-more" onClick={toggle} aria-expanded={open} aria-controls={controls} aria-label={`Steuerung von ${device.name}`}>
            <Icon name={open ? 'chevron-up' : 'chevron-down'} size={20} />
          </button>
        )}
      </div>
      {hasTrack && open && <Remote device={device} id={controls} />}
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

// Eigener Gerätename mit Stift-Knopf: Enter oder Häkchen speichert, Esc bricht ab, leer = Standardname
function OwnName({ name, status }) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState('');
  const start = () => {
    setDraft(name);
    setEditing(true);
  };
  const save = () => {
    tap();
    setDeviceName(draft);
    setEditing(false);
  };
  if (!editing) {
    return (
      <>
        <p>
          <strong>Dieses Gerät</strong>
          <small>{status}</small>
        </p>
        <button className="icon-btn dev-rename" onClick={start} aria-label="Gerät umbenennen" title="Gerät umbenennen">
          <Icon name="edit" size={20} />
        </button>
      </>
    );
  }
  return (
    <form
      className="dev-rename-form"
      onSubmit={(e) => {
        e.preventDefault();
        save();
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
            setEditing(false);
          }
        }}
        placeholder="Name des Geräts"
        aria-label="Gerätename"
      />
      <button type="submit" className="icon-btn dev-rename" aria-label="Name speichern">
        <Icon name="check" size={20} />
      </button>
      <button type="button" className="icon-btn dev-rename" onClick={() => setEditing(false)} aria-label="Abbrechen">
        <Icon name="close" size={20} />
      </button>
    </form>
  );
}

function DevicesSheet({ onClose }) {
  const deviceName = useDeviceName();
  const { others, available, failed, target } = useDevices();
  const connected = others.find((device) => device.id === target) || null;
  // Einzeln gelesen: usePlayerValue vergleicht nur die Werte selbst, ein neues Objekt gälte immer als geändert
  const track = usePlayerValue((p) => p.track);
  const playing = usePlayerValue((p) => p.playing);
  // Übertragbar ist, was hier geladen ist und nicht von Spotify kommt
  const canCast = Boolean(track && !track.spotify);
  const spotify = Boolean(track?.spotify);
  const [busy, move] = useMove();
  // Spielt gerade ein anderes Gerät, steht dessen Steuerung (Pause, Lautstärke, Stelle) gleich offen
  const [picked, setPicked] = useState(undefined);
  const open = picked === undefined ? target || (!playing && others.find((device) => device.playing)?.id) || null : picked;
  useEffect(() => {
    watchDevicesClosely(true);
    return () => watchDevicesClosely(false);
  }, []);
  return (
    <Dialog className="dev-sheet" label="MX Connect" onClose={onClose} closeOnBackdrop>
      <header className="dev-head">
        <h2>MX Connect</h2>
        <button className="icon-btn" onClick={onClose} aria-label="Schließen">
          <Icon name="close" size={22} />
        </button>
      </header>
      {/* Dieses Gerät als Karte; grün, solange es das aktive ist (hier läuft es oder sonst läuft nichts) */}
      <div className={!connected && (playing || !others.some((device) => device.playing)) ? 'dev-here current' : 'dev-here'}>
        <Icon name={iconOf(defaultDeviceName, deviceKind, deviceIsTablet)} size={26} />
        <OwnName name={deviceName} status={track ? `${deviceName} · ${playing ? 'Läuft' : 'Pausiert'}: ${track.name}` : `${deviceName} · Hier läuft nichts`} />
        {playing && <Equalizer />}
        {/* Zurück auf dieses Gerät: Läuft dort ein Titel, kommt er mit */}
        {connected && (
          <button
            className="secondary dev-back"
            disabled={Boolean(busy)}
            onClick={() => {
              tap();
              if (connected.track) move('pull', connected);
              else disconnectDevice();
            }}
          >
            Hier abspielen
          </button>
        )}
      </div>
      {spotify && <p className="dev-hint">Spotify-Titel lassen sich nicht auf ein anderes Gerät mitnehmen.</p>}
      {others.length > 0 ? (
        <>
          <h3 className="dev-label">Geräte in deinem Konto</h3>
          <ul className="dev-list">
            {others.map((device) => (
              <DeviceRow key={device.id} device={device} canCast={canCast} playingHere={playing} connected={device.id === target} spotify={spotify} busy={busy} move={move} open={open === device.id} toggle={() => setPicked(open === device.id ? null : device.id)} />
            ))}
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
          <p>Es spielt immer nur ein Gerät. Tippe eins an, dann zieht die Wiedergabe dorthin, und was du danach wählst, spielt auch dort. Das Handy darf dabei ausgehen. Mit „Hier abspielen“ kommt die Wiedergabe zurück. Über den Pfeil steuerst du Pause, Lautstärke und Stelle.</p>
        </details>
      </div>
    </Dialog>
  );
}

// Schmaler Hinweis, solange woanders Musik läuft und hier nicht: Name des Geräts, Titel, Hierher holen, Pause
function RemoteBar({ onOpenPlayer }) {
  const { others, target } = useDevices();
  const playingHere = usePlayerValue((p) => p.playing);
  const [busy, move] = useMove();
  // Das verbundene Gerät bleibt stehen, auch pausiert; sonst zeigt die Leiste, wo gerade etwas spielt
  const connected = others.find((other) => other.id === target) || null;
  const device = connected || (!playingHere && others.find((other) => other.playing)) || null;
  if (!device) return null;
  const { track } = device;
  return (
    <div className="remote-bar" role="status">
      {/* Am Handy öffnet die Leiste wie der Mini-Player den großen Player, sonst das Fenster MX Connect */}
      <button
        className="remote-open"
        onClick={() => (track && window.matchMedia('(max-width: 760px)').matches ? onOpenPlayer(device.id) : openDevices())}
        aria-label={`${connected ? 'Verbunden mit' : 'Läuft auf'} ${device.name}${track ? `: ${track.name}. Player öffnen` : '. MX Connect öffnen'}`}
      >
        <Icon name={iconOf(device.name, device.kind, device.tablet)} size={18} />
        <span>
          <strong>
            {connected ? 'Verbunden mit' : 'Läuft auf'} {device.name}
          </strong>
          <small>{track ? `${track.name} · ${track.artist}` : 'Wähle einen Titel'}</small>
        </span>
      </button>
      <button
        className="secondary remote-pull"
        disabled={Boolean(busy) || !track}
        onClick={() => {
          tap();
          move('pull', device);
        }}
        aria-label={`Wiedergabe von ${device.name} hierher holen`}
      >
        {busy ? 'Wird geholt …' : 'Hierher holen'}
      </button>
      <button
        className="icon-btn"
        disabled={!track}
        onClick={() => {
          tap();
          send(device.id, device.playing ? 'pause' : 'play');
        }}
        aria-label={device.playing ? `Pause auf ${device.name}` : `Abspielen auf ${device.name}`}
      >
        <Icon name={device.playing ? 'pause' : 'play'} size={20} />
      </button>
    </div>
  );
}

// Lautstärketasten am Handy (wie bei Spotify Connect): Steuert man ein anderes Gerät und spielt hier nichts, regeln
// sie dessen Lautstärke. Es gilt dasselbe Gerät wie in der Leiste. Android setzt das Abfangen beim Wechsel in den
// Hintergrund zurück, darum beim Zurückkehren neu einschalten.
function useVolumeKeys() {
  const { others, target } = useDevices();
  const playingHere = usePlayerValue((p) => p.playing);
  const connected = others.find((other) => other.id === target) || null;
  const device = connected || (!playingHere && others.find((other) => other.playing)) || null;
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

// Einmal in der App: meldet dieses Gerät, zeigt den Hinweis und auf Wunsch das Fenster
export default function Devices() {
  useVolumeKeys();
  const [open, setOpen] = useState(false);
  const [mirrored, setMirrored] = useState(null);
  const closeMirror = useCallback(() => setMirrored(null), []);
  useEffect(() => startDevices(), []);
  useEffect(() => {
    const show = () => setOpen(true);
    window.addEventListener('app:devices', show);
    return () => window.removeEventListener('app:devices', show);
  }, []);
  return (
    <>
      <RemoteBar onOpenPlayer={setMirrored} />
      {mirrored && <RemotePlayer id={mirrored} onClose={closeMirror} />}
      {open && <DevicesSheet onClose={() => setOpen(false)} />}
    </>
  );
}
