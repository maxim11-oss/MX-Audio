

// Letzter Stand je Zeitraum, auch über einen Neustart (localStorage): Die Seite steht damit sofort da und frischt
// im Hintergrund auf, statt bei jedem Öffnen auf die Auswertung zu warten
const STATS_KEY = 'musikapp.statsLast';

let lastStats = null;
// Wann welche Antwort vom Server kam (nur in dieser Sitzung): Wer dieselbe Zahl kurz danach braucht (die Wochenkarte),
// fragt nicht noch einmal
const stamps = new Map();
export function recentStats(range, maxAgeMs) {
  const at = stamps.get(range);
  return at && Date.now() - at < maxAgeMs ? lastStats?.[range] || null : null;
}
// Erfüllt, sobald die erste Abfrage der Statistik durch ist (geklappt oder gescheitert): Der Vergleich wartet darauf,
// damit er der ersten Anzeige keine Verbindung wegnimmt.
let settle = () => {};
export const statsSettled = new Promise((resolve) => {
  settle = resolve;
});
export const markStatsSettled = () => settle();
// Was zusätzlich zur Statistik geladen wird, kommt ms nach den Zahlen der Woche (fehlen sie, nach spätestens 4 s)
export const afterStats = (ms) =>
  Promise.race([statsSettled, new Promise((resolve) => setTimeout(resolve, 4000))]).then(() => new Promise((resolve) => setTimeout(resolve, ms)));

export function rememberedStats(range) {
  if (!lastStats) {
    try {
      lastStats = JSON.parse(localStorage.getItem(STATS_KEY) || '{}');
    } catch {
      lastStats = {};
    }
  }
  return lastStats[range] || null;
}

export function rememberStats(range, data) {
  rememberedStats(range);
  lastStats[range] = data;
  stamps.set(range, Date.now());
  try {
    localStorage.setItem(STATS_KEY, JSON.stringify(lastStats));
  } catch {
    // Kein Platz: dann eben nur bis zum Neustart
    lastStats = { [range]: data };
    try {
      localStorage.setItem(STATS_KEY, JSON.stringify(lastStats));
    } catch {
      // auch das nicht
    }
  }
}

// Der letzte Vergleich je Zeitraum, nur in dieser Sitzung: „Alle anzeigen“ steht damit sofort da
const lastFriends = new Map();
export const rememberFriends = (range, data) => lastFriends.set(range, data);
export const rememberedFriends = (range) => lastFriends.get(range) || null;
