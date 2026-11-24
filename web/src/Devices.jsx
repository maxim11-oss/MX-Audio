import { useEffect, useRef, useState } from 'react';
import { Cover } from './Cover.jsx';
import Dialog from './Dialog.jsx';
import { Icon } from './icons.jsx';
import { tap } from './haptics.js';
import { notice } from './toast.js';
import { usePlayerValue } from './player.jsx';
import { castTo, deviceName, deviceKind, pullFrom, sendToDevice, startDevices, useDevices, watchDevicesClosely } from './devices.js';

// Geräte des eigenen Kontos steuern und die Wiedergabe umziehen (devices.js): der Knopf im Player, der Hinweis
// "Läuft auf …" und das Fenster "Verbinden" mit allen Geräten, gebaut wie Spotify Connect: eine Zeile pro Gerät,
// Tippen zieht die Wiedergabe um. Das Fenster öffnet sich über das Ereignis app:devices.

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
      if (kind === 'cast') await castTo(device.id);
      else await pullFrom(device.id);
      notice(kind === 'cast' ? `Spielt jetzt auf ${device.name}` : 'Spielt jetzt hier', 2500);
    } catch (err) {
      notice(err.message || 'Das hat nicht geklappt.', 3500);
    } finally {
      setBusy(null);
    }
  };
  return [busy, move];
}

// Knopf für die Player-Leiste und den großen Player; leuchtet, solange woanders Musik läuft
export function DevicesButton({ size = 20 }) {
  const { others, available } = useDevices();
  if (available === false) return null;
  const active = others.some((device) => device.playing);
  return (
    <button className={active ? 'icon-btn lit dev-btn' : 'icon-btn dev-btn'} onClick={openDevices} aria-label={active ? 'Geräte (auf einem anderen Gerät läuft Musik)' : 'Geräte'} title="Geräte">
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
function DeviceRow({ device, canCast, spotify, busy, move, open, toggle }) {
  const controls = `dev-ctl-${device.id}`;
  const hasTrack = Boolean(device.track);
  const action = canCast ? 'cast' : hasTrack ? 'pull' : null;
  const moving = busy === `cast:${device.id}` || busy === `pull:${device.id}`;
  let status = 'Bereit';
  if (moving) status = busy.startsWith('cast') ? 'Wird gesendet …' : 'Wird geholt …';
  else if (hasTrack) status = `${device.playing ? 'Läuft' : 'Pausiert'} · ${device.track.name}`;
  else if (canCast) status = 'Tippen zum Abspielen';
  return (
    <li className={device.playing ? 'dev-row playing' : 'dev-row'}>
      <div className="dev-row-main">
        <button
          className="dev-row-pick"
          disabled={Boolean(busy) || (spotify && !hasTrack)}
          onClick={() => {
            tap();
            if (action) move(action, device);
            else notice('Starte erst einen Titel, dann kannst du ihn auf dieses Gerät schicken.', 3000);
          }}
          aria-label={action === 'pull' ? `Von ${device.name} hierher holen` : `Auf ${device.name} abspielen`}
        >
          <Icon name={device.kind === 'phone' ? 'phone' : 'computer'} size={24} />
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

function DevicesSheet({ onClose }) {
  const { others, available } = useDevices();
  // Einzeln gelesen: usePlayerValue vergleicht nur die Werte selbst, ein neues Objekt gälte immer als geändert
  const track = usePlayerValue((p) => p.track);
  const playing = usePlayerValue((p) => p.playing);
  // Übertragbar ist, was hier geladen ist und nicht von Spotify kommt
  const canCast = Boolean(track && !track.spotify);
  const spotify = Boolean(track?.spotify);
  const [busy, move] = useMove();
  const [open, setOpen] = useState(null);
  useEffect(() => {
    watchDevicesClosely(true);
    return () => watchDevicesClosely(false);
  }, []);
  return (
    <Dialog className="dev-sheet" label="Verbinden" onClose={onClose} closeOnBackdrop>
      <header className="dev-head">
        <h2>Verbinden</h2>
        <button className="icon-btn" onClick={onClose} aria-label="Schließen">
          <Icon name="close" size={22} />
        </button>
      </header>
      <div className={playing ? 'dev-here playing' : 'dev-here'}>
        <Icon name={deviceKind === 'phone' ? 'phone' : 'computer'} size={26} />
        <p>
          <strong>Dieses Gerät</strong>
          <small>{track ? `${deviceName} · ${playing ? 'Läuft' : 'Pausiert'}: ${track.name}` : `${deviceName} · Hier läuft nichts`}</small>
        </p>
        {playing && <Equalizer />}
      </div>
      {spotify && <p className="dev-hint">Spotify-Titel lassen sich nicht auf ein anderes Gerät mitnehmen.</p>}
      {others.length > 0 ? (
        <ul className="dev-list">
          {others.map((device) => (
            <DeviceRow key={device.id} device={device} canCast={canCast} spotify={spotify} busy={busy} move={move} open={open === device.id} toggle={() => setOpen(open === device.id ? null : device.id)} />
          ))}
        </ul>
      ) : (
        <p className="dev-empty">
          {available === false
            ? 'Die Geräte-Steuerung braucht den aktuellen Vergleichsdienst am Jellyfin-Server.'
            : 'Kein anderes Gerät gefunden. Öffne MX Audio auf einem zweiten Gerät mit deinem Konto, dann erscheint es hier.'}
        </p>
      )}
    </Dialog>
  );
}

// Schmaler Hinweis, solange woanders Musik läuft und hier nicht: Name des Geräts, Titel, Hierher holen, Pause
function RemoteBar() {
  const { others } = useDevices();
  const playingHere = usePlayerValue((p) => p.playing);
  const [busy, move] = useMove();
  const device = others.find((other) => other.playing);
  if (!device || playingHere) return null;
  return (
    <div className="remote-bar" role="status">
      <button className="remote-open" onClick={openDevices} aria-label={`Läuft auf ${device.name}: ${device.track.name}. Geräte öffnen`}>
        <Icon name={device.kind === 'phone' ? 'phone' : 'computer'} size={18} />
        <span>
          <strong>Läuft auf {device.name}</strong>
          <small>
            {device.track.name} · {device.track.artist}
          </small>
        </span>
      </button>
      <button
        className="secondary remote-pull"
        disabled={Boolean(busy)}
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
        onClick={() => {
          tap();
          send(device.id, 'pause');
        }}
        aria-label={`Pause auf ${device.name}`}
      >
        <Icon name="pause" size={20} />
      </button>
    </div>
  );
}

// Einmal in der App: meldet dieses Gerät, zeigt den Hinweis und auf Wunsch das Fenster
export default function Devices() {
  const [open, setOpen] = useState(false);
  useEffect(() => startDevices(), []);
  useEffect(() => {
    const show = () => setOpen(true);
    window.addEventListener('app:devices', show);
    return () => window.removeEventListener('app:devices', show);
  }, []);
  return (
    <>
      <RemoteBar />
      {open && <DevicesSheet onClose={() => setOpen(false)} />}
    </>
  );
}
