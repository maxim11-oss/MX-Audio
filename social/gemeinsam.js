import { sameLength } from './stats.js';

// „Was wir gemeinsam hören“ (Profil eines Freundes): Was zwei Konten beide hören und ein Tipp vom Freund.
// Reine Rechnung ohne Jellyfin, Speicher und Rechte; der Zugriff wird in friends.js geprüft (commonOf).
// Die Wiedergaben kommen aus period('all') in stats.js und gelten damit nach derselben Hörregel wie die
// Statistik (Hälfte, höchstens 4 Minuten, ab STRICT_SINCE). Single und Album derselben Aufnahme zählen wie dort
// als ein Song (Name, Künstler, Länge ±2 s).

export const COMMON_ARTISTS = 6; // Kandidaten; die App zeigt drei, nachdem sie Sammelnamen („A & B“) aussortiert hat
export const COMMON_TRACKS = 3;
export const TIP_MIN_PLAYS = 3;

const byId = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
const byName = (a, b) => String(a.name).localeCompare(String(b.name), 'de') || byId(a.id, b.id);
// Gemeinsames zuerst: nach dem kleineren der beiden Werte (50 und 2 sind weniger gemeinsam als 10 und 9), dann nach
// der Summe, dann nach dem Namen, damit die Reihenfolge nie vom Zufall der Kennungen abhängt
const shared = (a, b) => Math.min(b.mine, b.theirs) - Math.min(a.mine, a.theirs) || b.mine + b.theirs - (a.mine + a.theirs) || byName(a, b);

const trackOf = (row) => ({ id: row.id, name: row.item.name, artist: row.item.artist, albumId: row.item.albumId, hasImage: row.item.hasImage });

// mine, theirs: Map Kennung → Wiedergaben (items aus period). info(Kennung) → Eintrag aus stats.js (known) oder null.
// Ergebnis: { artists, tracks, tip }; leer, wo es nichts gibt. Nie etwas über Dritte: nur diese beiden Karten.
export function commonListening(mine, theirs, info) {
  const rows = [];
  for (const id of new Set([...mine.keys(), ...theirs.keys()])) {
    const item = info(id);
    if (item) rows.push({ id, item, mine: mine.get(id) || 0, theirs: theirs.get(id) || 0 });
  }

  // Künstler: Wiedergaben aller Versionen je Künstler (erster Künstler des Titels, wie die Statistik)
  const byArtist = new Map();
  for (const row of rows) {
    if (!row.item.artistId || !row.item.artistName) continue;
    const entry = byArtist.get(row.item.artistId) || { id: row.item.artistId, name: row.item.artistName, mine: 0, theirs: 0 };
    entry.mine += row.mine;
    entry.theirs += row.theirs;
    byArtist.set(row.item.artistId, entry);
  }
  const artists = [...byArtist.values()]
    .filter((entry) => entry.mine > 0 && entry.theirs > 0)
    .sort(shared)
    .slice(0, COMMON_ARTISTS);

  // Songs: Versionen zusammen. Die meistgehörte Version (beider zusammen) steht für den Song, deshalb zuerst die
  // meistgehörten; die Länge wird mit der des Vertreters verglichen.
  rows.sort((a, b) => b.mine + b.theirs - (a.mine + a.theirs) || byId(a.id, b.id));
  const groups = [];
  const byKey = new Map();
  for (const row of rows) {
    const key = row.item.song;
    const twin = key ? (byKey.get(key) || []).find((group) => sameLength(group.lead.item.ms, row.item.ms)) : null;
    if (twin) {
      twin.mine += row.mine;
      twin.theirs += row.theirs;
    } else {
      const group = { lead: row, mine: row.mine, theirs: row.theirs };
      groups.push(group);
      if (key) byKey.set(key, [...(byKey.get(key) || []), group]);
    }
  }
  const named = (group) => ({ ...trackOf(group.lead), mine: group.mine, theirs: group.theirs });
  const tracks = groups
    .filter((group) => group.mine > 0 && group.theirs > 0)
    .map(named)
    .sort(shared)
    .slice(0, COMMON_TRACKS);

  // Tipp: der meistgehörte Song des Freundes (mindestens 3 Wiedergaben), den man selbst über alle Versionen nie hörte.
  // Bei Gleichstand der mit dem kleineren Namen, damit die Antwort stabil bleibt.
  const tipGroup = groups
    .filter((group) => group.mine === 0 && group.theirs >= TIP_MIN_PLAYS)
    .sort((a, b) => b.theirs - a.theirs || byName(trackOf(a.lead), trackOf(b.lead)))[0];
  const tip = tipGroup ? { ...trackOf(tipGroup.lead), plays: tipGroup.theirs } : null;

  return { artists, tracks, tip };
}
