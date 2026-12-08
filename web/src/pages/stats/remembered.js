

// Letzter Stand je Zeitraum, auch über einen Neustart (localStorage): Die Seite steht damit sofort da und frischt
// im Hintergrund auf, statt bei jedem Öffnen auf die Auswertung zu warten
const STATS_KEY = 'musikapp.statsLast';

let lastStats = null;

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
