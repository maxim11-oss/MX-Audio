import { useEffect } from 'react';
import { api, friendly, isNative } from './api.js';
import { createStore } from './createStore.js';
import { activeDevice, addHold, applyHold, autoExpired, createStartDetector, inOrder, keepSame, optimisticQueue, optimisticStep, prepareQueueTracks, queueSignature, standToTake } from './devicesClaim.js';
import { forget, storeText, storedText } from './player/storage.js';
import { notice } from './toast.js';
import { isTablet } from './tablet.js';
import { createPause, createTakt } from './takt.js';
import { randomId, sleep } from './util.js';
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
    id = randomId();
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
const ownName = createStore(cleanName(read(NAME_KEY)) || defaultDeviceName);
export const getDeviceName = ownName.get;
export const useDeviceName = () => ownName.use();
// Leer = Standardname. Meldet den neuen Namen sofort dem Dienst.
export function setDeviceName(value) {
  const next = cleanName(value) || defaultDeviceName;
  if (next === getDeviceName()) return;
  ownName.set(next);
  // Ohne Speicher gilt der Name bis zum Neuladen
  if (next === defaultDeviceName) forget(NAME_KEY);
  else storeText(NAME_KEY, next);
  nudge();
}

// ── Was die Oberfläche sieht ─────────────────────────────────
// available: null = noch offen, false = der Dienst fehlt oder ist zu alt (oder die Anmeldung war noch nicht fertig)
// failed: die letzte Abfrage ging nicht durch (offline, Zeitüberschreitung), der Dienst selbst ist nicht schuld
// target: Kennung des Geräts, das man gewählt hat; solange spielt eine Titelwahl dort (Fernbedienung)
// auto: nicht im Fenster gewählt, sondern von selbst verbunden, weil dort gerade gespielt wurde (autoExpired)
const store = createStore({ others: [], available: null, failed: false, target: null, auto: false, listedAt: 0 });
const set = (patch) => store.set({ ...store.get(), ...patch });
export const useDevices = () => store.use();

const player = () => window.musikapp;

// Das andere Gerät, das gerade das aktive ist (gewählt, oder es spielt und hier läuft nichts). Was Leiste und Player zeigen.
export const steered = () => activeDevice(store.get().others, store.get().target, Boolean(player()?.playing?.()));
// Dasselbe für die Oberfläche, aber nur ein Wert davon: Wer ihn liest, zeichnet nicht bei jeder Abfrage neu
export function useSteered(select) {
  return store.use(() => {
    const device = steered();
    return device ? select(device) : undefined;
  });
}

// Nach einem 409 (Dienst nicht gefunden) schnell wieder versuchen, dann immer seltener: 15 s, 30 s, 1 min … höchstens 5 min.
// Der Zähler gilt für Abfrage, Melden und Warten gemeinsam und beginnt mit jedem Erfolg und jedem "Nochmal versuchen" neu.
// War der Dienst eben noch da (Neustart, Aussetzer), lohnt es sich gleich wieder: alle 3 s, bis RECENT_MS um ist.
const RECENT_MS = 3 * 60000;
let misses = 0;
const backoff = () => (Date.now() - store.get().listedAt < RECENT_MS ? 3000 : Math.min(5 * 60000, 15000 * 2 ** Math.max(0, misses - 1)));
// Nach einem Netzfehler erst schnell, dann seltener wieder versuchen: 1 s, 2 s, 4 s, 8 s, höchstens 15 s
const retryAfter = (fails) => Math.min(15000, 1000 * 2 ** Math.max(0, fails - 1));
// Setzt die Wartezeit zurück und lässt das Melden sofort neu versuchen (startDevices hängt die Funktion ein)
let nudge = () => {};
// Verschiebt den nächsten Blick auf die Geräteliste, wenn sich etwas geändert hat (startDevices hängt die Funktion ein)
let replan = () => {};
// Meldet dieses Gerät jetzt (liefert das Ende der Meldung) und öffnet die Dauer-Anfrage neu (startDevices hängt beide ein)
let reportNew = async () => {};
let renewWait = () => {};
// Zeitgrenzen der Anfragen in ms. Sie gelten am Handy nur, wenn sie hier stehen (api.js): Nach einem Funkwechsel bekommt eine
// Anfrage manchmal nie eine Antwort. Vorher blieb dann die Schlange der Meldungen für immer stehen, das Handy verschwand bei
// den anderen, und Holen und Schicken gingen bis zum Neustart der App nicht mehr. WAIT: Der Dienst antwortet nach 25 s.
const LIST_LIMIT = 6000;
const REPORT_LIMIT = 6000;
const SEND_LIMIT = 5000;
const WAIT_LIMIT = 32000;
// Beginn der letzten Abfrage der Geräteliste, egal von wem: Wer gerade erst gefragt hat, muss nicht gleich noch einmal
let lookedAt = 0;
// Eine Dauer-Anfrage (wait) ist beim Dienst offen und die vorige lief ruhig bis zum Ende: Sie kommt sofort zurück, wenn
// woanders etwas beginnt oder anhält. Nach einer Lücke (Start, Fehler, mehrere Wechsel kurz nacheinander) kann eine
// Änderung zwischen zwei Anfragen gefallen sein; dann gilt der kürzere Takt.
let listening = false;

let listTurn = 0;
// Vorgriffe auf Befehle, die das Gerät noch nicht bestätigt hat (applyHold), je Gerät
const holds = new Map();
// Frisch abgefragte Geräte mit den offenen Vorgriffen; Titel und Warteschlange behalten ihr Objekt, wenn sie gleich sind
function settled(list) {
  const now = Date.now();
  return list.map((raw) => {
    const { device, hold } = applyHold(raw, holds.get(raw.id), now);
    if (!hold) holds.delete(raw.id);
    return keepSame(device, store.get().others.find((old) => old.id === raw.id));
  });
}
// Ein Aussetzer beim Nachsehen leert die Liste nicht gleich: So lange bleibt der letzte Stand stehen. Sonst sprang die
// Leiste bei jeder verlorenen Abfrage auf den eigenen, alten Titel, und Play spielte hier statt am anderen Gerät.
const KEEP_MS = 20000;
let listFails = 0;
// Das verbundene Gerät war plötzlich weg (Dienst neu gestartet, Gerät im Funkloch): Kommt es bald wieder und hat man hier
// nichts anderes getan, gilt die Verbindung weiter. { id, auto, at }
const RETURN_MS = 30000;
let lost = null;
// Liefert die Liste, wie der Dienst sie gerade gemeldet hat (ohne Vorgriffe), oder null, wenn die Abfrage nicht durchging
export async function refreshDevices() {
  const turn = ++listTurn;
  lookedAt = Date.now();
  try {
    const data = await api(`/music/devices?self=${deviceId}`, { timeout: LIST_LIMIT });
    const list = data.devices || [];
    if (turn !== listTurn) return list;
    misses = 0;
    listFails = 0;
    const others = settled(list);
    // Ist das gewählte Gerät nicht mehr da, endet die Verbindung
    const chosen = others.find((device) => device.id === store.get().target);
    const gone = store.get().target && (!chosen || (store.get().auto && autoExpired(chosen)));
    // Spielt ein anderes Gerät und hier nichts, ist es das aktive (wie bei Spotify): Es bleibt in Leiste und großem
    // Player, auch wenn es dort pausiert wird, und lässt sich von hier fortsetzen (bis autoExpired). Vorher verschwand es
    // mit der Pause am PC, und am Handy stand wieder der eigene, alte Titel.
    const playingThere = (!store.get().target || gone) && !player()?.playing?.() && others.find((device) => device.playing && device.track);
    if (gone && !chosen) lost = { id: store.get().target, auto: store.get().auto, at: Date.now() };
    const back = lost && !store.get().target && !player()?.playing?.() && Date.now() - lost.at < RETURN_MS && others.find((device) => device.id === lost.id);
    const next = back ? { target: lost.id, auto: lost.auto } : playingThere ? { target: playingThere.id, auto: true } : gone ? { target: null, auto: false } : {};
    if (next.target) lost = null;
    set({ others, available: true, failed: false, listedAt: Date.now(), ...next });
    return list;
  } catch (err) {
    if (turn !== listTurn) return null;
    listFails += 1;
    if (err.status === 409) misses += 1;
    // Eben ging es noch: Stand stehen lassen und gleich wieder versuchen (look)
    if (Date.now() - store.get().listedAt < KEEP_MS) {
      set({ failed: true });
      return null;
    }
    // 409: Dienst fehlt oder kennt die Geräte nicht. Alles andere (offline, Zeitüberschreitung) geht vorbei.
    if (err.status === 409) set({ others: [], available: false, failed: false });
    else set({ others: [], failed: true });
    return null;
  } finally {
    replan();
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
// ttl: So lange (ms) darf der Befehl im Dienst auf das Gerät warten, danach verfällt er (ältere Dienste: 60 s)
export async function sendToDevice(id, name, arg, ttl) {
  const chosen = name === 'load' ? arg.queue[arg.index] : null;
  const target = store.get().others.find((device) => device.id === id);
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
    load: chosen && { playing: arg.playing, position: arg.position, track: { name: chosen.name, artist: chosen.artist, album: chosen.album, imageId: chosen.imageId, id: chosen.id, albumId: chosen.albumId, artistId: chosen.artistId }, origin: arg.origin || null, ...(typeof arg.shuffle === 'boolean' && { shuffle: arg.shuffle }), ...(arg.repeat && { repeat: arg.repeat }) },
  }[name] || optimisticQueue(target, name, arg);
  if (guess) {
    // Beim Umziehen (load) wird nicht gehalten: castTo wartet dort auf die echte Meldung des Geräts
    if (name === 'load') holds.delete(id);
    else holds.set(id, addHold(holds.get(id), guess, Date.now()));
    set({ others: store.get().others.map((device) => (device.id === id ? { ...device, ...guess } : device)) });
  }
  // Die laufende Abfrage kennt den Befehl noch nicht: Ihr Ergebnis soll die Anzeige nicht zurückwerfen
  listTurn += 1;
  try {
    await api(`/music/devices/${id}/cmd`, { method: 'POST', timeout: SEND_LIMIT, body: { name, ...(arg !== undefined && { arg }), ...(ttl && { ttl }) } });
  } catch (err) {
    // Nicht angekommen: kein Vorgriff mehr, die Anzeige zeigt wieder, was dort wirklich ist
    holds.delete(id);
    if (!(await refreshDevices()) && target) set({ others: store.get().others.map((device) => (device.id === id ? target : device)) });
    // Der ältere Dienst kennt den neuen Befehl nicht und antwortet mit 400
    if (NEWER.has(name) && err.status === 400) throw new Error(UPDATE_TEXT);
    throw err;
  }
  settle();
}

// ── Fernbedienung ────────────────────────────────────────────
// auto: Man hat das Gerät nicht gewählt, sondern gesteuert, was dort ohnehin lief
export const connectDevice = (id, { auto = false } = {}) => {
  lost = null;
  if (store.get().target !== id) set({ target: id, auto });
  else if (!auto && store.get().auto) set({ auto: false });
};
export const disconnectDevice = () => {
  lastFollowed = null;
  lost = null;
  if (store.get().target) set({ target: null, auto: false });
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
  if (store.get().failed) return Date.now() - store.get().listedAt < OFFLINE_MS ? lastFollowed : (lastFollowed = null);
  const device = store.get().others.find((other) => other.id === lastFollowed.id);
  return (lastFollowed = device?.track && !autoExpired(device) ? device : null);
}
export const useFollowed = () => store.use(followed);

// Ein Befehl an das aktive Gerät. Wer es steuert, bleibt mit ihm verbunden, auch nach „Pause“
export function steer(id, name, arg) {
  connectDevice(id, { auto: true });
  return sendToDevice(id, name, arg).catch((err) => notice(friendly(err, 'Das Gerät antwortet nicht.'), 2500));
}

// Wo spielt, was man hier wählt? Wie bei Spotify auf dem aktiven Gerät: dem gewählten, sonst dem, das gerade spielt.
const steeredId = () => store.get().target || steered()?.id || null;
// Ist die Liste zu alt (die App kam eben erst nach vorn), weiß dieses Gerät noch nicht, ob woanders etwas läuft
const FRESH_MS = 20000;
// Mit offener Dauer-Anfrage hält die Liste länger: Beginnt woanders etwas, wird sofort nachgesehen (höchstens 25 s offen)
const LISTENING_MS = 30000;
const LOOK_MS = 1500;
export const lookFirst = () => !store.get().target && !player()?.playing?.() && store.get().available !== false && !store.get().failed && Date.now() - store.get().listedAt > (listening ? LISTENING_MS : FRESH_MS) && navigator.onLine !== false;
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
  const device = store.get().others.find((other) => other.id === id);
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
// Zählt angekommene Wiedergaben (Befehl load); eine Uhrzeit wäre nach dem Stellen der Uhr falsch
let loadCount = 0;
// Nach einem Befehl zweimal nachsehen: gleich (das Gerät hat meist schon reagiert) und noch einmal zur Sicherheit
const SETTLE_AFTER = [350, 1200];
function settle() {
  (sendToDevice.timers || []).forEach(clearTimeout);
  sendToDevice.timers = SETTLE_AFTER.map((wait) => setTimeout(refreshDevices, wait));
}

// So oft wird beim Umziehen nachgesehen, ob das Ziel schon spielt. Das Ziel meldet sich sofort (app:player-state); kurz
// gehalten, damit beide Geräte nicht hörbar gleichzeitig spielen (vorher 700 ms, ein kurzes Echo).
const HANDOVER_STEP = 150;

// So lange wartet das Umziehen auf das Ziel. Danach verfällt der Befehl auch beim Dienst: Ein Gerät, das erst später
// aufwacht, soll nicht unverhofft losspielen, wenn hier längst „hat nicht geantwortet“ stand.
const CAST_MS = 8000;
const PULL_MS = 9000;
// Meldet die Quelle ihren Titel ohne Kennung (Spotify, Datei auf dem PC), kommt fast sicher nichts: nur kurz warten
const patience = (source, ms) => (source?.track && !source.track.id ? 3000 : ms);

// Sieht nach, bis done(Liste) etwas liefert, höchstens ms lang (nach der Uhr: ohne Netz hängt jede Abfrage für sich).
// Es zählt nur, was der Dienst meldet, nie der eigene Vorgriff: Sonst hielt die Musik hier an, bevor sie dort lief.
async function lookUntil(ms, done) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    await sleep(HANDOVER_STEP);
    const list = await Promise.race([refreshDevices(), sleep(Math.max(0, end - Date.now())).then(() => null)]);
    const result = list && done(list);
    if (result) return result;
  }
  return null;
}

// Ein Umzugsbefehl darf an einem Aussetzer (Dienst startet neu, Gerät meldet sich gerade neu, Funkloch) nicht scheitern:
// noch einmal versuchen, höchstens SEND_AGAIN_MS lang. Doppelt angekommen schadet er nicht, der jüngere ersetzt den älteren.
const SEND_AGAIN_MS = 5000;
async function sendMove(id, name, arg, ttl) {
  const end = Date.now() + SEND_AGAIN_MS;
  for (;;) {
    try {
      return await sendToDevice(id, name, arg, ttl);
    } catch (err) {
      // 400 beim Holen: Der Dienst kennt das Ziel noch nicht (dieses Gerät meldet sich gerade erst wieder)
      const passing = !err.status || err.status === 404 || err.status >= 500 || (err.status === 400 && name === 'handoff');
      if (!passing || Date.now() > end) throw err;
      await sleep(500);
    }
  }
}

// Antwortet die Quelle beim Holen nicht (App eingefroren, Deckel zu, Absturz), geht es nach ALONE_MS mit dem weiter, was sie
// zuletzt gemeldet hat: Titel, Stelle und die nächsten Titel. Ältere Apps melden keine Warteschlange: dort länger warten.
const ALONE_MS = 3500;
const aloneAfter = (source) => (Array.isArray(source?.upcoming) ? ALONE_MS : PULL_MS);
// Liefert eine Funktion, die den Stand für load zusammenstellt, oder null, wenn es nichts zu übernehmen gibt (Spotify, kein Titel)
function standOf(source) {
  const { track, upcoming, position, playing, shuffle, repeat, origin, duration } = source || {};
  if (!track?.id) return null;
  const end = duration ? duration - 1 : Infinity;
  const listedAt = store.get().listedAt;
  // Die Stelle zählt beim Übernehmen, nicht beim Nachsehen: Bis dahin lief es dort weiter
  const now = () => Math.max(0, Math.min((position || 0) + (playing ? (Date.now() - listedAt) / 1000 : 0), end));
  return () => ({
    queue: [{ ...track, durationMs: Math.round((duration || 0) * 1000) }, ...(upcoming || [])],
    index: 0,
    position: now(),
    playing: true,
    ...(typeof shuffle === 'boolean' && { shuffle }),
    ...(repeat && { repeat }),
    ...(origin && { origin }),
  });
}
// Hier ohne die Quelle übernommen: { id, until }. Kommt ihre Antwort doch noch, soll derselbe Titel nicht neu beginnen
let tookAlone = null;

// Die Wiedergabe dieses Geräts auf ein anderes umziehen. Wirft einen Error mit Text für die Oberfläche, wenn
// es nicht geklappt hat; dann läuft es hier unverändert weiter.
export async function castTo(id) {
  const p = player();
  const data = p?.snapshot?.();
  if (!data) {
    const here = p?.state?.()?.track;
    if (String(here?.id).startsWith('local:')) throw new Error('Musik von diesem PC lässt sich nicht auf ein anderes Gerät mitnehmen.');
    throw new Error(here ? 'Spotify-Titel lassen sich nicht auf ein anderes Gerät mitnehmen.' : 'Hier läuft nichts zum Mitnehmen.');
  }
  const target = store.get().others.find((device) => device.id === id)?.name || 'Das andere Gerät';
  const wanted = data.queue[data.index];
  const isWanted = (track) => Boolean(track) && (track.id ? track.id === wanted.id : track.name === wanted.name);
  const wasPlaying = p.playing();
  await sendMove(id, 'load', { ...data, playing: true }, CAST_MS);
  // Erst anhalten, wenn das Ziel den Titel wirklich spielt: Der Befehl wartet dort, bis die App ihn abholt
  let seen = null;
  const found = await lookUntil(CAST_MS, (list) => {
    seen = list.find((other) => other.id === id);
    // Abgemeldet: Der Befehl ist mit dem Gerät verschwunden, Warten hilft nicht
    if (!seen) return { gone: true };
    // Ist das Ziel schon einen Titel weiter, hat es dieses Gerät selbst angehalten (takeOver)
    return seen.playing && (isWanted(seen.track) || (wasPlaying && !p.playing())) ? { name: seen.name } : null;
  });
  if (found?.name) {
    p.pauseHere();
    settle();
    return found;
  }
  const on = p.playing() ? ' Die Musik läuft hier weiter.' : '';
  if (found?.gone) throw new Error(`${target} ist nicht mehr da.${on}`);
  // Geladen, aber still: Ein Browser darf ohne einen Tipp dort nicht abspielen
  if (isWanted(seen?.track)) throw new Error(`Tippe auf ${target} einmal auf Abspielen.${on}`);
  throw new Error(`${target} hat noch nicht geantwortet.${on}`);
}

// Die Wiedergabe von einem Gerät auf ein drittes umziehen (beide nicht dieses): Das Quellgerät bekommt "handoff" mit der
// Kennung des Ziels und schickt seinen Stand dorthin. Danach steuert dieses Gerät das Ziel. Wirft einen Error mit
// Text für die Oberfläche, wenn es nicht geklappt hat.
export async function handoffTo(sourceId, targetId) {
  const nameOf = (id) => store.get().others.find((device) => device.id === id)?.name || 'Das andere Gerät';
  const source = store.get().others.find((device) => device.id === sourceId);
  const wanted = source?.track?.name;
  const [from, name] = [nameOf(sourceId), nameOf(targetId)];
  const stand = standOf(source);
  // Weg oder stumm: Ihr gemeldeter Stand genügt
  let asked = true;
  await sendMove(sourceId, 'handoff', targetId, stand ? ALONE_MS : CAST_MS).catch((err) => {
    if (!stand) throw err;
    asked = false;
  });
  const arrived = (list) => {
    const there = list.find((other) => other.id === targetId);
    if (!there) return { gone: name };
    const old = list.find((other) => other.id === sourceId);
    // Wechselte die Quelle gerade den Titel, kommt der nächste an: Dann zählt, dass nur noch das Ziel spielt
    if (there.playing && (!wanted || there.track?.name === wanted || (source.playing && !old?.playing))) return { name: there.name };
    return old || stand ? null : { gone: from };
  };
  let found = asked && (await lookUntil(stand ? aloneAfter(source) : patience(source, PULL_MS), arrived));
  if (!found && stand) {
    await sendMove(targetId, 'load', stand(), CAST_MS);
    found = await lookUntil(CAST_MS, arrived);
    if (found?.name) sendToDevice(sourceId, 'pause').catch(() => {});
  }
  if (found?.name) {
    connectDevice(targetId);
    settle();
    return found;
  }
  if (found?.gone) throw new Error(`${found.gone} ist nicht mehr da.`);
  if (source?.track && !source.track.id) throw new Error(STUCK_TEXT(from));
  throw new Error(`${name} hat noch nicht geantwortet.`);
}
const STUCK_TEXT = (name) => `Der Titel auf ${name} lässt sich nicht mitnehmen (Spotify oder nur dort gespeichert).`;

// Die Wiedergabe von einem anderen Gerät hierher holen: Das Quellgerät bekommt "handoff" mit unserer Kennung
export async function pullFrom(id) {
  const loads = loadCount;
  const source = store.get().others.find((device) => device.id === id);
  const stand = standOf(source);
  const done = () => {
    disconnectDevice();
    settle();
    return { name: source?.name || 'dem anderen Gerät' };
  };
  // Der Titel kommt über die Dauer-Anfrage. Die offene kann still abgerissen sein: neu öffnen. Und der Dienst muss dieses
  // Gerät kennen, sonst lehnt er das Holen ab.
  renewWait();
  await Promise.race([reportNew(), sleep(1500)]);
  const end = Date.now() + (stand ? aloneAfter(source) : patience(source, PULL_MS));
  let refused = null;
  sendMove(id, 'handoff', deviceId, stand ? ALONE_MS : CAST_MS).catch((err) => (refused = err));
  while (Date.now() < end && !refused) {
    await sleep(HANDOVER_STEP);
    if (loadCount > loads) return done();
  }
  // Fehlt dieses Gerät selbst im Netz, liefe es sonst auf beiden: Nur übernehmen, wenn der Dienst antwortet
  const online = await refreshDevices();
  if (stand && online && loadCount === loads && player()?.load?.(stand())) {
    notePlayed();
    tookAlone = { id: source.track.id, until: Date.now() + 15000 };
    // Spielt die Quelle doch noch, hält sie an, sobald sie aufwacht
    sendToDevice(id, 'pause').catch(() => {});
    return done();
  }
  if (loadCount > loads) return done();
  if (refused) throw refused;
  if (!online) throw new Error('Gerade keine Verbindung. Versuch es gleich noch einmal.');
  if (source?.track && !source.track.id) throw new Error(STUCK_TEXT(source.name));
  throw new Error(`${source?.name || 'Das andere Gerät'} hat nicht geantwortet. Ist MX Audio dort noch offen?`);
}

// ── Pro Konto spielt nur ein Gerät ───────────────────────────
// Beginnt die Wiedergabe hier, halten die anderen Geräte an. Das macht das startende Gerät selbst, darum
// greift es, sobald dieses Gerät die neue Version hat; der Dienst bleibt unverändert.
// So lange hat ein anderes Gerät Zeit, dieses hier anzuhalten
const NEWER_WAIT = 3000;
async function takeOver() {
  // Wer hier selbst abspielt, steuert kein anderes Gerät mehr
  disconnectDevice();
  await refreshDevices();
  // newer: Begann das andere Gerät nach diesem, hält es selbst dieses hier an. Ohne die Regel hielten sich zwei Geräte,
  // auf denen man fast gleichzeitig Play drückt, gegenseitig an, und es war überall still.
  const pause = (devices) => Promise.all(devices.map((device) => sendToDevice(device.id, 'pause').catch(() => {})));
  const newer = store.get().others.filter((device) => device.playing && device.newer).map((device) => device.id);
  await pause(store.get().others.filter((device) => device.playing && !device.newer));
  if (!newer.length) return;
  // Setzte das andere nur nach kurzem Puffern wieder ein, hält es niemanden an (GAP in devicesClaim.js): Spielen nach
  // NEWER_WAIT immer noch beide, gilt dieses hier
  await sleep(NEWER_WAIT);
  if (!player()?.playing?.()) return;
  const list = await refreshDevices();
  if (list && player()?.playing?.()) await pause(list.filter((device) => device.playing && newer.includes(device.id)));
}

// ── Stelle übernehmen ────────────────────────────────────────
// Wie bei Spotify ist das Gerät aktiv, das zuletzt gespielt hat. Dieses Gerät merkt sich, wann es zuletzt gespielt
// hat (auch über einen Neustart); der Dienst kennt es für die anderen (playedAgo in der Geräteliste).
const PLAYED_KEY = 'musikapp.lastPlayedAt';
// Ging die Uhr damals vor, läge der Zeitpunkt in der Zukunft und dieses Gerät gälte immer als das letzte
let lastPlayedAt = Math.min(Number(read(PLAYED_KEY)) || 0, Date.now());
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
  const { others, listedAt } = store.get();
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
    const late = tookAlone && Date.now() < tookAlone.until && arg?.queue?.[arg.index]?.id === tookAlone.id && p.playing();
    tookAlone = null;
    if (late) return;
    if (p.load(arg)) {
      loadCount += 1;
      // Wer eine spielende Wiedergabe geschickt bekommt, ist jetzt das aktive Gerät, auch wenn der Browser das
      // Abspielen erst nach einem Tipp erlaubt
      if (arg?.playing) notePlayed();
    }
  } else if (name === 'handoff') {
    // Wer die Wiedergabe holen will, nennt sich: Der Stand geht dorthin. Klappt es nicht, merkt das andere Gerät es selbst
    // (aloneAfter)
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
  replan();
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

// Ab hier gilt eine Antwort auf die Warteanfrage als verschlafen (25 s hält der Dienst sie, dazu Reserve fürs Netz)
const ASLEEP_MS = 35000;

export function startDevices() {
  let stopped = false;
  let reported = null; // { key, position, at }
  let registered = false;
  // Kam die letzte Meldung nicht an: { key, until, count }, bis dahin denselben Stand nicht noch einmal schicken
  let failed = null;
  // Die Pause der Warteschleife endet vorzeitig, sobald das Netz wieder da oder das Gerät gemeldet ist
  const nap = createPause();

  const PLAYING_MS = 20000;
  const RESTING_MS = 45000;
  const aliveEvery = (now) => (now?.playing ? PLAYING_MS : RESTING_MS);
  const resting = createPause();

  const state = () => player()?.state?.() ?? null;
  // Ein älterer Dienst kennt "idle" nicht und behandelt ein Gerät ohne Titel als abgemeldet: Dann nicht ständig neu melden
  let idleOffUntil = 0;
  // Nur Handy und Tablet sparen im Hintergrund Akku. Die Desktop-App (Tray, minimiert) meldet sich weiter und wartet
  // weiter auf Befehle, sonst ließe sich pausierte Musik vom Handy nicht fortsetzen.
  // Läuft woanders etwas, das dieses Gerät steuert, bleibt es wach genug für die Benachrichtigung (RemoteNotification)
  const following = () => isNative && Boolean(followed());
  // In der Benachrichtigung steht ein Titel (der eigene oder der eines anderen Geräts): Dann auch im Hintergrund nachsehen, was
  // woanders läuft. Sonst blieb dort der eigene Titel stehen, wenn der PC von sich aus begann, und die Knöpfe steuerten ihn nicht.
  const showing = () => following() || (isNative && Boolean(state()?.track));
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
      if (reported && Date.now() - reported.at < RESTING_MS) return;
    }
    if (idle && Date.now() < idleOffUntil) return;
    // Der eigene Name gehört in den Schlüssel, damit eine Umbenennung neu gemeldet wird
    // Die Warteschlange zählt nur über eine kurze Signatur (Länge und erste Kennungen), Modi ganz
    const key = idle ? `idle|${now.volume}|${getDeviceName()}` : [getDeviceName(), now.track.name, now.track.artist, now.playing, now.volume, Math.round(now.duration || 0), now.shuffle, now.repeat, now.origin?.id || now.origin?.name, queueSignature(now.upcoming)].join('|');
    // Wo der Titel nach der letzten Meldung jetzt stehen müsste: Weicht es ab, wurde gespult
    const expected = reported ? reported.position + (reported.playing ? (Date.now() - reported.at) / 1000 : 0) : null;
    const jumped = !idle && expected !== null && Math.abs(expected - now.position) > 3;
    // Auch unverändert melden, sonst gilt das Gerät nach 60 s als weg: mit laufender Musik alle 20 s (der Dienst hält ein
    // spielendes Gerät nach 45 s Stille für abgestürzt), sonst alle 45 s
    if (!force && reported && reported.key === key && !jumped && Date.now() - reported.at < aliveEvery(now)) return;
    if (!force && failed?.key === key && Date.now() < failed.until) return;
    reported = { key, position: idle ? 0 : now.position, playing: idle ? false : now.playing, at: Date.now() };
    try {
      await api(`/music/devices/${deviceId}`, { method: 'PUT', timeout: REPORT_LIMIT, body: { name: getDeviceName(), kind: deviceKind, ...(deviceIsTablet && { tablet: true }), state: idle ? { track: null, volume: now.volume } : now } });
      failed = null;
      misses = 0;
      if (!registered) {
        registered = true;
        nap.wake();
      }
      resting.wake();
    } catch (err) {
      registered = false;
      // Nicht angekommen: bald noch einmal (ohne Dienst später), ein neuer Stand gleich. Vorher galt sie als gemeldet, und
      // das Gerät war nach einem Aussetzer bis zu 20 s nicht zu steuern.
      reported = null;
      if (err.status === 409) misses += 1;
      const count = (failed?.count || 0) + 1;
      failed = { key, count, until: Date.now() + (err.status === 409 ? backoff() : retryAfter(count)) };
    } finally {
      takt.plan();
    }
  }
  reportNew = () => report(true);
  // "Nochmal versuchen" und das Öffnen des Fensters: nicht auf die Wartezeit warten
  nudge = () => {
    reported = null;
    idleOffUntil = 0;
    report(true);
  };

  // Beginnt die Wiedergabe hier, halten die anderen an (takeOver). Kurz nach dem Ereignis geprüft statt sofort: Ein Start,
  // den der Browser gleich wieder ablehnt, soll woanders nichts anhalten.
  const startedHere = createStartDetector();
  let claimTimer = 0;
  let wasPlaying = false;
  const claim = () => {
    claimTimer = 0;
    const now = state();
    // Auch der Augenblick des Anhaltens zählt noch als gespielt
    if (now?.playing || wasPlaying) notePlayed();
    wasPlaying = Boolean(now?.playing);
    // Erst melden: Der Dienst soll wissen, wann es hier begann (newer)
    if (now && startedHere(wasPlaying, Date.now())) report().then(takeOver);
  };
  // Änderung hier (Pause, Titel, Lautstärke, Spulen): gleich melden, nicht erst beim nächsten Takt. So sehen die anderen
  // Geräte sie nach Sekundenbruchteilen statt nach bis zu 2 s. Kurz gesammelt, damit ein Titelwechsel nur einmal zählt;
  // report() vergleicht selbst, ob sich für die anderen etwas geändert hat.
  let soon = 0;
  const changed = () => {
    clearTimeout(soon);
    soon = setTimeout(() => {
      report();
      resting.wake();
    }, 60);
    claimTimer ||= setTimeout(claim, 400);
  };
  window.addEventListener('app:player-state', changed);
  // Spulen, eine nachgereichte Länge und das Ende eines Hängers ändern keinen Zustand des Players, nur das
  // Audio-Element (Ereignisse an <audio>, darum im Einfangen)
  const AUDIO_EVENTS = ['seeked', 'durationchange', 'playing'];
  for (const name of AUDIO_EVENTS) document.addEventListener(name, changed, true);

  // Die offene Dauer-Anfrage gilt nicht mehr, die nächste beginnt sofort. Unquittierte Befehle schickt der Dienst dort noch einmal.
  let drop = () => {};
  renewWait = () => {
    drop();
    nap.wake();
    resting.wake();
  };
  // Auf Befehle warten: Die Anfrage bleibt beim Dienst offen, bis einer kommt (höchstens 25 s)
  (async () => {
    // Die Dauer-Anfrage belegt eine der wenigen Verbindungen zum Server: erst nach dem ersten Bildschirm. Die Geräteliste
    // (refreshDevices) bleibt früh, denn MX Connect braucht sie schon beim ersten Abspielen (lookFirst).
    await afterFirstScreen();
    await sleep(800);
    // Höchste ausgeführte Befehlsnummer: geht als Quittung mit der nächsten Anfrage mit. Der Dienst hebt Befehle bis
    // dahin auf und schickt sie nach einer still abgerissenen Verbindung noch einmal; doppelte fallen hier heraus.
    let acked = 0;
    let fails = 0;
    // Seit der letzten Anmeldung hat das Warten schon einmal geklappt
    let waited = false;
    // Nach einem Befehl noch einmal melden: Er braucht einen Augenblick, bis er im Stand ankommt. Das Warten geht derweil
    // weiter, damit der nächste Befehl nicht darauf wartet.
    let after = 0;
    let calm = false;
    // Was bis hierher woanders begonnen hat, weckt keine Anfrage mehr: einmal nachsehen (sonst erst nach bis zu 15 s)
    if (!document.hidden) refreshDevices();
    while (!stopped) {
      // Am Handy im Hintergrund pausiert ohne Titel ruht das Warten (es gäbe nichts fortzusetzen). Mit Titel wartet es
      // weiter, damit der PC die Musik dort fortsetzen kann, auch bei ausgeschaltetem Bildschirm.
      if (!registered || (dozing() && !state()?.track)) {
        // Geweckt wird es durch die nächste Meldung, eine Änderung am Player oder die Rückkehr in die App
        calm = false;
        await resting.wait(60000);
        continue;
      }
      try {
        const opened = Date.now();
        listening = calm;
        calm = false;
        takt.plan();
        const dropped = new Promise((resolve) => (drop = () => resolve(null)));
        const answer = await Promise.race([api(`/music/devices/${deviceId}/wait?ack=${acked}`, { timeout: WAIT_LIMIT }), dropped]).finally(() => {
          listening = false;
        });
        if (stopped) return;
        if (!answer) continue;
        const { commands } = answer;
        fails = 0;
        waited = true;
        // Der Dienst hält eine Anfrage höchstens 25 s. Kam die Antwort viel später an, schlief dieses Gerät (Deckel zu, App
        // eingefroren), und die Befehle darin sind alt: nicht ausführen und nicht quittieren. Was noch gilt, schickt der
        // Dienst mit der nächsten Anfrage erneut.
        if (commands?.length && Date.now() - opened > ASLEEP_MS) continue;
        const fresh = (commands || []).filter((command) => !Number.isSafeInteger(command.seq) || command.seq > acked);
        for (const command of commands || []) if (Number.isSafeInteger(command.seq)) acked = Math.max(acked, command.seq);
        calm = !fresh.length && Date.now() - opened > 20000;
        if (fresh.length) {
          // Einer nach dem anderen: Der Player rechnet mit dem zuletzt gezeichneten Stand. Dreimal schnell „Weiter“ kam sonst
          // gemeinsam an und sprang nur einen Titel weit. Auch danach kurz warten, der nächste Schwung folgt gleich.
          await inOrder(fresh, run, () => sleep(COMMAND_GAP));
          await sleep(COMMAND_GAP);
          clearTimeout(after);
          after = setTimeout(() => !stopped && report(true), 250);
          // Hielt ein anderes Gerät dieses hier an, zeigt die Benachrichtigung ab jetzt das andere
          if (document.hidden && showing()) await refreshDevices();
        } else if (!document.hidden || showing()) {
          // Leer zurück: Auf einem anderen Gerät hat sich etwas getan (oder 25 s sind um), gleich nachsehen. So weiß dieses
          // Gerät schon, dass woanders gespielt wird, wenn man hier etwas wählt. Im Hintergrund ist das der verlässliche
          // Takt, denn Zeitgeber bremst Android dort.
          await refreshDevices();
        }
      } catch (err) {
        // 404: Der Dienst hat dieses Gerät vergessen (Neustart), also neu melden
        if (stopped) return;
        if (err.status === 404) {
          registered = false;
          reported = null;
          // Neu gemeldet zählt der Dienst seine Befehle neu
          acked = 0;
          // Gleich nach dem Melden schon wieder unbekannt: ein älterer Dienst, der Geräte ohne Titel nicht führt. Sonst hat
          // er nur neu gestartet; dann bliebe ein PC ohne Titel fünf Minuten lang aus der Liste der anderen verschwunden.
          if (!state()?.track && !waited) idleOffUntil = Date.now() + 5 * 60000;
          else report(true);
          waited = false;
          takt.plan();
        } else {
          fails += 1;
          // Kein 404: Der Dienst kannte es bis zum Aussetzer. Startete er neu, fehlte ein Gerät ohne Titel sonst fünf Minuten.
          waited = true;
        }
        if (err.status === 409) misses += 1;
        if (document.hidden && showing()) await refreshDevices();
        await nap.wait(err.status === 409 ? backoff() : err.status === 404 ? 500 : retryAfter(fails));
      }
    }
  })();

  // Was auf den anderen Geräten läuft: nur nachsehen, solange die App zu sehen ist. Bei offenem Fenster oder Fernbedienung
  // alle 1,5 s (Lautstärke, Stelle, Warteschlange). Sonst bringt die Dauer-Anfrage oben jede Änderung sofort und sieht
  // spätestens alle 25 s nach; der eigene Takt springt nur ein, wenn sie nicht offen ist oder hängt.
  const lookEvery = () => {
    // Fehlt der Dienst, wird schnell erneut versucht (nicht erst nach Minuten); bei offenem Fenster alle 8 s
    if (store.get().available === false) return watchers ? 8000 : backoff();
    // Eben ging eine Abfrage schief: gleich wieder versuchen
    if (store.get().failed) return retryAfter(listFails);
    return watchers ? 1500 : listening ? LISTENING_MS : 15000;
  };
  // Ein Zeitgeber für alles: Er schläft bis zum nächsten Termin (takt.js) statt alle halbe Sekunde nachzusehen
  const PLAYING_TICK = 5000;
  const nextIn = () => {
    const now = state();
    // Der Player ist noch nicht da
    if (!now) return 2000;
    const at = Date.now();
    // Überfällig heißt: Die Meldung ist gerade unterwegs (sie plant danach neu). Bis dahin nicht im Kreis nachsehen.
    // Kam sie nicht an, gilt die Wartezeit bis zum nächsten Versuch.
    const left = reported ? reported.at + aliveEvery(now) - at : failed ? failed.until - at : 0;
    const alive = left > 0 ? left : 2000;
    // Bei laufender Musik öfter: Nur so fällt ein Hänger auf (die Stelle passt nicht mehr) und wird notiert, wann hier
    // zuletzt gespielt wurde
    const own = now.playing ? Math.min(alive, PLAYING_TICK) : dozing() && !now.track ? Infinity : Math.max(alive, now.track ? 0 : idleOffUntil - at);
    return Math.min(own, document.hidden ? Infinity : lookedAt + lookEvery() - at);
  };
  const look = (force) => {
    if (stopped || document.hidden) return;
    if (force || Date.now() - lookedAt >= lookEvery()) refreshDevices();
  };
  const takt = createTakt({
    nextIn,
    tick() {
      if (state()?.playing) claim();
      report();
      look();
    },
  });
  replan = takt.plan;
  // Gleich nach dem Start das erste Mal nachsehen (lookFirst braucht die Liste schon beim ersten Abspielen)
  const firstLook = setTimeout(look, 500);
  takt.plan();
  const onVisible = () => {
    // Wechsel in den Hintergrund: letzten Stand melden. Zurück in der App: sofort wieder anmelden (am Handy wurde
    // im Hintergrund kaum gemeldet) und nachsehen. Die Dauer-Anfrage von vorhin kann still abgerissen sein (Funkwechsel):
    // Erst die nächste zählt wieder als offen.
    listening = false;
    report(true);
    look(true);
    if (document.hidden) resting.wake();
    else renewWait();
    takt.plan();
  };
  document.addEventListener('visibilitychange', onVisible);
  // Netz oder Jellyfin wieder da: sofort melden, nachsehen und auf Befehle warten, nicht erst nach der Pause
  const onBack = (event) => {
    if (event.type === 'app:reachability' && !event.detail) return;
    report(!registered);
    look(true);
    renewWait();
    takt.plan();
  };
  window.addEventListener('online', onBack);
  // WLAN gegen Mobilfunk getauscht: Offene Verbindungen sind tot, „online“ kommt dabei nicht immer
  navigator.connection?.addEventListener?.('change', onBack);
  window.addEventListener('app:reachability', onBack);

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
    replan = () => {};
    reportNew = async () => {};
    renewWait = () => {};
    takt.stop();
    clearTimeout(firstLook);
    clearTimeout(soon);
    clearTimeout(claimTimer);
    resting.wake();
    window.removeEventListener('app:player-state', changed);
    for (const name of AUDIO_EVENTS) document.removeEventListener(name, changed, true);
    document.removeEventListener('visibilitychange', onVisible);
    window.removeEventListener('pagehide', leave);
    window.removeEventListener('online', onBack);
    navigator.connection?.removeEventListener?.('change', onBack);
    window.removeEventListener('app:reachability', onBack);
  };
}
