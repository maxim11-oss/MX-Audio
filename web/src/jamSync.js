// Jam (gemeinsam hören): die reinen Regeln, ohne React und ohne Netz (Tests in test/jamSync.test.js).

// Ab so viel Abstand zur Stelle des Gastgebers springt ein Gast nach
export const DRIFT_S = 3;

// Uhrabstand zwischen Dienst und diesem Gerät beim Empfang einer Antwort (ms; positiv = eigene Uhr geht vor)
export const clockOffset = (serverTime, localNow) => (Number.isFinite(serverTime) ? localNow - serverTime : 0);

// Wo der Gastgeber jetzt ist (Sekunden), aus seiner letzten Meldung
export function expectedSeconds(now, offset, localNow) {
  if (!now?.track) return 0;
  const elapsed = now.playing ? Math.max(0, localNow - offset - now.at) : 0;
  const ms = now.positionMs + elapsed;
  return Math.max(0, (now.track.durationMs ? Math.min(ms, now.track.durationMs) : ms) / 1000);
}

// Was ein Gast tun muss, um mit der Meldung des Gastgebers gleichzuziehen:
//   { kind: 'none' } | { kind: 'load', at } (anderer Titel) | { kind: 'seek', at, play } | { kind: 'play' } | { kind: 'pause' }
// own = { trackId, playing, position } dieses Geräts (position in Sekunden)
export function syncPlan(own, now, offset, localNow) {
  if (!now?.track) return { kind: 'none' };
  const at = expectedSeconds(now, offset, localNow);
  if (own.trackId !== now.track.id) return { kind: 'load', at, play: now.playing };
  if (Math.abs((own.position || 0) - at) > DRIFT_S) return { kind: 'seek', at, play: now.playing };
  if (own.playing !== now.playing) return { kind: now.playing ? 'play' : 'pause' };
  return { kind: 'none' };
}

// Wohin der Gastgeber neue Wünsche einreiht: hinter den laufenden Titel und hinter frühere Jam-Wünsche
export function jamInsertIndex(queue, index) {
  let at = Math.max(0, index + 1);
  while (at < queue.length && queue[at]?.jamBy) at += 1;
  return at;
}

// Wünsche aus der Jam, die der Gastgeber noch nicht übernommen hat (Schlüssel, die er schon kennt, überspringen)
export const freshWishes = (queue, known) => (Array.isArray(queue) ? queue.filter((wish) => wish?.key && !known.has(wish.key)) : []);

// Die Meldung des Gastgebers: nur Titel, die alle Geräte aus Jellyfin spielen können
export function hostReport(track, nextTrack, playing, position) {
  const plain = (t) => (t && !t.spotify && !t.local && /^[0-9a-f]{32}$/.test(t.id || '') ? { id: t.id, name: t.name || '', artist: t.artist || '', imageId: t.imageId || null, durationMs: Number.isFinite(t.durationMs) ? Math.round(t.durationMs) : 0 } : null);
  const own = plain(track);
  if (!own) return null;
  return { track: own, next: plain(nextTrack), positionMs: Math.max(0, Math.round((position || 0) * 1000)), playing: Boolean(playing) };
}
