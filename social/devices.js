// Geräte eines Kontos: Jede laufende App meldet hier, was sie spielt, und wartet auf Befehle. So lässt sich
// vom Handy aus stoppen, was am PC läuft, auch von unterwegs: Beide erreichen diesen Dienst, einander nicht.
// Alles steht nur im Arbeitsspeicher. Ein Konto sieht und steuert ausschließlich seine eigenen Geräte.

// Nach dieser Zeit ohne Lebenszeichen gilt ein Gerät als weg
const STALE = 60_000;
// So lange bleibt eine wartende Anfrage offen, bis sie leer zurückkommt (unter den 60 s der üblichen Proxys)
const HOLD = 25_000;
const MAX_DEVICES = 8;
const MAX_PENDING = 20;
const COMMANDS = new Set(['play', 'pause', 'next', 'previous', 'setVolume', 'seek']);
const ID = /^[A-Za-z0-9_-]{8,40}$/;

const text = (value, max = 200) => String(value ?? '').slice(0, max);
const number = (value, low, high) => (Number.isFinite(value) ? Math.max(low, Math.min(high, value)) : 0);
// Ein Cover ist eine Jellyfin-Kennung oder (bei Spotify-Titeln) eine Adresse bei Spotify
const image = (value) => (typeof value === 'string' && (/^[0-9a-f]{32}$/i.test(value) || /^https:\/\/i\.scdn\.co\/image\/[0-9a-f]+$/.test(value)) ? value : null);

function cleanState(state) {
  const track = state?.track;
  if (!track || typeof track !== 'object') return null;
  return {
    track: { name: text(track.name), artist: text(track.artist), album: text(track.album), imageId: image(track.imageId) },
    playing: Boolean(state.playing),
    position: number(state.position, 0, 86400),
    duration: number(state.duration, 0, 86400),
    volume: number(state.volume, 0, 1),
  };
}

export function createDevices() {
  const users = new Map(); // Konto → Map(Gerät → { name, kind, state, at, seen, pending, waiter })

  function devicesOf(userId, create = false) {
    let devices = users.get(userId);
    if (!devices && create) users.set(userId, (devices = new Map()));
    if (devices) {
      for (const [id, device] of devices) {
        if (Date.now() - device.seen > STALE) {
          device.waiter?.([]);
          devices.delete(id);
        }
      }
      if (!devices.size && !create) users.delete(userId);
    }
    return devices || null;
  }

  // Ein Gerät meldet seinen Stand; ohne Titel meldet es sich ab
  function report(userId, id, body) {
    if (!ID.test(id)) return false;
    const state = cleanState(body?.state);
    const devices = devicesOf(userId, true);
    const known = devices.get(id);
    if (!state) {
      known?.waiter?.([]);
      devices.delete(id);
      if (!devices.size) users.delete(userId);
      return true;
    }
    if (!known && devices.size >= MAX_DEVICES) return false;
    const device = known || { pending: [], waiter: null };
    Object.assign(device, { name: text(body.name, 40) || 'Gerät', kind: body.kind === 'phone' ? 'phone' : 'computer', state, at: Date.now(), seen: Date.now() });
    devices.set(id, device);
    return true;
  }

  // Alle Geräte des Kontos außer dem fragenden; die Stelle im Titel läuft seit der letzten Meldung weiter
  function list(userId, self) {
    const devices = devicesOf(userId);
    if (!devices) return [];
    return [...devices]
      .filter(([id]) => id !== self)
      .map(([id, device]) => {
        const { state } = device;
        const position = state.playing ? Math.min(state.duration || Infinity, state.position + (Date.now() - device.at) / 1000) : state.position;
        return { id, name: device.name, kind: device.kind, ...state, position };
      });
  }

  // Das Gerät wartet auf Befehle. cancelled meldet, wenn die Verbindung vorher abreißt.
  function wait(userId, id, cancelled) {
    const device = devicesOf(userId)?.get(id);
    if (!device) return Promise.resolve(null);
    device.seen = Date.now();
    // Nur eine wartende Anfrage je Gerät: Die ältere kommt leer zurück
    device.waiter?.([]);
    if (device.pending.length) return Promise.resolve(device.pending.splice(0));
    return new Promise((resolve) => {
      const done = (commands) => {
        clearTimeout(timer);
        if (device.waiter === done) device.waiter = null;
        device.seen = Date.now();
        resolve(commands);
      };
      const timer = setTimeout(() => done([]), HOLD);
      device.waiter = done;
      cancelled(() => {
        clearTimeout(timer);
        if (device.waiter === done) device.waiter = null;
      });
    });
  }

  // Ein Befehl für ein anderes Gerät desselben Kontos; false, wenn es das Gerät nicht (mehr) gibt
  function push(userId, id, body) {
    const device = devicesOf(userId)?.get(id);
    if (!device) return false;
    const name = body?.name;
    if (!COMMANDS.has(name)) return null;
    let arg = null;
    if (name === 'setVolume') arg = number(body.arg, 0, 1);
    if (name === 'seek') arg = number(body.arg, 0, 86400);
    if ((name === 'setVolume' || name === 'seek') && !Number.isFinite(body.arg)) return null;
    const command = { name, arg };
    if (device.waiter) device.waiter([command]);
    else {
      // Regler schicken viele Werte hintereinander: Nur der letzte zählt
      if (arg !== null) device.pending = device.pending.filter((old) => old.name !== name);
      device.pending.push(command);
      device.pending.splice(0, Math.max(0, device.pending.length - MAX_PENDING));
    }
    return true;
  }

  return { report, list, wait, push, validId: (id) => ID.test(id) };
}
