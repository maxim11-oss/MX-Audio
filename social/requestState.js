// Stand einer Anfrage bei Lidarr: angefragt, lädt, wird einsortiert, da oder Problem. Hier steht nur die Logik, ohne Netz
// und ohne fremde Pakete: Der Vergleichsdienst und die App (mit älterem Dienst) rechnen damit gleich.
//
// „Da“ sagt allein Jellyfin. Was sich nicht erfragen ließ, bleibt unbekannt (undefined) und wird nie zu „lädt“.

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
// Ohne eine einzige Datei so lange nach der Anfrage: Dann hat Lidarr wohl keine Quelle
export const NO_SOURCE_MS = 3 * DAY;
// So lange darf Jellyfin brauchen, bis es heruntergeladene Dateien zeigt
export const IMPORT_MS = 6 * HOUR;

// Namen vergleichbar machen: klein, ohne Akzente, Satzzeichen und Leerraum; alle Schriften bleiben erhalten
export function plain(text) {
  const lower = String(text ?? '').toLowerCase().trim();
  const key = lower.replace(/ß/g, 'ss').replace(/\$/g, 's').replace(/&/g, 'and').normalize('NFKD').replace(/[̀-ͯ]/g, '').normalize('NFC').replace(/[^\p{L}\p{N}]+/gu, '');
  return key || lower.replace(/\s+/g, '');
}

// „Album (Deluxe Edition)“, „Album [Explicit]“ und „Album - Single“ meinen dasselbe Album, „Album (Live)“ nicht
const EDITION = /\s*[([](?![^()[\]]*\blive\b)[^()[\]]*\b(?:deluxe|expanded|edition|version|explicit|clean|bonus|remaster(?:ed)?|anniversary|feat|ft|with)\b[^()[\]]*[)\]]/giu;
export function albumKey(title) {
  const text = String(title ?? '').replace(/\s+-\s+(single|ep)\s*$/i, '');
  return plain(text.replace(EDITION, '')) || plain(text);
}

// „A & B“, „A feat. B“, „A, B“: auch die einzelnen Namen zählen
export function artistKeys(text) {
  const whole = String(text ?? '');
  return [...new Set([whole, ...whole.split(/\s*[,;/]\s*|\s+(?:feat\.?|ft\.?|featuring|x|&|and|und)\s+/i)].map(plain).filter(Boolean))];
}
export const sameArtist = (a, b) => {
  const other = new Set(artistKeys(b));
  return artistKeys(a).some((key) => other.has(key));
};

// Aus den Treffern der Lidarr-Suche das gewünschte Album: gleicher Name und gleicher Künstler, sonst nichts. Ein Album,
// das nur ähnlich heißt, wäre eine Bestellung, die niemand wollte.
export function pickAlbum(results, { artist, title }) {
  const albums = (results || []).map((result) => result?.album).filter((album) => album?.foreignAlbumId && sameArtist(album.artist?.artistName, artist));
  return albums.find((album) => plain(album.title) === plain(title)) || albums.find((album) => albumKey(album.title) === albumKey(title)) || null;
}

// Was Lidarr an einem Download auszusetzen hat, in verständlichen Worten
const REASONS = [
  [/no space|not enough space|disk.*full|free space/i, 'Auf dem Server ist kein Platz mehr.'],
  [/stalled|no connections|no seeders/i, 'Der Download steht, weil ihn gerade niemand anbietet.'],
  [/reporting an error|download.*failed|failed download/i, 'Der Download ist gescheitert. Lidarr sucht eine andere Quelle.'],
  [/download client.*(unavailable|not available|unable)|unable to (connect|communicate)|connection refused/i, 'Das Download-Programm am Server antwortet nicht.'],
  [/permission|access.*denied|not accessible|does not exist|path/i, 'Lidarr kommt an die geladenen Dateien nicht heran.'],
  [/no files found|eligible|match|similar|manual|missing tracks|unmatched|not.*import/i, 'Die Musik ist geladen, aber Lidarr kann sie nicht zuordnen.'],
];
export function reasonText(item) {
  const texts = [item?.errorMessage, ...(item?.statusMessages || []).flatMap((message) => [...(message?.messages || []), message?.title])].filter(Boolean);
  for (const [pattern, text] of REASONS) if (texts.some((one) => pattern.test(one))) return text;
  return 'Der Download hängt. Da muss jemand in Lidarr nachsehen.';
}

const ofEntry = (entry) => (item) => (entry.kind === 'artist' ? item.artist?.foreignArtistId === entry.id : item.album?.foreignAlbumId === entry.id);
// Diese Einträge der Warteschlange sind durch: Ihre Dateien zählen schon beim Album
const DONE = new Set(['imported', 'ignored']);
const WAITING = new Set(['queued', 'paused', 'delay', 'downloadClientUnavailable']);

// Alle Downloads zu einer Anfrage zusammen (ein Album kann in mehreren Teilen kommen)
function fromQueue(entry, queue) {
  const items = queue.filter(ofEntry(entry)).filter((item) => !DONE.has(item.trackedDownloadState));
  if (!items.length) return null;
  const bad = items.find((item) => item.trackedDownloadStatus === 'warning' || item.trackedDownloadStatus === 'error' || /^failed/.test(item.trackedDownloadState || '') || item.status === 'failed');
  if (bad) return { state: 'problem', text: reasonText(bad) };
  const size = items.reduce((sum, item) => sum + (Number(item.size) || 0), 0);
  const left = items.reduce((sum, item) => sum + (Number(item.sizeleft) || 0), 0);
  if (items.every((item) => /^import/.test(item.trackedDownloadState || '') || item.status === 'completed')) return { state: 'importing', text: 'Geladen, wird einsortiert.' };
  if (items.every((item) => WAITING.has(item.status))) return { state: 'requested', text: 'Eine Quelle ist gefunden, der Download wartet noch.' };
  return { state: 'loading', progress: size > 0 ? Math.min(1, Math.max(0, 1 - left / size)) : null, text: '' };
}

// Der Stand einer Anfrage.
// entry: { id, kind, at, before, filesAt, … } aus requestBook.js
// facts: found  Treffer in Jellyfin { id, tracks } (bei einem Künstler: Zahl seiner Alben), null: nicht da, undefined: nicht erreichbar
//        album  Lidarrs Album, null: kennt es nicht (mehr), undefined: unbekannt
//        queue  Lidarrs Warteschlange, undefined: unbekannt (antwortet gerade nicht)
// Ergebnis: { state: 'requested' | 'loading' | 'importing' | 'here' | 'problem', progress?, text, itemId? }
export function stateOf(entry, { found, album, queue } = {}, now = Date.now()) {
  const files = Number(album?.statistics?.trackFileCount) || 0;
  const total = Number(album?.statistics?.totalTrackCount || album?.statistics?.trackCount) || 0;
  const active = queue ? fromQueue(entry, queue) : null;

  if (found) {
    // Lagen vor der Anfrage schon einzelne Titel da, zählt erst, was dazukam. Und solange Lidarr mehr Dateien hat oder
    // noch lädt, ist Jellyfin noch nicht fertig.
    const grown = found.tracks > (entry.before || 0) || (total > 0 && found.tracks >= total);
    if (grown && !(files > found.tracks) && !(active && total > found.tracks)) {
      return { state: 'here', itemId: found.id, text: total > found.tracks ? `${found.tracks} von ${total} Titeln` : '' };
    }
  }
  if (active) return active;
  if (files > (entry.before || 0)) {
    if (found !== undefined && entry.filesAt && now - entry.filesAt > IMPORT_MS) return { state: 'problem', text: 'Die Musik ist geladen, aber noch nicht in der Bibliothek aufgetaucht.' };
    return { state: 'importing', text: 'Geladen, wird einsortiert.' };
  }
  if (entry.kind !== 'artist' && album === null) return { state: 'problem', text: 'Lidarr kennt dieses Album nicht mehr.' };
  if (album && album.monitored === false) return { state: 'problem', text: 'Lidarr sucht nicht mehr danach.' };
  const release = Date.parse(album?.releaseDate || entry.release || '');
  if (release > now) return { state: 'requested', text: `Erscheint am ${new Date(release).toLocaleDateString('de-DE', { day: 'numeric', month: 'long', year: 'numeric' })}.` };
  // Ob gerade etwas lädt, weiß nur die Warteschlange: Ohne sie gibt es auch kein „keine Quelle gefunden“
  if (!queue) return { state: 'requested', text: 'Ob es schon lädt, ist gerade nicht zu erfahren.' };
  if (album && now - entry.at > NO_SOURCE_MS) return { state: 'problem', text: 'Lidarr hat noch keine Quelle gefunden.' };
  return { state: 'requested', text: 'Lidarr sucht eine Quelle.' };
}
