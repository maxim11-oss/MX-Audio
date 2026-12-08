import { fold, bare } from './fold.js';

// Titel einer Bibliotheks-Ausgabe den Titeln einer MusicBrainz-Ausgabe zuordnen.
// Zuerst über Disc und Position (Jellyfin ParentIndexNumber/IndexNumber gegen medium position/track position),
// dann über den Namen. Beides wird gegengeprüft: Sind beide Längen bekannt, dürfen sie höchstens 10 s auseinanderliegen
// („Song“ und „Song (Live)“ heißen ohne Klammer gleich, an derselben Stelle stehen sie selten). Ein leerer
// Namensschlüssel ordnet nie etwas zu. Jeder MusicBrainz-Titel wird höchstens einmal vergeben.

const TOLERANCE = 10;

export const trackSeconds = (ticks) => (ticks > 0 ? Math.round(ticks / 1e7) : null);
const msToSeconds = (ms) => (ms > 0 ? ms / 1000 : null);

// tracks: [{ id, name, disc?, pos?, seconds? }] → Map Titel-Id → { entry, medium } (Eintrag der MusicBrainz-Ausgabe)
export function matchTracks(release, tracks) {
  const media = release?.media || [];
  const entries = [];
  media.forEach((medium, m) =>
    (medium.tracks || []).forEach((entry, i) =>
      entries.push({
        entry,
        medium,
        disc: Number(medium.position) || m + 1,
        pos: Number(entry.position) || i + 1,
        key: bare(entry.title),
        alt: entry.recording?.title ? bare(entry.recording.title) : '',
        full: fold(entry.title),
        seconds: msToSeconds(entry.length ?? entry.recording?.length),
        order: entries.length,
      })
    )
  );
  const byPosition = new Map();
  for (const e of entries) if (!byPosition.has(`${e.disc}:${e.pos}`)) byPosition.set(`${e.disc}:${e.pos}`, e);

  const result = new Map();
  const used = new Set();
  const wanted = tracks.map((track) => ({
    id: track.id,
    disc: track.disc || (media.length === 1 ? entries[0]?.disc ?? null : null),
    hasDisc: Boolean(track.disc),
    pos: track.pos || null,
    seconds: track.seconds || null,
    key: bare(track.name),
    full: fold(track.name),
  }));
  const titleOk = (t, e) => Boolean(t.key) && (t.key === e.key || (e.alt !== '' && t.key === e.alt));
  const lengthKnown = (t, e) => t.seconds != null && e.seconds != null;
  const lengthOk = (t, e) => lengthKnown(t, e) && Math.abs(t.seconds - e.seconds) <= TOLERANCE;
  const lengthWrong = (t, e) => lengthKnown(t, e) && !lengthOk(t, e);

  // 1. Position
  for (const t of wanted) {
    if (!t.disc || !t.pos) continue;
    const e = byPosition.get(`${t.disc}:${t.pos}`);
    if (!e || used.has(e) || lengthWrong(t, e)) continue;
    if (titleOk(t, e) || lengthOk(t, e)) {
      used.add(e);
      result.set(t.id, e);
    }
  }
  // 2. Name (Rückfall), mit Länge als Gegenprobe
  for (const t of wanted) {
    if (result.has(t.id) || !t.key) continue;
    const candidates = entries.filter((e) => !used.has(e) && titleOk(t, e) && !lengthWrong(t, e));
    if (!candidates.length) continue;
    const score = (e) => [
      e.full === t.full ? 0 : 1,
      t.hasDisc && e.disc === t.disc ? 0 : 1,
      lengthKnown(t, e) ? Math.abs(t.seconds - e.seconds) : TOLERANCE + 1,
      t.pos ? Math.abs(e.pos - t.pos) : 0,
      e.order,
    ];
    candidates.sort((a, b) => {
      const x = score(a);
      const y = score(b);
      for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) return x[i] - y[i];
      return 0;
    });
    used.add(candidates[0]);
    result.set(t.id, candidates[0]);
  }
  return result;
}
