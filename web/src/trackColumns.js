// Welche Spalten der Titeltabelle ab welcher Breite der Mitte Platz haben. Rein, ohne React (test/trackColumns.test.js).
// Künstler, Wiedergaben und Dauer stehen immer da. Die übrigen kommen der Reihe nach dazu, sobald neben ihnen noch ein
// lesbarer Titel passt. Die Stufen stehen als Containerabfragen in track-view.css; wer hier eine ändert, ändert sie dort.
export const STEPS = [720, 820, 940, 1080, 1220];
const GAP = 16;
// Ränder, Nummer, Platz für Herz und Menü, dazu ein Titel mit 160 px
const BASE = 104 + 16 + GAP + 160;
const NEED = { cover: 40, artist: 120, album: 120, added: 104, by: 120, release: 104, plays: 128, time: 72 };
const FIXED = ['cover', 'artist', 'plays', 'time'];
// Wer zuerst Platz bekommt
const LATER = ['album', 'added', 'by', 'release'];

// shown: sichtbare Spalten (Namen), widths: gezogene Breiten in Pixeln. Ergebnis: { album: 720, added: 820, … }
export function columnSteps(shown, widths = {}) {
  const need = (id) => GAP + (widths[id] || NEED[id]);
  let sum = BASE + FIXED.filter((id) => shown.includes(id)).reduce((all, id) => all + need(id), 0);
  const out = {};
  for (const id of LATER) {
    if (!shown.includes(id)) continue;
    sum += need(id);
    out[id] = STEPS.find((step) => step >= sum) || STEPS.at(-1);
  }
  return out;
}

// layout: [[Name, Breite], …] in der Reihenfolge der Tabelle. Ergebnis: grid-template-columns je Stufe (0 = schmal)
export function columnTemplates(layout, steps) {
  const at = (width) => layout.filter(([id]) => (steps[id] || 0) <= width).map(([, size]) => size).join(' ');
  return Object.fromEntries([0, ...STEPS].map((step) => [step, at(step)]));
}

// „23. Okt. 2026“
const DAY = new Intl.DateTimeFormat('de-DE', { day: 'numeric', month: 'short', year: 'numeric' });
export function dayText(value) {
  const date = new Date(value ?? NaN);
  return Number.isNaN(date.getTime()) ? '' : DAY.format(date);
}

// Erscheinungsdatum eines Titels. Steht in den Tags nur das Jahr, macht Jellyfin den 1. Januar daraus: dann nur das Jahr
export function releaseText(item) {
  const [, year, rest] = /^(\d{4})-(\d{2}-\d{2})/.exec(item.PremiereDate || '') || [];
  if (year && rest !== '01-01') return dayText(`${year}-${rest}T12:00:00`);
  return String(year || item.ProductionYear || '');
}
