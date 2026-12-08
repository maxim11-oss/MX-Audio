// Wann ein Titel als gehört zählt: wie bei Last.fm ab der Hälfte, spätestens nach 4 Minuten (Maxim 8.12., vorher
// 90 %). Last.fm und ListenBrainz scrobbeln über ihre Plugins in Jellyfin; die schauen nur auf die Stelle, die die App
// beim Ende meldet. Hat der Titel nicht genug gelaufen, meldet die App deshalb 0:00, dann scrobbelt keins der Plugins.
// Die Statistik am Server rechnet genauso (social/stats.js, secondsNeeded). Titel unter 30 s zählen ab 20 s oder wenn
// sie (bis auf eine Sekunde) ganz liefen.
export const HEARD_SHARE = 0.5;
export const HEARD_CAP = 240;

// seconds: gehörte Sekunden beim Ende, length: Länge des Titels in Sekunden (0, wenn unbekannt)
export function heardEnough(seconds, length) {
  // Länge unbekannt: wie am Server ab 20 Sekunden
  if (!length) return seconds >= 20;
  return seconds >= Math.max(Math.min(20, length - 1), Math.min(length * HEARD_SHARE, HEARD_CAP));
}
