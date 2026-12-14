// Reine Kalendertage in UTC vergleichen, damit ein Wechsel der Sommerzeit keine Serie trennt.
const DAY = 86400000;
export function recapDays(perDay, now = new Date()) {
  const end = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  const start = end - 364 * DAY;
  const days = new Map();
  for (const row of perDay || []) {
    const { date, seconds } = row || {};
    if (!Number.isFinite(seconds) || !(seconds > 0) || !/^\d{4}-\d{2}-\d{2}$/.test(date)) continue;
    const time = Date.parse(date);
    if (time < start || time > end || !Number.isFinite(time) || new Date(time).toISOString().slice(0, 10) !== date) continue;
    days.set(time, (days.get(time) || 0) + seconds);
  }
  const weekdays = Array(7).fill(0);
  const months = new Map();
  let previous;
  let length = 0;
  let streak = null;
  for (const time of [...days.keys()].sort((a, b) => a - b)) {
    const day = new Date(time);
    const month = day.toISOString().slice(0, 7);
    months.set(month, (months.get(month) || 0) + days.get(time));
    weekdays[(day.getUTCDay() + 6) % 7] += days.get(time);
    length = time - previous === DAY ? length + 1 : 1;
    previous = time;
    if (length >= 3 && length > (streak?.length || 0)) {
      streak = { length, start: new Date(time - (length - 1) * DAY).toISOString().slice(0, 10), end: day.toISOString().slice(0, 10) };
    }
  }
  const daily = Array.from({ length: 365 }, (_, i) => days.get(start + i * DAY) || 0);
  const peak = Math.max(...daily);
  const best = peak ? { date: new Date(start + daily.indexOf(peak) * DAY).toISOString().slice(0, 10), seconds: peak } : null;
  const format = (time) => new Date(time).toLocaleDateString('de', { timeZone: 'UTC', day: 'numeric', month: 'short', year: 'numeric' });
  return { weekdays, months, streak, count: days.size, daily, best, period: `${format(start)} – ${format(end)}` };
}

// Gemeinsame Geometrie für die Story und das exportierte Poster. Oben beginnt der älteste Tag.
export function yearRing(daily) {
  const peak = Math.max(1, ...daily);
  return daily.map((seconds, i) => {
    const angle = i * 2 * Math.PI / daily.length;
    const x = Math.sin(angle);
    const y = -Math.cos(angle);
    const radius = seconds ? 158 + 39 * Math.sqrt(seconds / peak) : 152;
    return { x1: x * 146, y1: y * 146, x2: x * radius, y2: y * radius, active: seconds > 0 };
  });
}
