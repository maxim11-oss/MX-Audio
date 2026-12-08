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

// Für das Herz: zu jedem Song alle Ids mit Herz, damit „Entfernen“ jede Version trifft.
// known: Die Liste kam von Jellyfin und ist vollständig. Dann sagt sie, welche Titel ein Herz haben; sonst zählt, was
// der Titel selbst mitbringt (item.favorite, kann veraltet sein).
export function versionIndex(items, { known = true } = {}) {
  const byKey = new Map();
  const ids = new Set();
  for (const item of items || []) {
    const key = songKey(item);
    ids.add(item.Id ?? item.id);
    if (!key) continue;
    byKey.set(key, [...(byKey.get(key) || []), { id: item.Id ?? item.id, ms: lengthMs(item) }]);
  }
  return {
    known: Boolean(known && items),
    has: (id) => ids.has(id),
    // Ids aller Versionen von item mit Herz (ohne item selbst)
    others(item) {
      const id = item?.Id ?? item?.id;
      const ms = lengthMs(item);
      return (byKey.get(songKey(item)) || []).filter((v) => v.id !== id && sameLength(v.ms, ms)).map((v) => v.id);
    },
  };
}

// Wiedergaben je Song statt je Eintrag (Maxim 8.12.: Single 91, Album 16, obwohl es derselbe Song ist).
// library: alle Titel der Bibliothek (Jellyfin-Einträge), ids: Titel der offenen Seite.
// Liefert { groups, all }: groups Id → Ids aller Versionen (die Id selbst zuerst), all alle Ids zum Abfragen.
// cap: höchstens so viele Ids insgesamt (der Dienst zählt höchstens 300 je Anfrage); die Titel der Seite gehen vor,
// fehlt danach Platz, bleibt ein Titel bei seiner eigenen Zahl.
export function versionGroups(library, ids, cap = 300) {
  const byId = new Map();
  const byKey = new Map();
  for (const item of library || []) {
    const id = item.Id ?? item.id;
    if (!id) continue;
    byId.set(id, item);
    const key = songKey(item);
    if (key) byKey.set(key, [...(byKey.get(key) || []), item]);
  }
  const page = [...new Set(ids)];
  const all = new Set(page);
  const groups = {};
  for (const id of page) {
    const item = byId.get(id);
    const ms = lengthMs(item);
    const others = item ? (byKey.get(songKey(item)) || []).filter((v) => (v.Id ?? v.id) !== id && sameLength(lengthMs(v), ms)).map((v) => v.Id ?? v.id) : [];
    const fresh = others.filter((o) => !all.has(o));
    if (all.size + fresh.length > cap) {
      groups[id] = [id];
      continue;
    }
    for (const o of fresh) all.add(o);
    groups[id] = [id, ...others];
  }
  return { groups, all: [...all] };
}

// Zahlen je Eintrag (counts: Id → Zahl) zu Zahlen je Song für die Titel der Seite
export function sumVersions(groups, counts) {
  return Object.fromEntries(Object.entries(groups).map(([id, versions]) => [id, versions.reduce((sum, v) => sum + (Number(counts?.[v]) || 0), 0)]));
}

// Was das Herz zeigt. local: Ids -> true/false, was dieses Gerät gerade gesetzt hat und Jellyfin noch nicht bestätigt hat.
// own: hat genau dieser Titel ein Herz. others: andere Versionen desselben Songs mit Herz. Der Song gilt als gespeichert
// (shown), sobald eine Version ein Herz hat: so steht er auch in den Favoriten.
export function heartState(item, local, index) {
  const own = local[item.id] ?? (item.spotify || item.local || !index.known ? Boolean(item.favorite) : index.has(item.id));
  const others = item.spotify || item.local ? [] : index.others(item).filter((id) => local[id] ?? true);
  return { own, others, shown: own || others.length > 0 };
}

// Was ein Druck auf das Herz tut. Grau: genau dieser Titel bekommt ein Herz, andere Versionen bleiben unberührt.
// Grün: das Herz geht von allen Versionen weg (sonst bliebe der Song in den Favoriten). wanted erzwingt eine Richtung.
export function heartPlan(item, local, index, wanted) {
  const state = heartState(item, local, index);
  const want = wanted ?? !state.shown;
  return { wanted: want, ids: want ? [item.id] : [item.id, ...state.others], before: { [item.id]: state.own, ...Object.fromEntries(state.others.map((id) => [id, true])) } };
}

// Ranglisten (Statistik): Einträge derselben Aufnahme zu einem zusammenlegen, Wiedergaben addiert (Maxim 8.12.: „Party
// With The Boys“ als Single 91 und auf NITROUS 20, in der Statistik stand nur die Single). itemOf liefert den
// Jellyfin-Eintrag oder Titel eines Eintrags. Der Eintrag mit den meisten Wiedergaben steht für den Song, die
// Reihenfolge folgt danach den Summen. extra: weitere Zahlen, die mit addiert werden (z. B. seconds).
export function mergeVersions(entries, itemOf, extra = []) {
  const byKey = new Map();
  const out = [];
  for (const entry of entries || []) {
    const item = itemOf(entry);
    const key = songKey(item);
    const twin = key ? (byKey.get(key) || []).find((other) => sameLength(lengthMs(itemOf(other.lead)), lengthMs(item))) : null;
    if (!twin) {
      const group = { lead: entry, plays: entry.plays || 0, sums: Object.fromEntries(extra.map((k) => [k, entry[k] || 0])) };
      if (key) byKey.set(key, [...(byKey.get(key) || []), group]);
      out.push(group);
      continue;
    }
    twin.plays += entry.plays || 0;
    for (const k of extra) twin.sums[k] += entry[k] || 0;
    if ((entry.plays || 0) > (twin.lead.plays || 0)) twin.lead = entry;
  }
  return out.map((g) => ({ ...g.lead, ...g.sums, plays: g.plays })).sort((a, b) => b.plays - a.plays);
}
