// Jam (gemeinsam hören): die reinen Regeln, ohne React und ohne Netz (Tests in test/jamSync.test.js).

// Ab so viel Abstand zur Stelle des Gastgebers springt ein Gast nach; ab demselben Abstand meldet der Gastgeber einen Sprung
export const DRIFT_S = 1;
// So lange nach dem errechneten Titelende gilt eine Meldung noch; danach hat der Gastgeber sich verabschiedet
const OVERDUE_S = 5;

// Uhrabstand zwischen Dienst und diesem Gerät beim Empfang einer Antwort (ms; positiv = eigene Uhr geht vor)
export const clockOffset = (serverTime, localNow) => (Number.isFinite(serverTime) ? localNow - serverTime : 0);

// Wo der Gastgeber jetzt ist (Sekunden), aus seiner letzten Meldung
export function expectedSeconds(now, offset, localNow) {
  if (!now?.track) return 0;
  const elapsed = now.playing ? Math.max(0, localNow - offset - now.at) : 0;
  const ms = now.positionMs + elapsed;
  return Math.max(0, (now.track.durationMs ? Math.min(ms, now.track.durationMs) : ms) / 1000);
}

// Der Titel müsste längst zu Ende sein, und es kam nichts Neues: Der Gastgeber ist weg (App zu, kein Netz)
export const overdue = (now, offset, localNow) =>
  Boolean(now?.track?.durationMs && now.playing && now.positionMs + (localNow - offset - now.at) > now.track.durationMs + OVERDUE_S * 1000);

// Hat der Gastgeber selbst etwas getan (Titel, Pause, Sprung)? Ein neuer Gast oder ein Wunsch zählt nicht
export function hostMoved(old, now) {
  if (!old?.track || !now?.track) return Boolean(old?.track) !== Boolean(now?.track);
  if (old.track.id !== now.track.id || old.playing !== now.playing) return true;
  return Math.abs(old.positionMs + (old.playing ? now.at - old.at : 0) - now.positionMs) > DRIFT_S * 1000;
}

// Was ein Gast tun muss, um mit der Meldung des Gastgebers gleichzuziehen:
//   { kind: 'none' } | { kind: 'load', at } (anderer Titel) | { kind: 'seek', at, play } | { kind: 'play' } | { kind: 'pause' }
// own = { trackId, playing, position } dieses Geräts (position in Sekunden)
export function syncPlan(own, now, offset, localNow) {
  if (!now?.track || overdue(now, offset, localNow)) return { kind: 'none' };
  const at = expectedSeconds(now, offset, localNow);
  if (own.trackId !== now.track.id) return { kind: 'load', at, play: now.playing };
  if (Math.abs((own.position || 0) - at) > DRIFT_S) return { kind: 'seek', at, play: now.playing };
  if (own.playing !== now.playing) return { kind: now.playing ? 'play' : 'pause' };
  return { kind: 'none' };
}

// Nachspringen darf sich nicht aufschaukeln: Hilft ein Sprung nicht (langsames Netz), wartet der nächste immer länger
export const correctionGap = (failed) => Math.min(120_000, 8000 * 2 ** Math.min(failed, 5));

// Anfragen an den Dienst strecken (Grenze: 120 je Minute und Konto): Wartezeit bis zur nächsten, aus den Zeiten der letzten
// Nach fünf Anfragen in zehn Sekunden nur noch alle zwei Sekunden eine
export function pace(times, localNow) {
  if (!times.length) return 0;
  const gap = times.filter((t) => localNow - t < 10_000).length >= 5 ? 2000 : 250;
  return Math.max(0, times[times.length - 1] + gap - localNow);
}

// Nach einem Fehler: erst dicht nachfragen (ein Neustart des Dienstes dauert Sekunden), dann etwas seltener. Bei 429 so
// lange, wie der Dienst es sagt.
export const retryWait = (failures, err) => (err?.status === 429 ? (err.retryAfter || 30) * 1000 : failures < 8 ? 3000 : 10_000);

// Führt dieses Gerät die Jam des Gastgebers? device: das meldende Gerät laut Dienst (undefined: Dienst kennt das noch
// nicht), here: hier gestartet
export function leads(jam, deviceId, here) {
  if (!jam?.isHost) return false;
  return jam.device ? jam.device === deviceId : here;
}

// Ist dieser Stand älter als der bekannte? Antworten können sich überholen
export const isStale = (known, next) => Boolean(known && next && known.id === next.id && (next.version < known.version || (next.version === known.version && next.serverTime < known.serverTime)));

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
