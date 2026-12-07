// Derselbe Song auf mehreren Veröffentlichungen (Single und Album, Deluxe, Best-of): Wie bei Spotify gilt er als ein
// Song. Ein Herz auf einer Version gilt für alle, die Favoriten zeigen ihn nur einmal.
// Jellyfin kennt keine ISRC, deshalb zählen Name, Künstler und Länge. Nur Name und Künstler reichen nicht:
// „Intro“ von 50 Cent liegt auf drei Alben und ist jedes Mal ein anderer Song.
// Nimmt Jellyfin-Einträge (Name, Artists, RunTimeTicks) und Titel aus toTrack (name, artists/artist, durationMs).

const clean = (text) => String(text || '').toLowerCase().replace(/\s+/g, ' ').trim();

function artistNames(item) {
  if (Array.isArray(item.Artists) && item.Artists.length) return item.Artists;
  if (Array.isArray(item.artists) && item.artists.length) return item.artists.map((a) => a.name);
  return String(item.artist || item.AlbumArtist || '').split(',');
}

// Name und Künstler (Reihenfolge egal); die Länge prüft sameLength
export function songKey(item) {
  if (!item) return '';
  const name = clean(item.Name ?? item.name);
  if (!name) return '';
  const artists = artistNames(item).map(clean).filter(Boolean).sort();
  return `${name}\u0000${artists.join('\u0001')}`;
}

export const lengthMs = (item) => (item?.RunTimeTicks ? item.RunTimeTicks / 10000 : item?.durationMs || 0);

// Gleich lang genug, um dieselbe Aufnahme zu sein? a und b in Millisekunden, 0 heißt unbekannt.
export function sameLength(a, b) {
  // Unbekannte Länge: lieber getrennt lassen als zwei verschiedene Songs zusammenlegen.
  // ±2 s fängt die Stille am Anfang oder Ende einer Albumversion ab, ein Radio Edit bleibt ein eigener Song.
  if (!a || !b) return false;
  return Math.abs(a - b) <= 2000;
}

export const sameSong = (a, b) => {
  const key = songKey(a);
  return key !== '' && key === songKey(b) && sameLength(lengthMs(a), lengthMs(b));
};

// Jede Version nur einmal, in der Reihenfolge der Liste: Die erste gefundene Version steht für den Song
export function oneVersion(items) {
  const byKey = new Map();
  const out = [];
  for (const item of items || []) {
    const key = songKey(item);
    const seen = key ? byKey.get(key) : null;
    if (seen?.some((other) => sameLength(lengthMs(other), lengthMs(item)))) continue;
    if (key) byKey.set(key, [...(seen || []), item]);
    out.push(item);
  }
  return out;
}

// Für das Herz: zu jedem Song alle Ids mit Herz, damit „Entfernen“ jede Version trifft
export function versionIndex(items) {
  const byKey = new Map();
  for (const item of items || []) {
    const key = songKey(item);
    if (!key) continue;
    byKey.set(key, [...(byKey.get(key) || []), { id: item.Id ?? item.id, ms: lengthMs(item) }]);
  }
  return {
    // Ids aller Versionen von item mit Herz (ohne item selbst)
    others(item) {
      const id = item?.Id ?? item?.id;
      const ms = lengthMs(item);
      return (byKey.get(songKey(item)) || []).filter((v) => v.id !== id && sameLength(v.ms, ms)).map((v) => v.id);
    },
  };
}
