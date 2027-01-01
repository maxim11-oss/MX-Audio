import { ID, fail } from './store.js';

// Gedächtnis der Empfehlungen je Konto (web/src/taste.js): früh Übersprungenes und Wiedergaben, die nicht zählen sollen
// (Jam, private Sitzung). Die Geräte schicken Ereignisse, der Dienst zählt sie zusammen. Jedes Konto sieht nur seinen Stand.
// Aus Playback Reporting lässt sich Überspringen nicht ableiten: Finamp meldet viele Wiedergaben mit 0 Sekunden, egal wie
// lange sie liefen (01.01.2027 an den Hördaten geprüft).

const HALF_LIFE = 30 * 24 * 3600 * 1000;
const FULL_KEEPS = 0.4;
const MOST = 5;
const GONE = 0.05;
const TYPES = new Set(['skip', 'full', 'quiet']);
const MAX_EVENTS = 200;
const MAX_TRACKS = 3000;
const MAX_KEYS = 1000;
const MAX_AGE = 365 * 24 * 3600 * 1000;

// Dieselbe Rechnung wie in web/src/tasteRules.js (der Dienst läuft ohne web/)
const faded = (ms) => 0.5 ** (Math.max(0, ms) / HALF_LIFE);
export function applyEvent(tracks, { id, type, at, artist }) {
  const old = tracks[id] || { s: 0, at, n: 0 };
  const now = Math.max(old.at, at);
  let s = old.s * faded(now - old.at);
  if (type === 'skip') s = Math.min(MOST, s + faded(now - at));
  else if (type === 'full') s *= FULL_KEEPS;
  const n = old.n + (type === 'quiet' ? 1 : 0);
  const a = (type === 'quiet' && artist) || old.a;
  if (s < GONE && !n) delete tracks[id];
  else tracks[id] = { s: s < GONE ? 0 : Math.round(s * 1000) / 1000, at: now, n, ...(a && { a }) };
  return tracks;
}

// Zu viele Titel: zuerst gehen die ältesten, die nur noch übersprungen sind, dann die ältesten übrigen
function trim(tracks) {
  const ids = Object.keys(tracks);
  if (ids.length <= MAX_TRACKS) return;
  ids.sort((a, b) => Number(tracks[a].n > 0) - Number(tracks[b].n > 0) || tracks[a].at - tracks[b].at);
  for (const id of ids.slice(0, ids.length - MAX_TRACKS)) delete tracks[id];
}

export function createTaste({ store, now = Date.now }) {
  const { data: accounts, save } = store.open('taste');
  const read = (userId) => ({ user: userId, tracks: accounts[userId]?.tracks ?? {} });

  function add(userId, body) {
    const events = body?.events;
    if (!Array.isArray(events) || events.length > MAX_EVENTS) throw fail(400, 'Ungültige Anfrage.');
    const mine = (accounts[userId] ??= { tracks: {}, keys: [] });
    // Kam die Antwort nicht an, schickt das Gerät dasselbe noch einmal: Jedes Ereignis zählt nur einmal
    const seen = new Set(mine.keys);
    let changed = false;
    for (const event of events) {
      if (!event || !ID.test(event.id) || !TYPES.has(event.type) || typeof event.key !== 'string' || !/^[\w-]{8,64}$/.test(event.key) || seen.has(event.key)) continue;
      const at = Number(event.at);
      if (!Number.isFinite(at)) continue;
      seen.add(event.key);
      // Eine falsch gehende Uhr soll weder in der Zukunft noch weit in der Vergangenheit zählen
      applyEvent(mine.tracks, { id: event.id, type: event.type, at: Math.min(now(), Math.max(now() - MAX_AGE, Math.floor(at))), artist: typeof event.artist === 'string' ? event.artist.slice(0, 150) : '' });
      changed = true;
    }
    if (changed) {
      mine.keys = [...seen].slice(-MAX_KEYS);
      trim(mine.tracks);
      save();
    }
    return read(userId);
  }
  return { read, add };
}
