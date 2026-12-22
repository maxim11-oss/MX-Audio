import { dayLabel } from './common.js';

// Hilfslinien der Hörzeit: höchstens drei runde Werte, die unter dem Höchstwert liegen. Die Säulen selbst füllen
// weiter die ganze Höhe (Höchstwert = 100 %), die Linien stehen an ihrer wahren Stelle.
const STEPS = [1, 2, 5, 10, 15, 30, 60, 120, 180, 300, 600, 900, 1200, 1800, 3000, 6000, 12000, 30000];

export function gridLines(maxSeconds) {
  const max = maxSeconds / 60;
  const step = STEPS.find((s) => max / s < 4) ?? Math.ceil(max / 3);
  const lines = [];
  for (let m = step; m <= max; m += step) {
    lines.push({ at: m / max, label: m < 60 ? `${m} Min.` : `${(m / 60).toLocaleString('de', { maximumFractionDigits: 1 })} Std.` });
  }
  return lines;
}

// Marken unter den Säulen, jede an ihrer Säule. Bis zu einem Monat: jeder siebte Tag. Länger: der Anfang eines Monats,
// bei mehreren Jahren nur jeder zweite bis sechste, mit Jahreszahl, wo das Jahr wechselt.
export function axisMarks(bars) {
  if (bars.length <= 31) {
    return bars.flatMap((b, i) => (i % 7 ? [] : [{ i, label: dayLabel(b.date, i ? { day: 'numeric' } : { day: 'numeric', month: 'short' }) + (i ? '.' : '') }]));
  }
  const months = bars.flatMap((b, i) => (i && b.date.slice(0, 7) === bars[i - 1].date.slice(0, 7) ? [] : [{ i, year: b.date.slice(0, 4), month: Number(b.date.slice(5, 7)) - 1, date: b.date }]));
  const step = [1, 2, 3, 4, 6].find((s) => months.length / s <= 12) ?? 12;
  const years = new Set(months.map((m) => m.year)).size > 1;
  // Ein Rest von ein, zwei Säulen am Anfang bekäme eine Marke, die in der nächsten klebt
  const kept = months.filter((m, n) => m.month % step === 0 && !(n === 0 && months[1] && (months[1].i - m.i) / bars.length < 0.04));
  return kept.map((m, n) => ({
    i: m.i,
    // Auf schmalen Seiten hat nur jede zweite Marke Platz
    minor: n % 2 === 1,
    label: dayLabel(m.date, { month: 'short' }).replace('.', '') + (years && (n === 0 || kept[n - 1].year !== m.year) ? ` ${m.year}` : ''),
  }));
}
