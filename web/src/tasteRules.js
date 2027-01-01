// Was die Empfehlungen aus dem Hören lernen, als reine Rechnung (Test: taste.test.js). Gemerkt und abgeglichen wird in taste.js.
//
// Je Titel steht { s, at, n, a }: s = wie oft zuletzt früh übersprungen (verblasst mit der Zeit), at = Zeitpunkt dazu,
// n = Wiedergaben, die nicht zählen sollen (Jam, private Sitzung), a = Künstler dieser Wiedergaben.
// Ereignisse: skip (früh übersprungen), full (ganz gehört), quiet (gehört, aber nicht für die Empfehlungen).
// applyEvent steht genauso in social/taste.js (der Dienst läuft ohne web/); ein Test prüft, dass beide gleich rechnen.
import { heardEnough } from './heard.js';

export const HALF_LIFE = 30 * 24 * 3600 * 1000; // nach 30 Tagen zählt ein Überspringen halb
export const FULL_KEEPS = 0.4; // so viel bleibt übrig, wenn man den Titel danach ganz hört
export const MOST = 5;
const GONE = 0.05;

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

// Wie oft ein Titel noch drankommt, wenn er ausgewählt wurde (1 = immer). Einmal übersprungen: etwa drei von vier Malen,
// zweimal: vier von zehn, fünfmal: eins von zehn. Nie 0, der Titel ist nicht gesperrt.
export function keepChance(entry, now = Date.now()) {
  if (!entry?.s) return 1;
  const s = entry.s * faded(now - entry.at);
  return 1 / (1 + 0.35 * s * s);
}

// ── Was als übersprungen zählt ───────────────────────────────
// Gefragt wird nur, wenn jemand auf „Weiter“ drückt. Gerätewechsel, Schließen der App und die Auswahl von etwas anderem
// kommen hier nie an.
export const SKIP_MIN = 2; // kürzer: Man blättert nur durch die Reihe
export const SKIP_MAX = 30;
export const SKIP_SHARE = 0.25;

// listened: gehörte Sekunden, position: Stelle im Titel, length: seine Länge (0: unbekannt)
// trouble: Der Titel hing oder ließ sich nicht laden; returned: Man kam gerade erst mit „Zurück“ hierher
export function isSkip({ listened, position, length, trouble = false, returned = false }) {
  if (trouble || returned || !(listened >= SKIP_MIN)) return false;
  if (heardEnough(listened, length)) return false;
  // Nach hinten gespult und dann weiter: Der Titel war gewollt
  if (length && position > length / 2) return false;
  return listened <= (length ? Math.min(SKIP_MAX, length * SKIP_SHARE) : 20);
}
export const isFull = (played, length) => length > 0 && played >= length * 0.9;

// ── Auswahl ──────────────────────────────────────────────────
const idOf = (item) => item?.Id || item?.id;
const isFavorite = (item) => Boolean(item?.UserData?.IsFavorite ?? item?.favorite);

// Eine Auswahl der App (nie ein Album oder eine Playlist): Übersprungenes fällt mit seiner Wahrscheinlichkeit zurück und
// steht dann hinter allem anderen. Reicht der Rest für enough Titel, bleibt es ganz weg. Favoriten trifft es nie.
// first: So viele Titel vorn stehen fest (der Titel, zu dem ein Radio gehört).
export function seldom(items, tracks, { enough = Infinity, first = 0, now = Date.now(), random = Math.random } = {}) {
  const kept = [];
  const back = [];
  items.forEach((item, i) => {
    const stays = i < first || isFavorite(item) || random() < keepChance(tracks[idOf(item)], now);
    (stays ? kept : back).push(item);
  });
  return kept.length >= enough ? kept : [...kept, ...back];
}

// Jellyfins Zähler ohne die Wiedergaben aus Jams und privaten Sitzungen. Er zählt Musik beim Start und beim Ende, also doppelt.
export const ownPlays = (item, tracks) => Math.max(0, (item.UserData?.PlayCount || 0) - 2 * (tracks[item.Id]?.n || 0));

// „Dauerbrenner“: nach den eigenen Wiedergaben neu geordnet, Titel nur aus der Jam fallen heraus
export const byOwnPlays = (items, tracks) => items
  .map((item) => ({ item, plays: ownPlays(item, tracks) }))
  .filter(({ item, plays }) => plays > 0 || !tracks[item.Id]?.n)
  .sort((a, b) => b.plays - a.plays)
  .map(({ item }) => item);
