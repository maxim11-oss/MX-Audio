import { useRootClass } from './useRootClass.js';
import { useEffect, useRef, useState } from 'react';
import Dialog from './Dialog.jsx';
import { Icon } from './icons.jsx';
import { tap } from './haptics.js';
import { sleep } from './util.js';
import { notice } from './toast.js';
import { usePlayerValue } from './player.jsx';
import { api, cover, isNative } from './api.js';
import { captureVolumeKeys, onVolumeKey, onVolumeSet, remoteLevel, setRemoteVolume, stepVolume } from './native/volumeKeys.js';
import { castTo, connectDevice, defaultDeviceName, disconnectDevice, deviceIsTablet, deviceKind, handoffTo, NAME_MAX, setDeviceName, steer, useDeviceName, useFollowed, pullFrom, retryDevices, sendToDevice, startDevices, useDevices, useWatchDevices } from './devices.js';
import { activeDevice, deviceText, tapAction } from './devicesClaim.js';
import { friendly as friendlyError } from './friendly.js';
import { sliderKey, volumeText } from './nowplaying/sliderKeys.js';
import { JamBridge, JamSection } from './Jam.jsx';
import { useJam } from './jam.js';

// Geräte des eigenen Kontos steuern und die Wiedergabe umziehen (devices.js): der Knopf im Player, der Hinweis
// und das Fenster "MX Connect" mit allen Geräten, eine Liste wie eine Auswahl: genau ein Gerät ist markiert.
// Tippen zieht die Wiedergabe immer dorthin um; danach spielt jede Titelwahl dort. Öffnet über
// app:devices. Die Leiste unten für ein anderes Gerät ist die Player-Leiste selbst (PlayerSlot.jsx).

export const openDevices = () => window.dispatchEvent(new Event('app:devices'));
const send = (id, name, arg) => sendToDevice(id, name, arg).catch((err) => notice(friendlyError(err, 'Das Gerät antwortet nicht.'), 2500));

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
      notice(friendlyError(err, 'Das hat nicht geklappt.'), 3500);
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
  const { jam } = useJam();
  const active = others.some((device) => device.playing) || Boolean(jam);
  const label = jam ? `MX Connect (Jam ${jam.isHost ? 'läuft' : `von ${jam.host.name}`})` : active ? 'MX Connect (auf einem anderen Gerät läuft Musik)' : 'MX Connect';
  return (
    <button className={active ? 'icon-btn lit dev-btn' : 'icon-btn dev-btn'} onClick={openDevices} aria-label={label} title="MX Connect">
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
        onKeyDown={(e) => {
          // Pfeile in 5-%-Schritten (Standard wären 2 %)
          const next = sliderKey(e, { value: shown, min: 0, max: 1, small: 0.05, big: 0.2 });
          if (next === null) return;
          e.preventDefault();
          e.stopPropagation();
          const value = Math.round(next * 100) / 100;
          setVolume(value);
          send(device.id, 'setVolume', value);
        }}
        aria-valuetext={volumeText(shown)}
        onPointerUp={release}
        onKeyUp={release}
        aria-label={`Lautstärke auf ${device.name}`}
      />
    </label>
  );
}

// Ein Gerät als Zeile: Symbol, Name, was dort läuft oder was ein Tipp bewirkt, rechts der Kreis der Auswahl. Genau
// eines ist gewählt; Tippen zieht die Wiedergabe dorthin (was dabei geschieht, entscheidet tapAction).
function DeviceRow({ icon, name, self, current, playing, text, label, disabled, onPick, children }) {
  return (
    <li className={current ? 'dev-row current' : 'dev-row'}>
      <button
        className="dev-row-pick"
        disabled={disabled}
        aria-pressed={current}
        onClick={() => {
          tap();
          if (!current) onPick();
        }}
        aria-label={`${label}. ${text}`}
      >
        <Icon name={icon} size={24} />
        <span>
          <strong>
            <span>{name}</span>
            {self && <em>Dieses Gerät</em>}
          </strong>
          <small>
            {current && playing && <Equalizer />}
            <span>{text}</span>
          </small>
        </span>
        <i className="dev-dot" aria-hidden="true">
          {current && <Icon name="check" size={14} />}
        </i>
      </button>
      {children}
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

function DevicesSheet({ onClose }) {
  const deviceName = useDeviceName();
  const { others, available, failed, target } = useDevices();
  // Einzeln gelesen: usePlayerValue vergleicht nur die Werte selbst, ein neues Objekt gälte immer als geändert
  const track = usePlayerValue((p) => p.track);
  const playing = usePlayerValue((p) => p.playing);
  // Übertragbar ist, was hier geladen ist und nicht von Spotify kommt
  const canCast = Boolean(track && !track.spotify && !track.local);
  const stuck = track?.spotify ? 'spotify' : track?.local ? 'local' : null;
  const [busy, move] = useMove();
  const [renaming, setRenaming] = useState(false);
  useWatchDevices(true);
  // Das aktive Gerät: ein anderes (verbunden oder spielt dort) oder dieses (dann null)
  const active = activeDevice(others, target, playing);
  const activeInfo = active && { id: active.id, hasTrack: Boolean(active.track) };
  const hereIcon = iconOf(defaultDeviceName, deviceKind, deviceIsTablet);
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
  return (
    <Dialog className="dev-sheet" label="MX Connect" onClose={onClose} closeOnBackdrop>
      <header className="dev-head">
        <h2>Wo soll die Musik spielen?</h2>
        <button className="icon-btn" onClick={onClose} aria-label="Schließen">
          <Icon name="close" size={22} />
        </button>
      </header>
      {/* Eine Liste in fester Reihenfolge, dieses Gerät zuerst: Beim Wechsel wandert nur die Markierung */}
      <ul className="dev-list">
        {renaming ? (
          <li className="dev-row">
            <RenameForm name={deviceName} onDone={() => setRenaming(false)} />
          </li>
        ) : (
          <DeviceRow
            self
            icon={hereIcon}
            name={deviceName}
            current={!active}
            playing={playing}
            text={deviceText({ self: true, current: !active, track, playing, action: tapAction({ tapped: 'self', active: activeInfo, canCast }), moving: busy?.startsWith('pull') ? 'Wird geholt …' : null })}
            label={active ? `Hier auf ${deviceName} abspielen` : `${deviceName}, dieses Gerät, ausgewählt`}
            disabled={Boolean(busy)}
            onPick={() => pick('self')}
          />
        )}
        {others.map((device) => {
          const current = device.id === active?.id;
          const action = tapAction({ tapped: device.id, active: activeInfo, canCast });
          const blocked = !active && !device.track && stuck;
          const moving = busy === `cast:${device.id}` ? 'Wird gesendet …' : busy === `handoff:${device.id}` ? 'Wird umgezogen …' : null;
          return (
            <DeviceRow
              key={device.id}
              icon={iconOf(device.name, device.kind, device.tablet)}
              name={device.name}
              current={current}
              playing={device.playing}
              text={deviceText({ current, track: device.track, playing: device.playing, connected: device.id === target, action, moving, blocked })}
              label={current ? `${device.name}, ausgewählt` : action === 'connect' ? `Mit ${device.name} verbinden` : `Auf ${device.name} abspielen`}
              disabled={Boolean(busy || blocked)}
              onPick={() => pick(device.id, device)}
            >
              {current && <DeviceVolume device={device} />}
            </DeviceRow>
          );
        })}
      </ul>
      {!others.length && <DevicesState available={available} failed={failed} />}
      <JamSection />
      <footer className="dev-foot">
        <button onClick={() => setRenaming(true)} disabled={renaming}>
          Dieses Gerät umbenennen
        </button>
        {/* Ohne anderes Gerät steht die Erklärung schon darüber */}
        {others.length > 0 && <details>
          <summary>Gerät fehlt?</summary>
          <p>Öffne MX Audio dort mit demselben Konto. Handy und Tablet erscheinen, solange die App offen ist oder Musik läuft. Es spielt immer nur ein Gerät; das andere darf dabei ausgehen.</p>
        </details>}
      </footer>
    </Dialog>
  );
}

// Streifen unter der Player-Leiste (ab 761 px), solange ein anderes Gerät spielt oder verbunden ist: Er ist Teil des
// Layouts (grüne Zeile wie bei Spotify), ein Klick öffnet MX Connect. Am Handy gibt es ihn nicht (devices.css).
// Für ein verbundenes Gerät ohne Titel kommt am Handy die schlichte Leiste "Verbunden mit …" dazu, die dort den
// Mini-Player ersetzt.
export function ConnectHint({ device }) {
  const track = device.track;
  useRootClass('has-remote-bar', !track);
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
// Hintergrund zurück, darum beim Zurückkehren neu einschalten. Im Hintergrund und bei ausgeschaltetem Bildschirm
// gelten die Tasten über die Benachrichtigung (setRemoteVolume); dann zeigt Android seinen eigenen Regler.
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
    const apply = (dev, value) => {
      sent.current = { id: dev.id, value, at: Date.now() };
      send(dev.id, 'setVolume', value);
      // Im Hintergrund zeigt Android den Wert an seinem Regler
      if (!document.hidden) notice(`Lautstärke ${dev.name}: ${Math.round(value * 100)} %`, 1200);
    };
    const off = onVolumeKey(({ direction }) => {
      const dev = current.current;
      if (!dev) return;
      // Beim Gedrückthalten kommen die Tasten schneller als neue Stände: auf dem zuletzt geschickten Wert aufbauen
      const recent = sent.current?.id === dev.id && Date.now() - sent.current.at < 2000;
      apply(dev, stepVolume(recent ? sent.current.value : dev.volume, direction));
    });
    const offSet = onVolumeSet(({ volume }) => {
      const dev = current.current;
      if (dev && Number.isFinite(volume)) apply(dev, remoteLevel(volume) / 100);
    });
    return () => {
      off();
      offSet();
      document.removeEventListener('visibilitychange', again);
      captureVolumeKeys(false);
    };
  }, [on]);
  // Die Benachrichtigung entsteht neu, wenn das andere Gerät wieder spielt: dann auch neu als entfernt melden
  const playing = Boolean(steer?.playing);
  const level = steer ? remoteLevel(steer.volume) : null;
  // Adresse und Zugang, damit das Plugin im Hintergrund selbst senden kann (je Gerät einmal geholt)
  const [direct, setDirect] = useState(null);
  const steerId = steer?.id || null;
  useEffect(() => {
    setDirect(null);
    if (!isNative || !steerId) return undefined;
    let alive = true;
    // Ohne den direkten Weg wirken die Knöpfe im Hintergrund nicht: nach einem Aussetzer noch einmal versuchen
    (async () => {
      for (const wait of [0, 2000, 10000, 30000]) {
        await sleep(wait);
        if (!alive) return;
        const target = await api(`/music/devices/${encodeURIComponent(steerId)}/direct`, { method: 'GET', timeout: 10000 }).catch(() => null);
        if (!target?.url || !target.token) continue;
        if (alive) setDirect({ ...target, cover: cover('{id}', 512) });
        return;
      }
    })();
    return () => {
      alive = false;
    };
  }, [steerId]);
  useEffect(() => {
    if (isNative) setRemoteVolume(on, level / 100, direct);
  }, [on, steer?.id, playing, level, direct]);
  useEffect(() => () => isNative && void setRemoteVolume(false), []);
}

// Benachrichtigung und Sperrbildschirm am Handy (wie bei Spotify Connect): Läuft es auf einem anderen Gerät, zeigen und
// steuern sie dieses, auch wenn die App im Hintergrund ist. Sonst zeigen sie die eigene Wiedergabe (player.jsx).
function useRemoteNotification() {
  // Beginnt oder endet die Wiedergabe hier, gilt sofort neu, wer das aktive Gerät ist
  usePlayerValue((p) => p.playing);
  const device = useFollowed();
  useEffect(() => {
    if (!isNative) return;
    import('./native/android.js')
      .then((native) =>
        native.setRemote(
          device && {
            key: `${device.id}|${device.track.id || device.track.name}`,
            track: { name: device.track.name, artist: [device.track.artist, device.name].filter(Boolean).join(' · '), album: device.track.album },
            artwork: device.track.imageId ? cover(device.track.imageId, 512) : null,
            playing: device.playing,
            position: device.position,
            duration: device.duration,
            actions: {
              play: () => steer(device.id, 'play'),
              pause: () => steer(device.id, 'pause'),
              previoustrack: () => steer(device.id, 'previous'),
              nexttrack: () => steer(device.id, 'next'),
              seekto: (details) => Number.isFinite(details?.seekTime) && steer(device.id, 'seek', details.seekTime),
            },
          }
        )
      )
      .catch(() => {});
  }, [device]);
}

// Einmal in der App: meldet dieses Gerät und zeigt auf Wunsch das Fenster
export default function Devices() {
  useVolumeKeys();
  useRemoteNotification();
  const [open, setOpen] = useState(false);
  useEffect(() => startDevices(), []);
  useEffect(() => {
    const show = () => setOpen(true);
    window.addEventListener('app:devices', show);
    return () => window.removeEventListener('app:devices', show);
  }, []);
  return (
    <>
      <JamBridge />
      {open && <DevicesSheet onClose={() => setOpen(false)} />}
    </>
  );
}
