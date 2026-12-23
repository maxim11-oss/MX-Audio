import { sliceWithOwn } from './weiterspielen.js';

// Pro Konto spielt nur ein Gerät (wie bei Spotify): erkennt, wann die Wiedergabe hier neu beginnt. Eine Lücke
// unter GAP (Titelwechsel, Puffern, schnelles Pause und Weiter) zählt nicht als neuer Beginn. Sonst könnte ein
// Gerät, das ohnehin spielt, beim nächsten Titel ein anderes wieder anhalten.
export const GAP = 3000;

export function createStartDetector() {
  let wasPlaying = false;
  let stoppedAt = -Infinity;
  return (playing, now) => {
    const started = playing && !wasPlaying && now - stoppedAt >= GAP;
    if (!playing && wasPlaying) stoppedAt = now;
    wasPlaying = playing;
    return started;
  };
}

// Der Ausschnitt einer Warteschlange, der auf ein anderes Gerät mitgeht: höchstens limit Titel um die Stelle at
// (bis zu 20 davor, dazu genug selbst angemachte: sliceWithOwn). map macht aus einem Titel das, was verschickt wird,
// oder null (Spotify). null, wenn der gewählte Titel selbst nicht mitkann.
export function castWindow(list, at, limit, map) {
  const start = Math.max(0, Math.min(at - 20, list.length - limit));
  const kept = sliceWithOwn(list, at, start, limit, map)
    .map((n) => ({ item: map(list[n]), n }))
    .filter((entry) => entry.item);
  const index = kept.findIndex((entry) => entry.n === at);
  return index < 0 ? null : { queue: kept.map((entry) => entry.item), index };
}

// ── Warteschlange fernsteuern ────────────────────────────────
// Titel für "Als Nächstes" und "Ans Ende" auf einem anderen Gerät: höchstens limit Titel; map macht aus einem Titel
// das, was verschickt wird, oder null (Spotify). skipped zählt, was nicht mitkonnte.
export function prepareQueueTracks(tracks, map, limit) {
  const kept = [];
  let skipped = 0;
  for (const track of tracks) {
    const sent = map(track);
    if (sent) kept.push(sent);
    else skipped += 1;
  }
  return { tracks: kept.slice(0, limit), skipped };
}

// Die nächsten Titel hinter dem laufenden in Kurzform für die Meldung an andere Geräte. Sie folgen lückenlos
// aufeinander (beim ersten Titel, den map nicht kennt, ist Schluss), damit der Abstand zum laufenden Titel stimmt.
// budget begrenzt die Größe der Meldung in Zeichen, weil der Dienst nur kleine Meldungen annimmt.
export function upcomingShort(queue, index, limit = 30, budget = 7000, map = (track) => track) {
  const out = [];
  let size = 0;
  for (const item of queue.slice(index + 1, index + 1 + limit)) {
    const track = item && !item.spotify && !item.local && typeof item.id === 'string' ? map(item) : null;
    if (!track) break;
    const short = {
      id: track.id,
      name: String(track.name ?? '').slice(0, 80),
      artist: String(track.artist ?? '').slice(0, 60),
      albumId: track.albumId || null,
      artistId: track.artistId || null,
      imageId: track.imageId || null,
      durationMs: Number.isFinite(track.durationMs) ? track.durationMs : 0,
    };
    size += JSON.stringify(short).length + 1;
    if (size > budget) break;
    out.push(short);
  }
  return out;
}

// Kurze Signatur der Warteschlange für den Vergleichsschlüssel beim Melden: Länge und die ersten Kennungen
export const queueSignature = (upcoming) => (Array.isArray(upcoming) ? `${upcoming.length}:${upcoming.slice(0, 5).map((t) => t.id).join(',')}` : '');

// Wohin zeigt ein Befehl jumpTo oder removeFromQueue ({ id, offset })? Der Abstand zählt vom laufenden Titel;
// -1, wenn an der Stelle nicht dieser Titel steht (die Warteschlange hat sich inzwischen geändert).
export function queueTargetIndex(queue, index, arg) {
  if (!arg || typeof arg.id !== 'string' || !Number.isInteger(arg.offset) || !Array.isArray(queue)) return -1;
  const at = index + arg.offset;
  return at >= 0 && at < queue.length && queue[at]?.id === arg.id ? at : -1;
}

// ── Stelle übernehmen ────────────────────────────────────────
// Wie bei Spotify: Das Gerät, das zuletzt gespielt hat, ist das aktive. Drückt man hier Play, und ein anderes Gerät
// mit geladenem, pausiertem Titel hat jünger gespielt als dieses, geht dessen Stand vor.
// others: die Geräteliste (playedAgo in ms bei der Abfrage), listedAge: wie lange die Abfrage her ist, ownAgo: wie
// lange dieses Gerät her ist, dass es gespielt hat (null = nie). Liefert das Gerät, dessen Stand zu übernehmen ist, oder null.
// Fehlt playedAgo (älterer Dienst) oder spielt irgendwo etwas, bleibt alles beim Alten.
export const STAND_MARGIN = 5000;
export function standToTake(others, ownAgo, listedAge = 0) {
  if (!Array.isArray(others) || others.some((device) => device.playing)) return null;
  let best = null;
  let bestAgo = Infinity;
  for (const device of others) {
    // Ohne Kennung (altes Gerät oder Spotify) lässt sich der Stand nicht holen
    if (!device.track?.id || !Number.isFinite(device.playedAgo)) continue;
    const ago = device.playedAgo + listedAge;
    if (ago < bestAgo) {
      best = device;
      bestAgo = ago;
    }
  }
  if (!best) return null;
  return ownAgo === null || ownAgo === undefined || bestAgo + STAND_MARGIN < ownAgo ? best : null;
}

// ── Welches Gerät ist das aktive? ────────────────────────────
// Das verbundene Gerät bleibt stehen, auch pausiert. Sonst gilt das andere Gerät, das spielt, solange hier nichts
// läuft. null: Dieses Gerät ist das aktive. Leiste, Player, Fenster und Lautstärketasten fragen alle dasselbe.
export function activeDevice(others, target, playingHere) {
  if (!Array.isArray(others)) return null;
  return others.find((device) => device.id === target) || (!playingHere && others.find((device) => device.playing)) || null;
}

// Wer von hier aus spielt, was am anderen Gerät ohnehin lief, ist von selbst mit ihm verbunden (nicht im Fenster gewählt).
// Steht es dort länger als AUTO_MS, endet das: Sonst spielte das Handy in der Schule den PC zu Hause an.
export const AUTO_MS = 10 * 60_000;
export const autoExpired = (device) => Boolean(device && !device.playing && Number.isFinite(device.playedAgo) && device.playedAgo > AUTO_MS);

// ── Antippen in der Geräteliste (MX Connect) ─────────────────
// Wie bei Spotify zieht ein Tipp die Wiedergabe immer zum angetippten Gerät. tapped: Kennung des Geräts oder 'self'
// für dieses Gerät; active: das aktive andere Gerät ({ id, hasTrack }) oder null, wenn dieses Gerät das aktive ist;
// canCast: Hier ist ein übertragbarer Titel (nicht Spotify) geladen.
//   cast        von hier auf das Gerät
//   pull        vom aktiven anderen Gerät hierher
//   handoff     vom aktiven anderen Gerät auf das angetippte dritte
//   connect     nur verbinden: Die nächste Titelwahl spielt dort
//   disconnect  die Verbindung lösen (zurück auf dieses Gerät, dort läuft nichts mit)
//   none        schon das aktive Gerät
export function tapAction({ tapped, active, canCast }) {
  if (!active) return tapped === 'self' ? 'none' : canCast ? 'cast' : 'connect';
  if (tapped === 'self') return active.hasTrack ? 'pull' : 'disconnect';
  if (tapped === active.id) return 'none';
  return active.hasTrack ? 'handoff' : canCast ? 'cast' : 'connect';
}

// ── Was unter dem Namen eines Geräts steht (MX Connect) ──────
// Beim gewählten Gerät, was dort läuft; bei allen anderen, was ein Tipp bewirkt. Ein zweiter Titel, der irgendwo pausiert,
// steht nur da, wenn ein Tipp ihn auch fortsetzt: Sonst fragt man sich, welcher von beiden gemeint ist.
export function deviceText({ current, track, playing, connected, self, action, moving, blocked }) {
  if (moving) return moving;
  if (current) {
    if (track) return playing ? [track.name, track.artist].filter(Boolean).join(' · ') : `Pausiert · ${track.name}`;
    if (connected) return 'Verbunden. Wähle einen Titel.';
    return self ? 'Hier läuft gerade nichts' : 'Bereit';
  }
  if (blocked) return blocked === 'local' ? 'Geht nicht mit Musik von diesem PC' : 'Geht nicht mit Spotify-Titeln';
  if (action === 'connect' && track) return `Pausiert · ${track.name}`;
  return action === 'cast' || action === 'pull' || action === 'handoff' ? 'Hier weiterhören' : 'Hier hören';
}

// ── Vorgriff halten ──────────────────────────────────────────
// Nach einem Befehl zeigt die Anzeige sofort, was daraus werden soll (guess). Die nächsten Abfragen kennen den Befehl
// aber oft noch nicht: Das Gerät muss ihn erst holen, ausführen und melden. Ohne Halten sprang die Anzeige dann kurz
// auf den alten Stand zurück und wieder vor (Warteschlange und Titel flackerten). Darum gilt der Vorgriff weiter, bis
// das Gerät ihn bestätigt, höchstens HOLD_MS lang.
export const HOLD_MS = 3000;
const sameIds = (a, b) => {
  const n = Math.min(a.length, b.length, 5);
  for (let i = 0; i < n; i++) if (a[i]?.id !== b[i]?.id) return false;
  // Leer gegen gefüllt ist nie dasselbe; sonst zählen die ersten Titel (gemeldet wird nur ein Ausschnitt)
  return Boolean(a.length) === Boolean(b.length);
};
const CONFIRMS = {
  playing: (device, value) => device.playing === value,
  shuffle: (device, value) => device.shuffle === value,
  repeat: (device, value) => device.repeat === value,
  track: (device, value) => (value.id ? device.track?.id === value.id : device.track?.name === value.name),
  upcoming: (device, value) => Array.isArray(device.upcoming) && sameIds(device.upcoming, value),
};
// Ein neuer Befehl kommt zu einem noch offenen dazu (dreimal schnell „Weiter“): gemeinsam halten, Frist neu
export function addHold(hold, guess, now) {
  const patch = { ...hold?.patch, ...guess };
  // Eine schon gehaltene Stelle ist seitdem weitergelaufen
  if (hold && guess.position === undefined && patch.position !== undefined && patch.playing !== false) patch.position += (now - hold.at) / 1000;
  return { patch, at: now, until: now + HOLD_MS };
}
// Stand des Geräts (frisch abgefragt) mit dem Vorgriff: { device, hold }; hold ist null, sobald alles bestätigt oder die
// Frist um ist. Die Stelle läuft mit, solange der gehaltene Titel spielt.
export function applyHold(device, hold, now) {
  if (!hold || now >= hold.until) return { device, hold: null };
  const { position, duration, volume, ...rest } = hold.patch;
  const open = Object.keys(rest).filter((key) => CONFIRMS[key] && !CONFIRMS[key](device, rest[key]));
  // Nur gespult oder leiser gestellt: dafür gibt es keine sichere Bestätigung, es zählt, ob der Wert schon passt
  const at = position === undefined ? null : position + (device.playing && rest.playing !== false ? (now - hold.at) / 1000 : 0);
  const seeking = at !== null && Math.abs(device.position - at) > 3;
  const turning = volume !== undefined && Math.abs(device.volume - volume) > 0.02;
  if (!open.length && !seeking && !turning) return { device, hold: null };
  return {
    device: { ...device, ...rest, ...(at !== null && { position: at }), ...(duration !== undefined && { duration }), ...(volume !== undefined && { volume }) },
    hold,
  };
}

// Nur was sich wirklich geändert hat, bekommt ein neues Objekt: Titel und Warteschlange kommen mit jeder Abfrage neu an
// und ließen sonst alle anderthalb Sekunden die ganze Liste neu zeichnen
const same = (a, b) => a === b || JSON.stringify(a) === JSON.stringify(b);
export function keepSame(next, before) {
  if (!before) return next;
  return {
    ...next,
    ...(next.track && same(next.track, before.track) && { track: before.track }),
    ...(next.origin && same(next.origin, before.origin) && { origin: before.origin }),
    ...(next.upcoming && same(next.upcoming, before.upcoming) && { upcoming: before.upcoming }),
  };
}

// Warteschlange des anderen Geräts, wie sie nach einem Befehl aussehen soll (Abstände zählen vom laufenden Titel)
export function optimisticQueue(device, name, arg) {
  const list = device?.upcoming;
  if (!Array.isArray(list)) return null;
  if (name === 'removeFromQueue') return { upcoming: list.filter((_, n) => n !== arg?.offset - 1) };
  if (name === 'clearQueue') return { upcoming: [] };
  if (name === 'queueNext') return { upcoming: [...arg.tracks, ...list] };
  // Gemeldet wird höchstens ein Ausschnitt: Nur bei einer kurzen Schlange steht ihr Ende wirklich da
  if (name === 'queueAdd') return list.length < 25 ? { upcoming: [...list, ...arg.tracks] } : null;
  if (name === 'moveInQueue') {
    const next = [...list];
    const [moved] = next.splice(arg.offset - 1, 1);
    if (!moved) return null;
    next.splice(arg.to - 1, 0, moved);
    return { upcoming: next };
  }
  if (name === 'jumpTo' && arg?.offset > 0) return stepTo(device, arg.offset);
  return null;
}

// ── Schnell reagieren ────────────────────────────────────────
// Was die Anzeige eines anderen Geräts sofort zeigt, bevor es antwortet: bei "next" und "previous" springt die Stelle
// auf 0, bei "next" mit bekannter Warteschlange steht gleich der nächste Titel da (und die Warteschlange ist um einen
// kürzer). Liefert die zu ändernden Felder oder null (kein Titel, anderer Befehl).
export function optimisticStep(device, name) {
  if ((name !== 'next' && name !== 'previous') || !device?.track) return null;
  if (name === 'previous') return { position: 0 };
  return stepTo(device, 1) || { position: 0 };
}

// Der Titel offset Plätze hinter dem laufenden spielt, die davor sind vorbei
function stepTo(device, offset) {
  const list = Array.isArray(device?.upcoming) ? device.upcoming : [];
  const first = list[offset - 1];
  if (!first || !device.track) return null;
  const rest = list.slice(offset);
  return {
    position: 0,
    upcoming: rest,
    duration: Number.isFinite(first.durationMs) && first.durationMs > 0 ? first.durationMs / 1000 : device.duration,
    track: {
      name: first.name,
      artist: first.artist,
      album: device.track.album && first.albumId && first.albumId === device.track.albumId ? device.track.album : first.album || '',
      imageId: first.imageId ?? null,
      ...(first.id && { id: first.id, albumId: first.albumId ?? null, artistId: first.artistId ?? null }),
    },
  };
}

// Mehrere Befehle, die zusammen ankommen, nacheinander ausführen; pause() dazwischen, nicht davor oder danach
export async function inOrder(commands, run, pause) {
  for (let i = 0; i < commands.length; i++) {
    if (i) await pause();
    run(commands[i]);
  }
}
