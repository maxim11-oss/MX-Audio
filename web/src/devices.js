import { useEffect, useSyncExternalStore } from 'react';
import { api, friendly, isNative } from './api.js';
import { activeDevice, addHold, applyHold, autoExpired, createStartDetector, inOrder, keepSame, optimisticQueue, optimisticStep, prepareQueueTracks, queueSignature, standToTake } from './devicesClaim.js';
import { forget, storeText, storedText } from './player/storage.js';
import { notice } from './toast.js';
import { isTablet } from './tablet.js';
import { sleep } from './util.js';
import { afterFirstScreen } from './startGate.js';

// MX Connect, die Geräte des eigenen Kontos (wie "Connect" bei Spotify): Dieses Gerät meldet dem Vergleichsdienst am Server,
// was es spielt (ohne Titel steht es als "idle" bereit), und wartet dort auf Befehle; andere Geräte desselben
// Kontos sehen es und können es steuern (Pause, Weiter, Lautstärke, Spulen). Die Wiedergabe zieht auch um:
//   castTo(id)    schickt Warteschlange, Titel und Stelle dieses Geräts per Befehl "load" an das Ziel und pausiert hier
//   pullFrom(id)  schickt "handoff" an das Quellgerät, das daraufhin seinen Stand per castTo hierher schickt
// Spotify-Titel (nur PC) gehen nicht mit. Der Weg geht über den Dienst, weil ihn PC und Handy beide erreichen,
// auch von unterwegs.
// Server-Seite: social/devices.js, Weiterleitung in server/music.js (/music/devices).

const ID_KEY = 'musikapp.deviceId';
const read = (key) => storedText(key);

function ownId() {
  let id = read(ID_KEY);
  if (!id || !/^[A-Za-z0-9_-]{8,40}$/.test(id)) {
    id = Array.from(crypto.getRandomValues(new Uint8Array(12)), (byte) => byte.toString(16).padStart(2, '0')).join('');
    // Ohne Speicher gilt die Kennung bis zum Neuladen
    storeText(ID_KEY, id);
  }
  return id;
}
export const deviceId = ownId();
const desktopApp = /Electron/.test(navigator.userAgent);
// Der Dienst kennt als Art nur 'phone' und 'computer'; das Tablet meldet 'phone' plus das Feld tablet (ältere
// Dienste ignorieren es, dann gilt der Namens-Ersatz in Devices.jsx)
export const deviceKind = isNative ? 'phone' : 'computer';
export const deviceIsTablet = isNative && isTablet();
// Standardname je Gerätetyp; der eigene Name (Umbenennen im Verbinden-Fenster) steht in localStorage
export const defaultDeviceName = isNative ? (isTablet() ? 'Tablet' : 'Handy') : desktopApp ? 'PC' : 'Browser';
const NAME_KEY = 'musikapp.deviceName';
export const NAME_MAX = 40;
const cleanName = (value) => String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, NAME_MAX);
let ownName = cleanName(read(NAME_KEY)) || defaultDeviceName;
const nameListeners = new Set();
export const getDeviceName = () => ownName;
// Kompatibel zum alten Export: der Standardname (wer den aktuellen Namen will, nimmt getDeviceName)
export const deviceName = defaultDeviceName;
export const useDeviceName = () =>
  useSyncExternalStore(
    (listener) => {
      nameListeners.add(listener);
      return () => nameListeners.delete(listener);
    },
    getDeviceName
  );
// Leer = Standardname. Meldet den neuen Namen sofort dem Dienst.
export function setDeviceName(value) {
  const next = cleanName(value) || defaultDeviceName;
  if (next === ownName) return;
  ownName = next;
  // Ohne Speicher gilt der Name bis zum Neuladen
  if (next === defaultDeviceName) forget(NAME_KEY);
  else storeText(NAME_KEY, next);
  nameListeners.forEach((listener) => listener());
  nudge();
}

// ── Was die Oberfläche sieht ─────────────────────────────────
// available: null = noch offen, false = der Dienst fehlt oder ist zu alt (oder die Anmeldung war noch nicht fertig)
// failed: die letzte Abfrage ging nicht durch (offline, Zeitüberschreitung), der Dienst selbst ist nicht schuld
// target: Kennung des Geräts, das man gewählt hat; solange spielt eine Titelwahl dort (Fernbedienung)
// auto: nicht im Fenster gewählt, sondern von selbst verbunden, weil dort gerade gespielt wurde (autoExpired)
let snapshot = { others: [], available: null, failed: false, target: null, auto: false, listedAt: 0 };
const listeners = new Set();
function set(patch) {
  snapshot = { ...snapshot, ...patch };
  listeners.forEach((listener) => listener());
}
const subscribe = (listener) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};
export const useDevices = () => useSyncExternalStore(subscribe, () => snapshot);

const player = () => window.musikapp;

// Das andere Gerät, das gerade das aktive ist (gewählt, oder es spielt und hier läuft nichts). Was Leiste und Player zeigen.
export const steered = () => activeDevice(snapshot.others, snapshot.target, Boolean(player()?.playing?.()));
// Dasselbe für die Oberfläche, aber nur ein Wert davon: Wer ihn liest, zeichnet nicht bei jeder Abfrage neu
export function useSteered(select) {
  return useSyncExternalStore(subscribe, () => {
    const device = steered();
    return device ? select(device) : undefined;
  });
}

// Nach einem 409 (Dienst nicht gefunden) schnell wieder versuchen, dann immer seltener: 15 s, 30 s, 1 min … höchstens 5 min.
// Der Zähler gilt für Abfrage, Melden und Warten gemeinsam und beginnt mit jedem Erfolg und jedem "Nochmal versuchen" neu.
let misses = 0;
const backoff = () => Math.min(5 * 60000, 15000 * 2 ** Math.max(0, misses - 1));
// Setzt die Wartezeit zurück und lässt das Melden sofort neu versuchen (startDevices hängt die Funktion ein)
let nudge = () => {};

let listTurn = 0;
// Vorgriffe auf Befehle, die das Gerät noch nicht bestätigt hat (applyHold), je Gerät
const holds = new Map();
// Frisch abgefragte Geräte mit den offenen Vorgriffen; Titel und Warteschlange behalten ihr Objekt, wenn sie gleich sind
function settled(list) {
  const now = Date.now();
  return list.map((raw) => {
    const { device, hold } = applyHold(raw, holds.get(raw.id), now);
    if (!hold) holds.delete(raw.id);
    return keepSame(device, snapshot.others.find((old) => old.id === raw.id));
  });
}
export async function refreshDevices() {
  const turn = ++listTurn;
  try {
    const data = await api(`/music/devices?self=${deviceId}`);
    if (turn !== listTurn) return;
    misses = 0;
    const others = settled(data.devices || []);
    // Ist das gewählte Gerät nicht mehr da, endet die Verbindung
    const chosen = others.find((device) => device.id === snapshot.target);
    const gone = snapshot.target && (!chosen || (snapshot.auto && autoExpired(chosen)));
    // Spielt ein anderes Gerät und hier nichts, ist es das aktive (wie bei Spotify): Es bleibt in Leiste und großem
    // Player, auch wenn es dort pausiert wird, und lässt sich von hier fortsetzen (bis autoExpired). Vorher verschwand es
    // mit der Pause am PC, und am Handy stand wieder der eigene, alte Titel.
    const playingThere = (!snapshot.target || gone) && !player()?.playing?.() && others.find((device) => device.playing && device.track);
    const next = playingThere ? { target: playingThere.id, auto: true } : gone ? { target: null, auto: false } : {};
    set({ others, available: true, failed: false, listedAt: Date.now(), ...next });
  } catch (err) {
    if (turn !== listTurn) return;
    // 409: Dienst fehlt oder kennt die Geräte nicht. Alles andere (offline, Zeitüberschreitung) geht vorbei.
    if (err.status === 409) {
      misses += 1;
      set({ others: [], available: false, failed: false });
    } else set({ others: [], failed: true });
  }
}

// "Nochmal versuchen" im Fenster: sofort neu melden und neu nachsehen, ohne Wartezeit
export function retryDevices() {
  misses = 0;
  nudge();
  return refreshDevices();
}

// Ein Befehl an ein anderes Gerät. Die Anzeige springt sofort um und gleicht sich danach mit dem Gerät ab.
// Befehle, die erst neuere Dienste und Apps kennen: Lehnt der ältere Dienst sie ab, soll das verständlich gemeldet werden
const NEWER = new Set(['queueNext', 'queueAdd', 'toggleShuffle', 'setRepeat', 'jumpTo', 'removeFromQueue', 'moveInQueue', 'clearQueue']);
const UPDATE_TEXT = 'Das Gerät oder der Server braucht ein Update.';
export async function sendToDevice(id, name, arg) {
  const chosen = name === 'load' ? arg.queue[arg.index] : null;
  const target = snapshot.others.find((device) => device.id === id);
  const guess = {
    play: { playing: true },
    pause: { playing: false },
    setVolume: { volume: arg },
    seek: { position: arg },
    toggleShuffle: { shuffle: !target?.shuffle },
    setRepeat: { repeat: arg },
    // Weiter und Zurück: Stelle auf 0, bei Weiter gleich der nächste Titel (optimisticStep)
    next: optimisticStep(target, name),
    previous: optimisticStep(target, name),
    load: chosen && { playing: arg.playing, position: arg.position, track: { name: chosen.name, artist: chosen.artist, album: chosen.album, imageId: chosen.imageId, id: chosen.id, albumId: chosen.albumId, artistId: chosen.artistId }, origin: arg.origin || null },
  }[name] || optimisticQueue(target, name, arg);
  if (guess) {
    // Beim Umziehen (load) wird nicht gehalten: castTo wartet dort auf die echte Meldung des Geräts
    if (name === 'load') holds.delete(id);
    else holds.set(id, addHold(holds.get(id), guess, Date.now()));
    set({ others: snapshot.others.map((device) => (device.id === id ? { ...device, ...guess } : device)) });
  }
  // Die laufende Abfrage kennt den Befehl noch nicht: Ihr Ergebnis soll die Anzeige nicht zurückwerfen
  listTurn += 1;
  try {
    await api(`/music/devices/${id}/cmd`, { method: 'POST', body: arg === undefined ? { name } : { name, arg } });
  } catch (err) {
    // Nicht angekommen: kein Vorgriff mehr, die Anzeige zeigt wieder, was dort wirklich ist
    holds.delete(id);
    await refreshDevices();
    // Der ältere Dienst kennt den neuen Befehl nicht und antwortet mit 400
    if (NEWER.has(name) && err.status === 400) throw new Error(UPDATE_TEXT);
    throw err;
  }
  settle();
}

// ── Fernbedienung ────────────────────────────────────────────
// auto: Man hat das Gerät nicht gewählt, sondern gesteuert, was dort ohnehin lief
export const connectDevice = (id, { auto = false } = {}) => {
  if (snapshot.target !== id) set({ target: id, auto });
  else if (!auto && snapshot.auto) set({ auto: false });
};
export const disconnectDevice = () => {
  lastFollowed = null;
  if (snapshot.target) set({ target: null, auto: false });
};

// Wessen Wiedergabe die Benachrichtigung am Handy zeigt: das aktive andere Gerät, auch wenn es dort inzwischen pausiert
// (bis autoExpired). Ohne Netz bleibt der letzte Stand kurz stehen, denn im Hintergrund darf Android die Benachrichtigung
// nicht neu starten.
const OFFLINE_MS = 2 * 60000;
let lastFollowed = null;
export function followed() {
  if (player()?.playing?.()) return (lastFollowed = null);
  const now = steered();
  if (now?.track) return (lastFollowed = autoExpired(now) ? null : now);
  if (!lastFollowed) return null;
  if (snapshot.failed) return Date.now() - snapshot.listedAt < OFFLINE_MS ? lastFollowed : (lastFollowed = null);
  const device = snapshot.others.find((other) => other.id === lastFollowed.id);
  return (lastFollowed = device?.track && !autoExpired(device) ? device : null);
}
export const useFollowed = () => useSyncExternalStore(subscribe, followed);

// Ein Befehl an das aktive Gerät. Wer es steuert, bleibt mit ihm verbunden, auch nach „Pause“
export function steer(id, name, arg) {
  connectDevice(id, { auto: true });
  return sendToDevice(id, name, arg).catch((err) => notice(friendly(err, 'Das Gerät antwortet nicht.'), 2500));
}

// Wo spielt, was man hier wählt? Wie bei Spotify auf dem aktiven Gerät: dem gewählten, sonst dem, das gerade spielt.
const steeredId = () => snapshot.target || steered()?.id || null;
// Ist die Liste zu alt (die App kam eben erst nach vorn), weiß dieses Gerät noch nicht, ob woanders etwas läuft
const FRESH_MS = 20000;
const LOOK_MS = 1500;
export const lookFirst = () => !snapshot.target && !player()?.playing?.() && snapshot.available !== false && !snapshot.failed && Date.now() - snapshot.listedAt > FRESH_MS && navigator.onLine !== false;
let lookTurn = 0;
// Erst nachsehen (höchstens LOOK_MS), dann start(). Wählt man inzwischen etwas anderes, gilt nur das Letzte.
export function afterLook(start) {
  const turn = ++lookTurn;
  Promise.race([refreshDevices(), sleep(LOOK_MS)]).finally(() => turn === lookTurn && start());
}

// Eine hier gewählte Reihe auf dem aktiven Gerät abspielen. false: Dieses Gerät ist das aktive, also hier spielen.
// here: spielt sie hier, falls der Befehl nicht ankommt
export function playOnTarget({ queue, index, origin }, here) {
  const id = steeredId();
  if (!id) return false;
  connectDevice(id, { auto: true });
  sendToDevice(id, 'load', { queue, index, position: 0, playing: true, ...(origin && { origin }) }).catch((err) => {
    disconnectDevice();
    notice(err.status === 404 && here ? 'Das andere Gerät ist nicht mehr da. Spielt jetzt hier.' : friendly(err, 'Das Gerät antwortet nicht.'), 3000);
    if (err.status === 404) here?.();
  });
  return true;
}

// "Als Nächstes spielen" und "Ans Ende der Warteschlange" auf einem anderen Gerät. map macht aus einem Titel das,
// was verschickt wird, oder null (Spotify-Titel gehen nicht mit). Meldet selbst per Hinweis, was daraus wurde.
const QUEUE_SEND_LIMIT = 100;
export async function queueOnDevice(id, where, tracks, map) {
  const { tracks: list, skipped } = prepareQueueTracks(tracks, map, QUEUE_SEND_LIMIT);
  if (!list.length) return notice('Spotify-Titel lassen sich nicht auf ein anderes Gerät schicken.', 3000);
  const device = snapshot.others.find((other) => other.id === id);
  // Ein Gerät mit Titel, das keine Warteschlange meldet, hat eine ältere App und würde den Befehl übergehen
  if (device?.track && !Array.isArray(device.upcoming)) return notice(UPDATE_TEXT, 3000);
  try {
    await sendToDevice(id, where === 'next' ? 'queueNext' : 'queueAdd', { tracks: list });
    notice(`Auf ${device?.name || 'dem anderen Gerät'} ${where === 'next' ? 'als Nächstes' : 'ans Ende der Warteschlange'}${skipped ? ' (ohne Spotify-Titel)' : ''}`, 2500);
  } catch (err) {
    notice(friendly(err, 'Das Gerät antwortet nicht.'), 3000);
  }
}

// Ist ein anderes Gerät das aktive, landen die Titel dort. false: hier einreihen.
export function queueOnTarget(where, tracks, map) {
  const id = steeredId();
  if (!id) return false;
  queueOnDevice(id, where, tracks, map);
  return true;
}

// ── Wiedergabe umziehen ──────────────────────────────────────
let lastLoadAt = 0;
// Nach einem Befehl zweimal nachsehen: gleich (das Gerät hat meist schon reagiert) und noch einmal zur Sicherheit
const SETTLE_AFTER = [350, 1200];
function settle() {
  (sendToDevice.timers || []).forEach(clearTimeout);
  sendToDevice.timers = SETTLE_AFTER.map((wait) => setTimeout(refreshDevices, wait));
}

// So oft wird beim Umziehen nachgesehen, ob das Ziel schon spielt. Das Ziel meldet sich sofort (app:player-state); kurz
// gehalten, damit beide Geräte nicht hörbar gleichzeitig spielen (vorher 700 ms, ein kurzes Echo).
const HANDOVER_STEP = 150;

// Die Wiedergabe dieses Geräts auf ein anderes umziehen. Wirft einen Error mit Text für die Oberfläche, wenn
// es nicht geklappt hat; dann läuft es hier unverändert weiter.
export async function castTo(id) {
  const p = player();
  const data = p?.snapshot?.();
  if (!data) throw new Error(p?.state?.()?.track ? 'Spotify-Titel lassen sich nicht auf ein anderes Gerät mitnehmen.' : 'Hier läuft nichts zum Mitnehmen.');
  const target = snapshot.others.find((device) => device.id === id)?.name || 'Das andere Gerät';
  const wanted = data.queue[data.index].name;
  await sendToDevice(id, 'load', { ...data, playing: true });
  // Erst anhalten, wenn das Ziel den Titel wirklich spielt: Der Befehl wartet dort, bis die App ihn abholt
  for (let waited = 0; waited < 8000; waited += HANDOVER_STEP) {
    await sleep(HANDOVER_STEP);
    await refreshDevices();
    const device = snapshot.others.find((other) => other.id === id);
    if (device?.playing && device.track?.name === wanted) {
      p.pauseHere();
      settle();
      return { name: device.name };
    }
  }
  throw new Error(`${target} hat noch nicht geantwortet. Die Musik läuft hier weiter.`);
}

// Die Wiedergabe von einem Gerät auf ein drittes umziehen (beide nicht dieses): Das Quellgerät bekommt "handoff" mit der
// Kennung des Ziels und schickt seinen Stand dorthin. Danach steuert dieses Gerät das Ziel. Wirft einen Error mit
// Text für die Oberfläche, wenn es nicht geklappt hat.
export async function handoffTo(sourceId, targetId) {
  const source = snapshot.others.find((device) => device.id === sourceId);
  const wanted = source?.track?.name;
  const name = snapshot.others.find((device) => device.id === targetId)?.name || 'Das andere Gerät';
  await sendToDevice(sourceId, 'handoff', targetId);
  for (let waited = 0; waited < 9000; waited += HANDOVER_STEP) {
    await sleep(HANDOVER_STEP);
    await refreshDevices();
    const device = snapshot.others.find((other) => other.id === targetId);
    if (device?.playing && (!wanted || device.track?.name === wanted)) {
      connectDevice(targetId);
      settle();
      return { name: device.name };
    }
  }
  throw new Error(`${name} hat noch nicht geantwortet.`);
}

// Die Wiedergabe von einem anderen Gerät hierher holen: Das Quellgerät bekommt "handoff" mit unserer Kennung
export async function pullFrom(id) {
  const started = Date.now();
  await sendToDevice(id, 'handoff', deviceId);
  for (let waited = 0; waited < 9000; waited += HANDOVER_STEP) {
    await sleep(HANDOVER_STEP);
    if (lastLoadAt >= started) {
      disconnectDevice();
      settle();
      return { name: snapshot.others.find((device) => device.id === id)?.name || 'dem anderen Gerät' };
    }
  }
  await refreshDevices();
  throw new Error('Von dort kam nichts an. Läuft dort ein Spotify-Titel oder ist die App geschlossen, geht das nicht.');
}

// ── Pro Konto spielt nur ein Gerät ───────────────────────────
// Beginnt die Wiedergabe hier, halten die anderen Geräte an. Das macht das startende Gerät selbst, darum
// greift es, sobald dieses Gerät die neue Version hat; der Dienst bleibt unverändert.
async function takeOver() {
  // Wer hier selbst abspielt, steuert kein anderes Gerät mehr
  disconnectDevice();
  await refreshDevices();
  await Promise.all(snapshot.others.filter((device) => device.playing).map((device) => sendToDevice(device.id, 'pause').catch(() => {})));
}

// ── Stelle übernehmen ────────────────────────────────────────
// Wie bei Spotify ist das Gerät aktiv, das zuletzt gespielt hat. Dieses Gerät merkt sich, wann es zuletzt gespielt
// hat (auch über einen Neustart); der Dienst kennt es für die anderen (playedAgo in der Geräteliste).
const PLAYED_KEY = 'musikapp.lastPlayedAt';
let lastPlayedAt = Number(read(PLAYED_KEY)) || 0;
let savedPlayedAt = lastPlayedAt;
function notePlayed() {
  lastPlayedAt = Date.now();
  // Nicht bei jedem Takt schreiben
  if (lastPlayedAt - savedPlayedAt < 10000) return;
  savedPlayedAt = lastPlayedAt;
  // Ohne Speicher gilt es bis zum Neuladen
  storeText(PLAYED_KEY, String(lastPlayedAt));
}
// Befehle von außen dürfen keine Übernahme auslösen: Solange ein solcher Befehl läuft (oder hier selbst
// weitergespielt wird), steht das hier höher als 0
let outside = 0;
// Pause zwischen zwei Befehlen, die zusammen ankommen: Zeit zum Zeichnen und für das Ereignis des Audio-Elements
const COMMAND_GAP = 50;
let claiming = false;
// Wird vom Player aufgerufen, wenn der Nutzer hier von pausiert auf Play drückt, noch bevor etwas anspielt.
// true: Der Stand eines anderen Geräts wird geholt (das übernimmt die Wiedergabe); false: hier ganz normal abspielen.
export function claimStand() {
  if (outside || claiming) return false;
  const { others, listedAt } = snapshot;
  const device = standToTake(others, lastPlayedAt ? Date.now() - lastPlayedAt : null, listedAt ? Date.now() - listedAt : 0);
  if (!device) return false;
  claiming = true;
  notice(`Holt den Stand von ${device.name}`, 2500);
  pullFrom(device.id)
    .catch((err) => {
      // Ging es nicht, spielt dieses Gerät wie gewünscht seinen eigenen Stand
      notice(friendly(err, 'Das hat nicht geklappt.'), 3500);
      outside += 1;
      try {
        player()?.toggle();
      } finally {
        outside -= 1;
      }
    })
    .finally(() => {
      claiming = false;
    });
  return true;
}

// ── Dieses Gerät melden und Befehle ausführen ────────────────
function run(command) {
  outside += 1;
  try {
    runCommand(command);
  } finally {
    outside -= 1;
  }
}
function runCommand({ name, arg }) {
  const p = player();
  if (!p) return;
  if (name === 'load') {
    if (p.load(arg)) {
      lastLoadAt = Date.now();
      // Wer eine spielende Wiedergabe geschickt bekommt, ist jetzt das aktive Gerät, auch wenn der Browser das
      // Abspielen erst nach einem Tipp erlaubt
      if (arg?.playing) notePlayed();
    }
  } else if (name === 'handoff') {
    // Wer die Wiedergabe holen will, nennt sich: Der Stand geht dorthin
    castTo(arg).catch(() => {});
  } else if (name === 'pause') {
    if (p.playing()) p.toggle();
  } else if (name === 'play') {
    if (!p.playing()) p.toggle();
  } else if (name === 'next' || name === 'previous') p[name]();
  else if (name === 'setVolume' || name === 'seek') p.command(name, arg);
  // Warteschlange und Modi: Der Player prüft und führt aus (ältere Apps übergehen diese Befehle einfach)
  else if (name === 'toggleShuffle') p.command('shuffle');
  else if (name === 'queueNext' || name === 'queueAdd' || name === 'setRepeat' || name === 'jumpTo' || name === 'removeFromQueue' || name === 'moveInQueue' || name === 'clearQueue') p.command(name, arg);
}

// Läuft, solange die App offen ist. watchers: Fenster, Player oder Leiste sind zu sehen, dann öfter nachsehen (alle 1,5 s).
// Mehrere Ansichten können gleichzeitig genau hinsehen (Fenster, Player, Leiste): Es zählt, wie viele es sind.
let watchers = 0;
export const watchDevicesClosely = (on) => {
  watchers = Math.max(0, watchers + (on ? 1 : -1));
  // Beim Öffnen des Fensters sofort alles neu versuchen, auch wenn der Dienst eben noch gefehlt hat
  if (on && !document.hidden) {
    misses = 0;
    nudge();
    refreshDevices();
  }
};
// Genau hinsehen, solange active gilt und die App zu sehen ist (am Handy im Hintergrund kostet es nur Akku)
export function useWatchDevices(active) {
  useEffect(() => {
    if (!active) return undefined;
    let on = false;
    const sync = () => {
      const want = !document.hidden;
      if (want === on) return;
      on = want;
      watchDevicesClosely(want);
    };
    sync();
    document.addEventListener('visibilitychange', sync);
    return () => {
      document.removeEventListener('visibilitychange', sync);
      if (on) watchDevicesClosely(false);
    };
  }, [active]);
}

export function startDevices() {
  let stopped = false;
  let reported = null; // { key, position, at }
  let registered = false;

  const state = () => player()?.state?.() ?? null;
  // Ein älterer Dienst kennt "idle" nicht und behandelt ein Gerät ohne Titel als abgemeldet: Dann nicht ständig neu melden
  let idleOffUntil = 0;
  // Nur Handy und Tablet sparen im Hintergrund Akku. Die Desktop-App (Tray, minimiert) meldet sich weiter und wartet
  // weiter auf Befehle, sonst ließe sich pausierte Musik vom Handy nicht fortsetzen.
  // Läuft woanders etwas, das dieses Gerät steuert, bleibt es wach genug für die Benachrichtigung (RemoteNotification)
  const following = () => isNative && Boolean(followed());
  const dozing = () => isNative && document.hidden && !state()?.playing && !following();
  // Meldungen nacheinander: Zwei gleichzeitige PUTs könnten in falscher Reihenfolge ankommen (alter Stand gewinnt)
  let reporting = Promise.resolve();
  const report = (force = false) => (reporting = reporting.then(() => reportNow(force)).catch(() => {}));
  async function reportNow(force) {
    const now = state();
    // Der Player ist noch nicht da
    if (!now) return;
    const idle = !now.track;
    // Handy im Hintergrund ohne Wiedergabe (Bildschirm aus, Musik pausiert): ohne Titel nichts melden, das spart
    // Funk und Akku. Mit geladenem Titel nur noch alle 45 s, damit das Gerät in der Liste der anderen bleibt
    // (der Dienst vergisst es nach 60 s) und sich die Musik von dort fortsetzen lässt. Beim Zurückkehren sofort melden.
    if (!force && dozing()) {
      if (idle) return;
      if (reported && Date.now() - reported.at < 45000) return;
    }
    if (idle && Date.now() < idleOffUntil) return;
    // Der eigene Name gehört in den Schlüssel, damit eine Umbenennung neu gemeldet wird
    // Die Warteschlange zählt nur über eine kurze Signatur (Länge und erste Kennungen), Modi ganz
    const key = idle ? `idle|${now.volume}|${ownName}` : [ownName, now.track.name, now.track.artist, now.playing, now.volume, Math.round(now.duration || 0), now.shuffle, now.repeat, now.origin?.id || now.origin?.name, queueSignature(now.upcoming)].join('|');
    // Wo der Titel nach der letzten Meldung jetzt stehen müsste: Weicht es ab, wurde gespult
    const expected = reported ? reported.position + (reported.playing ? (Date.now() - reported.at) / 1000 : 0) : null;
    const jumped = !idle && expected !== null && Math.abs(expected - now.position) > 3;
    // Auch unverändert alle 20 s melden, sonst gilt das Gerät nach 60 s als weg
    if (!force && reported && reported.key === key && !jumped && Date.now() - reported.at < 20000) return;
    reported = { key, position: idle ? 0 : now.position, playing: idle ? false : now.playing, at: Date.now() };
    try {
      await api(`/music/devices/${deviceId}`, { method: 'PUT', body: { name: ownName, kind: deviceKind, ...(deviceIsTablet && { tablet: true }), state: idle ? { track: null, volume: now.volume } : now } });
      registered = true;
      misses = 0;
    } catch (err) {
      registered = false;
      // Ohne Dienst lohnt die nächste Meldung erst später (15 s, dann wachsend); sonst nach den üblichen 20 s.
      // reported.at liegt dann so weit in der Zukunft, dass die 20 s (im Hintergrund 45 s) erst danach ablaufen.
      if (err.status === 409) {
        misses += 1;
        reported.at = Date.now() + backoff() - 20000;
      }
    }
  }
  // "Nochmal versuchen" und das Öffnen des Fensters: nicht auf die Wartezeit warten
  nudge = () => {
    reported = null;
    idleOffUntil = 0;
    report(true);
  };

  const reporter = setInterval(() => report(), 2000);
  // Änderung hier (Pause, Titel, Lautstärke, Spulen): gleich melden, nicht erst beim nächsten Takt. So sehen die anderen
  // Geräte sie nach Sekundenbruchteilen statt nach bis zu 2 s. Kurz gesammelt, damit ein Titelwechsel nur einmal zählt;
  // report() vergleicht selbst, ob sich für die anderen etwas geändert hat.
  let soon = 0;
  const changed = () => {
    clearTimeout(soon);
    soon = setTimeout(() => report(), 60);
  };
  window.addEventListener('app:player-state', changed);
  // Spulen ändert keinen Zustand des Players, nur die Stelle des Audio-Elements (Ereignis an <audio>, darum im Einfangen)
  document.addEventListener('seeked', changed, true);
  const startedHere = createStartDetector();
  const claimer = setInterval(() => {
    const now = state();
    if (now?.playing) notePlayed();
    if (now && startedHere(Boolean(now.playing), Date.now())) takeOver();
  }, 1000);

  // Auf Befehle warten: Die Anfrage bleibt beim Dienst offen, bis einer kommt (höchstens 25 s)
  (async () => {
    // Die Dauer-Anfrage belegt eine der wenigen Verbindungen zum Server: erst nach dem ersten Bildschirm. Die Geräteliste
    // (refreshDevices) bleibt früh, denn MX Connect braucht sie schon beim ersten Abspielen (lookFirst).
    await afterFirstScreen();
    await sleep(800);
    // Höchste ausgeführte Befehlsnummer: geht als Quittung mit der nächsten Anfrage mit. Der Dienst hebt Befehle bis
    // dahin auf und schickt sie nach einer still abgerissenen Verbindung noch einmal; doppelte fallen hier heraus.
    let acked = 0;
    // Was bis hierher woanders begonnen hat, weckt keine Anfrage mehr: einmal nachsehen (sonst erst nach bis zu 15 s)
    if (!document.hidden) refreshDevices();
    while (!stopped) {
      // Am Handy im Hintergrund pausiert ohne Titel ruht das Warten (es gäbe nichts fortzusetzen). Mit Titel wartet es
      // weiter, damit der PC die Musik dort fortsetzen kann, auch bei ausgeschaltetem Bildschirm.
      if (!registered || (dozing() && !state()?.track)) {
        await sleep(document.hidden ? 5000 : 2000);
        continue;
      }
      try {
        const { commands } = await api(`/music/devices/${deviceId}/wait?ack=${acked}`);
        if (stopped) return;
        const fresh = (commands || []).filter((command) => !Number.isSafeInteger(command.seq) || command.seq > acked);
        for (const command of commands || []) if (Number.isSafeInteger(command.seq)) acked = Math.max(acked, command.seq);
        if (fresh.length) {
          // Einer nach dem anderen: Der Player rechnet mit dem zuletzt gezeichneten Stand. Dreimal schnell „Weiter“ kam sonst
          // gemeinsam an und sprang nur einen Titel weit.
          await inOrder(fresh, run, () => sleep(COMMAND_GAP));
          // Der Befehl braucht einen Augenblick, bis er im Stand ankommt
          await sleep(250);
          await report(true);
        } else if (!document.hidden || following()) {
          // Leer zurück: Auf einem anderen Gerät hat sich etwas getan (oder 25 s sind um), gleich nachsehen. So weiß dieses
          // Gerät schon, dass woanders gespielt wird, wenn man hier etwas wählt. Im Hintergrund ist das der verlässliche
          // Takt, denn Zeitgeber bremst Android dort.
          await refreshDevices();
        }
      } catch (err) {
        // 404: Der Dienst hat dieses Gerät vergessen (Neustart), also neu melden
        if (err.status === 404) {
          registered = false;
          reported = null;
          if (!state()?.track) idleOffUntil = Date.now() + 5 * 60000;
        }
        if (err.status === 409) misses += 1;
        if (document.hidden && following()) await refreshDevices();
        await sleep(err.status === 409 ? backoff() : err.status === 404 ? 500 : 15000);
      }
    }
  })();

  // Was auf den anderen Geräten läuft: nur nachsehen, solange die App zu sehen ist. Ein kurzer Takt (halbe Sekunde), der
  // prüft, ob die nächste Abfrage fällig ist; so greift ein Wechsel (Fenster offen, Dienst gefunden) sofort.
  let looked = 0;
  const look = (force) => {
    if (stopped || document.hidden) return;
    // Fehlt der Dienst, wird schnell erneut versucht (nicht erst nach Minuten); bei offenem Fenster alle 8 s
    const every = snapshot.available === false ? (watchers ? 8000 : backoff()) : watchers ? 1500 : 15000;
    if (!force && Date.now() - looked < every) return;
    looked = Date.now();
    refreshDevices();
  };
  const lister = setInterval(look, 500);
  const onVisible = () => {
    // Wechsel in den Hintergrund: letzten Stand melden. Zurück in der App: sofort wieder anmelden (am Handy wurde
    // im Hintergrund kaum gemeldet) und nachsehen.
    report(true);
    look(true);
  };
  document.addEventListener('visibilitychange', onVisible);

  // Beim Schließen der App abmelden, damit das Gerät nicht noch eine Minute als Ziel dasteht. keepalive lässt die
  // Anfrage das Schließen überleben. In der Handy-App gibt es keinen Server dazwischen; dort verschwindet das
  // Gerät nach 60 s von selbst.
  const leave = () => {
    if (!registered || isNative) return;
    registered = false;
    reported = null;
    try {
      fetch(`/api/music/devices/${deviceId}`, { method: 'PUT', keepalive: true, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ leave: true }) }).catch(() => {});
    } catch {
      // Geht es nicht, räumt der Dienst nach 60 s auf
    }
  };
  window.addEventListener('pagehide', leave);

  return () => {
    stopped = true;
    nudge = () => {};
    clearInterval(reporter);
    clearTimeout(soon);
    window.removeEventListener('app:player-state', changed);
    document.removeEventListener('seeked', changed, true);
    clearInterval(claimer);
    clearInterval(lister);
    document.removeEventListener('visibilitychange', onVisible);
    window.removeEventListener('pagehide', leave);
  };
}
