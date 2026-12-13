// Öffnet die Statistik von außen (Widget auf dem Startbildschirm). Startet die App gerade erst, gibt es den Musikbereich
// noch nicht: Dann holt er sich den Wunsch ab, sobald er da ist (Music.jsx), wie bei openInMusic in musicNav.js.
export const STATS_OPEN = 'app:stats-open';
let wanted = false;

export function openStats() {
  wanted = true;
  window.dispatchEvent(new Event(STATS_OPEN));
}

export function takeStatsWish() {
  const wish = wanted;
  wanted = false;
  return wish;
}
