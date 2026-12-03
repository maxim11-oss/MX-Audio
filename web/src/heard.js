// Wann ein Titel als gehört zählt. Last.fm und ListenBrainz scrobbeln über ihre Plugins in Jellyfin; die schauen nur
// auf die Stelle, die die App beim Ende meldet (und zählen schon ab der Hälfte). Hat der Titel nicht genug gelaufen,
// meldet die App deshalb 0:00, dann scrobbelt keins der Plugins. Die Statistik am Server zählt mit derselben Grenze
// (social/stats.js, HEARD_SHARE).
export const HEARD_SHARE = 0.9;

// seconds: Stelle beim Ende, length: Länge des Titels in Sekunden (0, wenn unbekannt)
export function heardEnough(seconds, length) {
  // Länge unbekannt: wie am Server ab 20 Sekunden
  if (!length) return seconds >= 20;
  // 90 %, aber mindestens 20 Sekunden; kürzere Titel zählen, wenn sie (bis auf eine Sekunde) ganz liefen
  return seconds >= Math.min(Math.max(20, length * HEARD_SHARE), length - 1);
}
