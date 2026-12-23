// Geräte eines Kontos: Jede laufende App meldet hier, was sie spielt (oder dass sie bereitsteht), und wartet auf
// Befehle. So lässt sich vom Handy aus stoppen, was am PC läuft, und die Wiedergabe von einem Gerät aufs andere
// umziehen (Befehle load und handoff): Beide erreichen diesen Dienst, einander nicht.
// Alles steht nur im Arbeitsspeicher. Ein Konto sieht und steuert ausschließlich seine eigenen Geräte.

// Nach dieser Zeit ohne Lebenszeichen gilt ein Gerät als weg
const STALE = 60_000;
// Ein spielendes Gerät meldet sich mindestens alle 20 s. Bleibt es länger still, oder reißt seine wartende Anfrage ab
// und es kommt nicht gleich zurück, ist die App vermutlich weg (abgeschossen, abgestürzt): Dann gilt es nicht mehr
// als spielend, sonst zeigen die anderen Geräte noch bis zu einer Minute eine Wiedergabe, die es nicht gibt.
const SILENT = 45_000;
const LOST = 8_000;
// So lange bleibt eine wartende Anfrage offen, bis sie leer zurückkommt (unter den 60 s der üblichen Proxys)
const HOLD = 25_000;
const MAX_DEVICES = 8;
const MAX_PENDING = 20;
// Befehle ohne Quittung so lange aufheben, länger nicht: Ein „Pause“ von vor Minuten soll nicht mehr wirken
const COMMAND_TTL = 60_000;
// Was Musik startet, verfällt früher: Ein Gerät, das nach einer halben Minute aufwacht, soll nicht unverhofft losspielen.
// Die App kann mit ttl eine kürzere Frist nennen (sie wartet beim Umziehen nur ein paar Sekunden).
const START_TTL = 20_000;
const STARTING = new Set(['play', 'load', 'handoff']);
// Kürzere Lücken (Titelwechsel, Puffern) zählen nicht als neuer Beginn der Wiedergabe
const RESTART_GAP = 1500;
// Laufende Nummer der Befehle. Sie beginnt bei der Startzeit des Dienstes und wächst damit auch über einen Neustart
// hinweg, sodass eine App mit einer alten Quittung neue Befehle nie für schon erledigt hält.
let lastSeq = Date.now();
// Laufende Nummer, wann ein Gerät zu spielen begann: eine Reihenfolge für alle, unabhängig von den Uhren der Geräte
let lastStart = 0;
const sent = ({ name, arg, seq }) => ({ name, arg, seq });
// Höchstens so viele Titel zieht eine Warteschlange mit um
const MAX_QUEUE = 100;
const COMMANDS = new Set(['play', 'pause', 'next', 'previous', 'setVolume', 'seek', 'load', 'handoff', 'queueNext', 'queueAdd', 'toggleShuffle', 'setRepeat', 'jumpTo', 'removeFromQueue', 'moveInQueue', 'clearQueue']);
// Von diesen Befehlen zählt im Wartefach nur der letzte (Regler schicken viele Werte, load/handoff ersetzen einander).
// Alle anderen (Titel einreihen, springen, entfernen) bleiben der Reihe nach erhalten.
const REPLACING = new Set(['setVolume', 'seek', 'load', 'handoff', 'setRepeat']);
const REPEATS = new Set(['off', 'all', 'one']);
// So viele kommende Titel meldet das spielende Gerät höchstens (Anzeige der Warteschlange auf anderen Geräten)
const MAX_UPCOMING = 30;
// So weit darf ein Befehl vor oder hinter dem laufenden Titel der Warteschlange zielen
const MAX_OFFSET = MAX_QUEUE;
const ID = /^[A-Za-z0-9_-]{8,40}$/;

const text = (value, max = 200) => String(value ?? '').slice(0, max);
const number = (value, low, high) => (Number.isFinite(value) ? Math.max(low, Math.min(high, value)) : 0);
// Ein Cover ist eine Jellyfin-Kennung oder (bei Spotify-Titeln) eine Adresse bei Spotify
const image = (value) => (typeof value === 'string' && (/^[0-9a-f]{32}$/i.test(value) || /^https:\/\/i\.scdn\.co\/image\/[0-9a-f]+$/.test(value)) ? value : null);

const TRACK_ID = /^[A-Za-z0-9_-]{1,64}$/;
const optionalId = (value) => (typeof value === 'string' && TRACK_ID.test(value) ? value : null);

// Woraus gespielt wird (Album, Playlist, Künstler …), damit andere Geräte es in ihrer Bibliothek zeigen können
const ORIGINS = new Set(['album', 'playlist', 'artist', 'favorites', 'downloads']);
function cleanOrigin(origin) {
  if (!origin || typeof origin !== 'object' || typeof origin.label !== 'string') return null;
  const known = ORIGINS.has(origin.type) && optionalId(origin.id);
  return { label: text(origin.label, 60), name: text(origin.name, 150), ...(known && { type: origin.type, id: origin.id }) };
}

// Ein Gerät ohne Titel ist "idle": Es steht als Ziel bereit, spielt aber nichts
function cleanState(state) {
  if (!state || typeof state !== 'object') return null;
  const track = state.track;
  if (!track || typeof track !== 'object') return { track: null, playing: false, position: 0, duration: 0, volume: number(state.volume, 0, 1) };
  const known = optionalId(track.id);
  return {
    // Die Kennungen und das Herz brauchen andere Geräte, um Songtext, Album und Favorit zum laufenden Titel zu zeigen
    track: {
      name: text(track.name),
      artist: text(track.artist),
      album: text(track.album),
      imageId: image(track.imageId),
      ...(optionalId(track.id) && { id: track.id, albumId: optionalId(track.albumId), artistId: optionalId(track.artistId), favorite: track.favorite === true }),
    },
    playing: Boolean(state.playing),
    position: number(state.position, 0, 86400),
    duration: number(state.duration, 0, 86400),
    volume: number(state.volume, 0, 1),
    // Optional (ältere Apps melden sie nicht): Zufallswiedergabe, Wiederholen und die nächsten Titel der Warteschlange
    ...(known && typeof state.shuffle === 'boolean' && { shuffle: state.shuffle }),
    ...(known && REPEATS.has(state.repeat) && { repeat: state.repeat }),
    ...(known && Array.isArray(state.upcoming) && { upcoming: cleanUpcoming(state.upcoming) }),
    ...(known && cleanOrigin(state.origin) && { origin: cleanOrigin(state.origin) }),
    // Das Gerät versteht Umsortieren und Leeren der Warteschlange (moveInQueue, clearQueue)
    ...(known && state.queueEdit === true && { queueEdit: true }),
  };
}

// Die nächsten Titel in Kurzform. Sie müssen lückenlos hintereinander folgen, weil andere Geräte per Abstand zum
// laufenden Titel darauf zeigen: Beim ersten unbrauchbaren (Spotify) ist Schluss.
function cleanUpcoming(list) {
  const out = [];
  for (const item of list.slice(0, MAX_UPCOMING)) {
    const track = cleanTrack(item);
    if (!track) break;
    out.push(track);
  }
  return out;
}

const gain = (value) => (Number.isFinite(value) ? Math.max(-60, Math.min(60, value)) : null);
// Ein Titel der mitziehenden Warteschlange: nur bekannte Felder, begrenzt. null, wenn er unbrauchbar ist.
function cleanTrack(track) {
  if (!track || typeof track !== 'object' || track.spotify || typeof track.id !== 'string' || !TRACK_ID.test(track.id) || typeof track.name !== 'string') return null;
  return {
    id: track.id,
    name: text(track.name, 150),
    artist: text(track.artist, 150),
    mainArtist: text(track.mainArtist, 100),
    album: text(track.album, 150),
    albumId: optionalId(track.albumId),
    artistId: optionalId(track.artistId),
    imageId: image(track.imageId),
    durationMs: number(track.durationMs, 0, 86_400_000),
    favorite: Boolean(track.favorite),
    hasLyrics: Boolean(track.hasLyrics),
    gainDb: gain(track.gainDb),
    albumGainDb: gain(track.albumGainDb),
    // Von der App ausgesucht statt selbst angemacht: angehängt (Name des Songs, zu dem es passt) oder Vorschlag aus Smart Shuffle
    ...(typeof track.radioFrom === 'string' && track.radioFrom && { radioFrom: text(track.radioFrom, 100) }),
    ...(track.suggested === true && { suggested: true }),
  };
}

// arg von "load": { queue, index, position, playing, origin } und wahlweise shuffle, repeat, order (Reihenfolge ohne Zufall); null, wenn etwas nicht stimmt (auch bei einem Spotify-Titel)
function cleanLoad(arg) {
  if (!arg || typeof arg !== 'object' || !Array.isArray(arg.queue) || !arg.queue.length || arg.queue.length > MAX_QUEUE) return null;
  const queue = arg.queue.map(cleanTrack);
  if (queue.some((track) => !track)) return null;
  const index = Number.isInteger(arg.index) ? Math.max(0, Math.min(queue.length - 1, arg.index)) : 0;
  return {
    queue,
    index,
    position: number(arg.position, 0, 86400),
    playing: Boolean(arg.playing),
    ...(cleanOrigin(arg.origin) && { origin: cleanOrigin(arg.origin) }),
    ...(typeof arg.shuffle === 'boolean' && { shuffle: arg.shuffle }),
    ...(REPEATS.has(arg.repeat) && { repeat: arg.repeat }),
    // Jede Stelle der Warteschlange genau einmal
    ...(Array.isArray(arg.order) && arg.order.length === queue.length && new Set(arg.order).size === queue.length && arg.order.every((n) => Number.isInteger(n) && n >= 0 && n < queue.length) && { order: arg.order }),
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

  // Die wartenden Anfragen der anderen kommen leer zurück, damit sie nachsehen. Wartet eines gerade nicht (es sieht eben
  // nach oder führt einen Befehl aus), kommt seine nächste Anfrage sofort zurück; sonst fiele die Änderung unter den Tisch.
  function wakeOthers(devices, id) {
    for (const [other, device] of devices) {
      if (other === id) continue;
      if (device.waiter) device.waiter([]);
      // Vor seiner ersten Anfrage sieht ein Gerät ohnehin nach
      else if (device.acks !== undefined) device.missed = true;
    }
  }

  // Ein Gerät meldet seinen Stand (auch ohne Titel: dann ist es "idle"). Ab meldet es sich mit leave: true; so
  // meldeten sich ältere Apps auch mit state: null ab.
  function report(userId, id, body) {
    if (!ID.test(id)) return false;
    const state = cleanState(body?.state);
    const devices = devicesOf(userId, true);
    const known = devices.get(id);
    if (!state || body?.leave === true) {
      known?.waiter?.([]);
      devices.delete(id);
      if (known) wakeOthers(devices, id);
      if (!devices.size) users.delete(userId);
      return true;
    }
    if (!known && devices.size >= MAX_DEVICES) return false;
    const device = known || { pending: [], waiter: null };
    const name = text(body.name, 40) || 'Gerät';
    const changed = !known || known.name !== name || known.state.playing !== state.playing || known.state.track?.name !== state.track?.name || known.state.track?.id !== state.track?.id;
    // Wann das Gerät zuletzt gespielt hat (Serverzeit): Solange es spielt, bei jeder Meldung; endet das Spielen, mit
    // der Meldung der Pause. So erkennt die App, welches Gerät "aktiv" ist, wenn man irgendwo Play drückt.
    if (state.playing || known?.state?.playing) device.playedAt = Date.now();
    // Meldet es sich schon spielend an (Dienst neu gestartet), ist der Beginn unbekannt (0)
    if (state.playing && known && !known.state.playing && Date.now() - (known.stoppedAt ?? 0) >= RESTART_GAP) device.start = lastStart += 1;
    if (!state.playing && known?.state.playing) device.stoppedAt = Date.now();
    Object.assign(device, { name, kind: body.kind === 'phone' ? 'phone' : 'computer', tablet: body.tablet === true, state, at: Date.now(), seen: Date.now(), lostAt: null });
    devices.set(id, device);
    // Titel, Pause oder Name gewechselt: Die anderen sehen nach. Im Hintergrund bremst Android Zeitgeber, aber keine
    // Antworten; so stimmt dort die Benachrichtigung.
    if (changed) wakeOthers(devices, id);
    return true;
  }

  // Alle Geräte des Kontos außer dem fragenden; die Stelle im Titel läuft seit der letzten Meldung weiter.
  // newer: spielt und begann später als das fragende Gerät (die App hält es dann nicht an, siehe takeOver)
  function list(userId, self) {
    const devices = devicesOf(userId);
    if (!devices) return [];
    const mine = devices.get(self)?.start;
    return [...devices]
      .filter(([id]) => id !== self)
      .map(([id, device]) => {
        const now = Date.now();
        // Verschwundene App: steht still an der Stelle, an der sie zuletzt sicher noch lief
        const gone = device.state.playing && ((device.lostAt && now - device.lostAt > LOST) || now - device.at > SILENT);
        const until = gone ? Math.min(now, device.lostAt ?? device.at) : now;
        const state = gone ? { ...device.state, playing: false } : device.state;
        const position = device.state.playing ? Math.min(state.duration || Infinity, state.position + (until - device.at) / 1000) : state.position;
        return { id, name: device.name, kind: device.kind, ...(device.tablet && { tablet: true }), ...state, position, ...(state.playing && mine && device.start > mine && { newer: true }), playedAgo: device.playedAt ? now - device.playedAt : null };
      });
  }

  // Was ein Gerät jetzt bekommt. Quittiert es (neuere Apps), bleiben die Befehle liegen, bis die nächste Anfrage sie
  // quittiert: Reißt die Verbindung still ab (Funkwechsel, eingefrorene App), kommen sie mit der nächsten Anfrage noch
  // einmal. Ältere Apps quittieren nicht; für sie ist ein Befehl wie bisher mit dem Ausliefern erledigt.
  function deliver(device) {
    return (device.acks ? device.pending : device.pending.splice(0)).map(sent);
  }

  // Das Gerät wartet auf Befehle. cancelled meldet, wenn die Verbindung vorher abreißt. ack: die höchste Nummer, die
  // das Gerät schon ausgeführt hat (null bei älteren Apps)
  function wait(userId, id, cancelled, ack = null) {
    const device = devicesOf(userId)?.get(id);
    if (!device) return Promise.resolve(null);
    device.seen = Date.now();
    device.lostAt = null;
    device.acks = Number.isSafeInteger(ack) && ack >= 0;
    const now = Date.now();
    device.pending = device.pending.filter((command) => (!device.acks || command.seq > ack) && now - command.at < command.ttl);
    // Nur eine wartende Anfrage je Gerät: Die ältere kommt leer zurück
    device.waiter?.([]);
    if (device.pending.length) return Promise.resolve(deliver(device));
    if (device.missed) {
      device.missed = false;
      return Promise.resolve([]);
    }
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
        // Wartete die Anfrage noch, ist die Verbindung abgerissen (nach einer Antwort meldet close nur das Ende)
        if (device.waiter === done) {
          device.waiter = null;
          device.lostAt = Date.now();
        }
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
    if (name === 'setVolume' || name === 'seek') {
      if (!Number.isFinite(body.arg)) return null;
      arg = name === 'setVolume' ? number(body.arg, 0, 1) : number(body.arg, 0, 86400);
    }
    if (name === 'load') {
      arg = cleanLoad(body.arg);
      if (!arg) return null;
    }
    if (name === 'queueNext' || name === 'queueAdd') {
      // { tracks: [...] }: höchstens 100 Titel, jeder geprüft; ein unbrauchbarer (auch Spotify) lässt den Befehl scheitern
      const list = body.arg?.tracks;
      if (!Array.isArray(list) || !list.length || list.length > MAX_QUEUE) return null;
      const tracks = list.map(cleanTrack);
      if (tracks.some((track) => !track)) return null;
      arg = { tracks };
    }
    if (name === 'setRepeat') {
      if (!REPEATS.has(body.arg)) return null;
      arg = body.arg;
    }
    if (name === 'jumpTo' || name === 'removeFromQueue' || name === 'moveInQueue') {
      // Titel-Kennung plus Abstand zum laufenden Titel: Das Zielgerät prüft, ob dort wirklich dieser Titel steht
      const { id: trackId, offset } = body.arg || {};
      if (typeof trackId !== 'string' || !TRACK_ID.test(trackId) || !Number.isInteger(offset) || Math.abs(offset) > MAX_OFFSET) return null;
      arg = { id: trackId, offset };
      // Umsortieren: nur unter den kommenden Titeln, beide Stellen als Abstand zum laufenden
      if (name === 'moveInQueue') {
        const { to } = body.arg;
        if (!Number.isInteger(to) || to < 1 || to > MAX_OFFSET || offset < 1) return null;
        arg.to = to;
      }
    }
    if (name === 'handoff') {
      // Das Ziel muss ein anderes, gemeldetes Gerät desselben Kontos sein
      if (typeof body.arg !== 'string' || !ID.test(body.arg) || body.arg === id || !devicesOf(userId)?.has(body.arg)) return null;
      arg = body.arg;
    }
    // Reißt die Verbindung ab und kommt nicht wieder, ist die App dort weg: gleich sagen statt den anderen warten lassen
    if ((name === 'load' || name === 'handoff') && device.lostAt && Date.now() - device.lostAt > LOST) return false;
    const most = STARTING.has(name) ? START_TTL : COMMAND_TTL;
    const command = { name, arg, seq: (lastSeq += 1), at: Date.now(), ttl: Number.isFinite(body.ttl) ? Math.max(1000, Math.min(most, body.ttl)) : most };
    // Regler schicken viele Werte hintereinander und load/handoff ersetzen einander: Nur der letzte zählt
    if (REPLACING.has(name)) device.pending = device.pending.filter((old) => old.name !== name);
    device.pending.push(command);
    device.pending.splice(0, Math.max(0, device.pending.length - MAX_PENDING));
    if (device.waiter) device.waiter(deliver(device));
    return true;
  }

  return { report, list, wait, push, validId: (id) => ID.test(id) };
}
