// Die Woche der Statistik geht von Montag bis Sonntag (Ortszeit). App-Server und Oberfläche rechnen hiermit, der
// Vergleichsdienst macht dasselbe in SQL (social/stats.js).
// Zeiträume, die in ganzen Wochen zählen: Tage -> Anzahl Wochen, die laufende eingeschlossen
const WEEKS = { 7: 1, 14: 2 };

export function mondayOf(date) {
  const day = new Date(date);
  day.setHours(0, 0, 0, 0);
  day.setDate(day.getDate() - ((day.getDay() + 6) % 7));
  return day;
}

// ISO-Kalenderwoche: Der Donnerstag entscheidet, zu welchem Jahr die Woche gehört.
export function isoWeek(date) {
  const day = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
  day.setUTCDate(day.getUTCDate() + 4 - (day.getUTCDay() || 7));
  const yearStart = new Date(Date.UTC(day.getUTCFullYear(), 0, 1));
  return { week: Math.ceil(((day - yearStart) / 86400000 + 1) / 7), year: day.getUTCFullYear() };
}

// { start, end } für „Woche“ und „2 Wochen“: Montag 0 Uhr bis zum Montag nach der laufenden Woche. before: derselbe
// Zeitraum direkt davor. null: Dieser Zeitraum zählt nicht in Wochen.
export function weekSpan(range, now = new Date(), before = false) {
  const weeks = WEEKS[range];
  if (!weeks) return null;
  const start = mondayOf(now);
  start.setDate(start.getDate() - (weeks - 1) * 7 - (before ? weeks * 7 : 0));
  const end = new Date(start);
  end.setDate(end.getDate() + weeks * 7);
  return { start, end };
}

// { start, end } für die Statistik: Woche und 2 Wochen ab Montag, „month“ der Kalendermonat, „year“ das Kalenderjahr.
// before: derselbe Zeitraum direkt davor (Vormonat, Vorjahr). null: Dieser Zeitraum zählt in Tagen bis heute.
export function rangeSpan(range, now = new Date(), before = false) {
  const week = weekSpan(range, now, before);
  if (week) return week;
  const back = before ? 1 : 0;
  const year = now.getFullYear();
  const month = now.getMonth();
  if (range === 'month') return { start: new Date(year, month - back, 1), end: new Date(year, month - back + 1, 1) };
  if (range === 'year') return { start: new Date(year - back, 0, 1), end: new Date(year - back + 1, 0, 1) };
  return null;
}

// { start, end } des laufenden Kalendermonats (Ortszeit): der Erste 0 Uhr bis zum Ersten des nächsten Monats.
// Gleiche Grenze wie der Zeitraum „month“ im Vergleichsdienst (social/stats.js)
export function monthSpan(now = new Date()) {
  const start = new Date(now.getFullYear(), now.getMonth(), 1);
  const end = new Date(now.getFullYear(), now.getMonth() + 1, 1);
  return { start, end };
}
