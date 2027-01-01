// Gedächtnis der Empfehlungen: was man früh überspringt und welche Wiedergaben nicht zählen sollen (Regeln: tasteRules.js).
// Jedes Konto hat seinen eigenen Stand auf dem Gerät. Ereignisse warten dort, bis der Vergleichsdienst sie angenommen hat
// (social/taste.js); er zählt sie für alle Geräte des Kontos zusammen. Kennt der Dienst die Route noch nicht, gilt der Stand
// nur auf diesem Gerät.
import { api } from './api.js';
import { jamState } from './jam.js';
import { onReturn } from './onReturn.js';
import { store, stored } from './player/storage.js';
import { isPrivate } from './privateSession.js';
import { afterFirstScreenIn } from './startGate.js';
import { applyEvent, byOwnPlays, isFull, isSkip, seldom } from './tasteRules.js';

const SEND_MS = 20_000; // so lange lässt sich ein Überspringen mit „Zurück“ noch zurücknehmen
const FRESH_MS = 10 * 60_000;
const OUT_MAX = 1000;
const BATCH = 200;

// Der Stand gehört zum angemeldeten Konto (useMusicAccount.js merkt sich den Namen)
const key = () => `musikapp.taste.${stored('musikapp.lastStatus', null)?.userName || ''}`;
const isObject = (value) => Boolean(value) && typeof value === 'object' && !Array.isArray(value);
function read() {
  const value = stored(key(), null);
  return { tracks: isObject(value?.tracks) ? value.tracks : {}, out: Array.isArray(value?.out) ? value.out : [] };
}

// Alles, was das Gerät weiß: der Stand des Dienstes und die eigenen Ereignisse, die er noch nicht hat
function known() {
  const { tracks, out } = read();
  return out.reduce(applyEvent, { ...tracks });
}

// Wiedergaben in einer Jam auf diesem Gerät und in der privaten Sitzung (auch für Gäste am eigenen Gerät) zählen nicht
export const isQuiet = () => isPrivate() || Boolean(jamState().jam && jamState().here);

let timer = null;
function note(event) {
  const now = read();
  const entry = { key: crypto.randomUUID(), at: Date.now(), ...event };
  store(key(), { ...now, out: [...now.out, entry].slice(-OUT_MAX) });
  clearTimeout(timer);
  timer = setTimeout(syncTaste, SEND_MS);
  return entry.key;
}

const countable = (item) => Boolean(item) && !item.spotify && !item.local;
let lastSkip = null; // { id, key }
let returned = null; // Eintrag der Warteschlange, zu dem man gerade zurückgegangen ist

// „Weiter“ von Hand: noch bevor der nächste Titel lädt
export function noteNext(item, heard) {
  const back = returned === item;
  returned = null;
  lastSkip = null;
  if (!countable(item) || isQuiet() || !isSkip({ ...heard, returned: back })) return;
  lastSkip = { id: item.id, key: note({ id: item.id, type: 'skip' }) };
}

// „Zurück“ zu item: War es gerade erst übersprungen, war das ein Versehen
export function noteBack(item) {
  returned = item;
  if (lastSkip && lastSkip.id === item?.id) {
    const now = read();
    store(key(), { ...now, out: now.out.filter((entry) => entry.key !== lastSkip.key) });
  }
  lastSkip = null;
}

// Ende einer Wiedergabe. played: gehörte Sekunden, counts: zählt als gehört (heard.js), quiet: lief schon beim Start still
export function noteEnd(item, { played, length, counts, quiet }) {
  if (!countable(item)) return;
  if (quiet || isQuiet()) {
    if (counts) note({ id: item.id, type: 'quiet', artist: item.mainArtist || item.artist || '' });
  } else if (isFull(played, length) && known()[item.id]?.s) note({ id: item.id, type: 'full' });
}

// Eine Auswahl der App, in der Übersprungenes seltener vorn steht (Jellyfin-Einträge oder Titel des Players)
export const gentle = (items, options) => seldom(items || [], known(), options);

// Fertige Mischung. ask(limit) holt die Titel; mehr als sonst nur, wenn es etwas auszusortieren gibt
export async function mixItems(ask, limit, { top = false } = {}) {
  const tracks = known();
  const learned = Object.keys(tracks).length > 0;
  const items = await ask(learned ? limit * 1.5 : limit);
  if (!learned) return items;
  return seldom(top ? byOwnPlays(items, tracks) : items, tracks, { enough: limit }).slice(0, limit);
}
export const tasteTracks = known;

// ── Abgleich ─────────────────────────────────────────────────
let syncedAt = 0;
let running = null;
export function syncTaste() {
  running ||= run().catch(() => {}).finally(() => (running = null));
  return running;
}
async function run() {
  const account = key();
  const sent = read().out.slice(0, BATCH);
  if (!sent.length && Date.now() - syncedAt < FRESH_MS) return;
  const answer = await (sent.length ? api('/taste', { method: 'POST', body: { events: sent } }) : api('/taste'));
  // Inzwischen ein anderes Konto: Die Antwort gehört nicht hierher
  if (!answer?.available || !isObject(answer.tracks) || key() !== account) return;
  syncedAt = Date.now();
  const done = new Set(sent.map((entry) => entry.key));
  const out = read().out.filter((entry) => !done.has(entry.key));
  store(account, { tracks: answer.tracks, out });
  if (out.length && !timerWaits()) await run();
}
// Ein eben notiertes Überspringen wartet noch auf ein mögliches „Zurück“
const timerWaits = () => read().out.some((entry) => Date.now() - entry.at < SEND_MS);

export function startTaste() {
  const begin = () => {
    syncedAt = 0;
    syncTaste();
  };
  const stops = [afterFirstScreenIn(2500, begin), onReturn(syncTaste)];
  return () => stops.forEach((stop) => stop());
}
