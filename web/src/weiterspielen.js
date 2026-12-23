// „Es geht weiter“: Ist die Warteschlange zu Ende und Wiederholen aus, hängt der Player passende Titel an
// (matchingTracks in recommendations.js). Hier liegt, wann und was davon, ohne React und ohne Netz (Test: weiterspielen.test.js).
import { sameSong } from './sameSong.js';

// So viele ähnliche Titel hängt die App höchstens an
export const MORE_LIMIT = 25;
// So viele fragt sie bei Jellyfin an: Was schon in der Warteschlange steht, fällt danach heraus
export const MORE_ASK = 60;

const fromJellyfin = (t) => Boolean(t) && !t.spotify && !t.local && typeof t.id === 'string' && t.id !== '' && !t.id.startsWith('local:');

// Name der Herkunft und Ausgangspunkt für Jellyfins Mix, falls sonst nichts passt: der laufende Titel, wenn er aus Jellyfin kommt, sonst der letzte Jellyfin-Titel der
// Warteschlange (lokale Dateien und Spotify kennt Jellyfin nicht). Ohne einen solchen: null (dann stoppt die Wiedergabe wie bisher).
export function moreSeed(queue, index) {
  const list = Array.isArray(queue) ? queue : [];
  if (fromJellyfin(list[index])) return list[index];
  for (let i = list.length - 1; i >= 0; i--) if (fromJellyfin(list[i])) return list[i];
  return null;
}

// Fehlt am Ende der Reihe etwas zum Anhängen? Nur bei Wiederholen aus und eingeschaltetem Schalter, nur auf dem letzten Titel.
export const wantsMore = ({ enabled, repeat, queue, index }) =>
  Boolean(enabled) && repeat === 'off' && Array.isArray(queue) && queue.length > 0 && index === queue.length - 1;

// Aus den Titeln des Mixes (Jellyfin-Einträge) die, die angehängt werden: nichts, was schon in der Warteschlange steht
// (gleiche Id oder derselbe Song auf anderer Veröffentlichung), jeder Song nur einmal, höchstens limit Stück.
export function pickMore(items, queue, limit = MORE_LIMIT) {
  const have = new Set((queue || []).map((t) => t?.id));
  const known = (queue || []).filter(Boolean);
  const out = [];
  for (const item of items || []) {
    const id = item?.Id;
    if (!id || have.has(id)) continue;
    if (known.some((t) => sameSong(item, t))) continue;
    if (out.some((o) => sameSong(item, o))) continue;
    have.add(id);
    out.push(item);
    if (out.length >= limit) break;
  }
  return out;
}

// Herkunft eines angehängten Titels (t.radioFrom = Name des Songs, zu dem der Mix gehört), sonst null
export const moreOrigin = (t) => (t?.radioFrom ? { label: 'Radio', name: `Radio zu ${t.radioFrom}` } : null);

// ── Ausschnitt einer langen Reihe ────────────────────────────
// Beim Umziehen (castWindow) und beim Merken (useSession) geht nur ein Ausschnitt mit. So viele selbst angemachte Titel sollen
// darin stehen, sonst fehlt der nächsten Auswahl nach vielen angehängten Titeln die Grundlage (matchingTracks).
export const OWN_KEPT = 30;
const isOwn = (t) => Boolean(t) && !t.radioFrom && !t.suggested;

// Die Stellen des Ausschnitts: höchstens limit ab start. Stehen dort zu wenige eigene Titel, kommen die letzten davor dazu;
// ist kein Platz, weichen dafür die ältesten angehängten vor dem laufenden (at). fits: Kann der Titel überhaupt mit?
export function sliceWithOwn(list, at, start, limit, fits = Boolean) {
  const base = list.slice(start, start + limit).map((_, n) => start + n);
  const usable = (n) => isOwn(list[n]) && Boolean(fits(list[n]));
  const missing = OWN_KEPT - base.filter(usable).length;
  if (start <= 0 || missing <= 0) return base;
  const earlier = [];
  for (let n = start - 1; n >= 0 && earlier.length < missing; n--) if (usable(n)) earlier.unshift(n);
  const room = limit - base.length;
  const drop = new Set(base.filter((n) => n < at && !isOwn(list[n])).slice(0, Math.max(0, earlier.length - room)));
  const free = room + drop.size;
  return [...(free ? earlier.slice(-free) : []), ...base.filter((n) => !drop.has(n))];
}
