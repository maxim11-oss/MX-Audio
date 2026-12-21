// Zeiten im Chat: Tagesüberschrift und Gruppen.
// Nachrichten derselben Person innerhalb von fünf Minuten bilden eine Gruppe mit einem Zeitstempel am Ende.
const GROUP_MS = 5 * 60 * 1000;
const sameDay = (a, b) => new Date(a).toDateString() === new Date(b).toDateString();
export const sameGroup = (a, b) => Boolean(a && b) && a.from === b.from && b.at - a.at < GROUP_MS && sameDay(a.at, b.at);

// „Heute“, „Gestern“, innerhalb der letzten Woche der Wochentag, sonst das Datum (mit Jahr, wenn es ein anderes ist)
export function dayLabel(at, now = Date.now()) {
  const date = new Date(at);
  const today = new Date(now);
  const day = (n) => new Date(today.getFullYear(), today.getMonth(), today.getDate() - n);
  if (sameDay(date, today)) return 'Heute';
  if (sameDay(date, day(1))) return 'Gestern';
  if (date < today && date >= day(6)) return date.toLocaleDateString('de-DE', { weekday: 'long' });
  return date.toLocaleDateString('de-DE', { day: 'numeric', month: 'long', ...(date.getFullYear() !== today.getFullYear() ? { year: 'numeric' } : {}) });
}
