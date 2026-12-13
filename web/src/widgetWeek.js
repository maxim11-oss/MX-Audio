// Was die Widgets auf dem Startbildschirm von Android zeigen (android/.../StatsWidget.java): die laufende Woche, wie sie
// auch die Statistik zeigt. Reine Rechnung, getestet in test/widgetWeek.test.js; geschickt wird es in native/statsWidget.js.
import { mondayOf } from '../../server/week.js';

const isoDay = (date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;

// data: Antwort von /music/stats?range=7. Ohne Verbindung kommt sie aus dem Zwischenspeicher und kann aus einer früheren
// Woche stammen, deshalb entscheidet der letzte Tag darin über die Woche, nicht das heutige Datum.
export function widgetWeek(data, now = new Date()) {
  const perDay = (data?.perDay || []).filter((day) => day?.date);
  const last = perDay.map((day) => day.date).sort().at(-1);
  const week = isoDay(mondayOf(last ? `${last}T12:00:00` : now));
  const days = new Array(7).fill(0);
  for (const day of perDay) {
    const date = `${day.date}T12:00:00`;
    if (isoDay(mondayOf(date)) === week) days[(new Date(date).getDay() + 6) % 7] += Math.round(day.seconds || 0);
  }
  const top = data?.topTracks?.[0];
  return {
    week,
    seconds: Math.round(data?.seconds || 0),
    days: days.join(','),
    song: top?.item?.Name || '',
    plays: top?.plays || 0,
    coverId: (top?.item?.AlbumPrimaryImageTag && top.item.AlbumId) || '',
  };
}
