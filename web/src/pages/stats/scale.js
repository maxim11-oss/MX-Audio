import { dayLabel } from './common.js';

// Skala der Hörzeit: höchstens vier runde Werte. Die oberste Linie liegt auf oder über dem Höchstwert, damit keine
// Säule über die Skala hinausragt. top: Sekunden, die der vollen Höhe entsprechen.
const STEPS = [1, 2, 5, 10, 15, 30, 60, 120, 180, 300, 600, 900, 1200, 1800, 3000, 6000, 12000, 30000];

export function scaleOf(maxSeconds) {
  const max = maxSeconds / 60;
  const step = STEPS.find((s) => max / s <= 4) ?? Math.ceil(max / 4);
  const count = Math.max(1, Math.ceil(max / step));
  const lines = Array.from({ length: count }, (_, i) => {
    const m = step * (i + 1);
    return { at: (i + 1) / count, label: m < 60 ? `${m} Min.` : `${(m / 60).toLocaleString('de', { maximumFractionDigits: 1 })} Std.` };
  });
  return { top: step * count * 60, lines };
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
