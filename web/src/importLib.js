// Playlist-Import: Titellisten lesen (CSV, M3U, Text) und mit der eigenen Bibliothek abgleichen

// Normalisiert Titel/Namen für den Vergleich: klein, ohne Akzente, ohne Klammern und "feat."
export function norm(s) {
  return String(s || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\(.*?\)|\[.*?\]/g, ' ')
    .replace(/\s-\s.*$/, ' ')
    .replace(/\b(feat|ft)\b\.?.*$/, ' ')
    .replace(/&/g, ' and ')
    // Buchstaben und Ziffern jeder Schrift behalten: Mit nur a–z blieb von „カワキヲアメク“ oder „無能“ nichts übrig,
    // solche Titel wurden nie gefunden, obwohl sie auf dem Server lagen (Maxim 8.12.). \p{M}: japanische Zeichen
    // tragen nach NFD ihr Dakuten einzeln
    .replace(/[^\p{L}\p{N}\p{M}]+/gu, ' ')
    .trim();
}

function artistTokens(s) {
  return String(s || '')
    .split(/,|&|\band\b|\bfeat\b\.?|\bft\b\.?|;|\//i)
    .map(norm)
    .filter(Boolean);
}

// Ähnlichkeit zweier Zeichenketten von 0 bis 1, über gemeinsame Buchstabenpaare
export function similarity(a, b) {
  if (a === b) return 1;
  if (a.length < 2 || b.length < 2) return 0;
  const pairs = new Map();
  for (let i = 0; i < a.length - 1; i++) {
    const pair = a.slice(i, i + 2);
    pairs.set(pair, (pairs.get(pair) || 0) + 1);
  }
  let shared = 0;
  for (let i = 0; i < b.length - 1; i++) {
    const pair = b.slice(i, i + 2);
    const left = pairs.get(pair) || 0;
    if (left > 0) {
      pairs.set(pair, left - 1);
      shared++;
    }
  }
  return (2 * shared) / (a.length + b.length - 2);
}

const SIMILAR = 0.82;

// Bereitet die Bibliothek einmal vor und liefert eine Suche. Sie gibt { track, exact } zurück oder null.
// exact: Titel gleich und ein Künstler passt (ein gleiches Album gibt den Ausschlag).
// Sonst, als unsicherer Treffer: derselbe Künstler mit einem sehr ähnlichen Titel – für abweichende
// Schreibweisen wie "Pt. 2" und "Part 2" oder einen Tippfehler.
export function matcher(library) {
  const byTitle = new Map();
  const byArtist = new Map();
  for (const c of library) {
    const title = norm(c.title);
    if (!title) continue;
    const entry = { track: c, title, artists: artistTokens(c.artist), album: norm(c.album) };
    if (byTitle.has(title)) byTitle.get(title).push(entry);
    else byTitle.set(title, [entry]);
    for (const artist of entry.artists) {
      if (byArtist.has(artist)) byArtist.get(artist).push(entry);
      else byArtist.set(artist, [entry]);
    }
  }
  return (want) => {
    const title = norm(want.title);
    if (!title) return null;
    const wantArtists = artistTokens(want.artist);
    const wantAlbum = norm(want.album);
    let best = null;
    let bestScore = 0;
    for (const c of byTitle.get(title) || []) {
      let score = 1;
      if (wantArtists.some((a) => c.artists.some((h) => h === a || h.includes(a) || a.includes(h)))) score += 2;
      else if (wantArtists.length) continue; // Titel gleich, Künstler passt nicht: kein Treffer
      if (wantAlbum && c.album === wantAlbum) score += 0.5;
      if (score > bestScore) {
        best = c.track;
        bestScore = score;
      }
    }
    if (best) return { track: best, exact: true };

    for (const artist of wantArtists) {
      for (const c of byArtist.get(artist) || []) {
        const contained = Math.min(title.length, c.title.length) >= 5 && (c.title.startsWith(title) || title.startsWith(c.title));
        const score = contained ? 0.9 : similarity(title, c.title);
        if (score >= SIMILAR && score > bestScore) {
          best = c.track;
          bestScore = score;
        }
      }
    }
    return best ? { track: best, exact: false } : null;
  };
}

// Eine Playlist in der Reihenfolge ihrer Wunschliste: Titel an ihren Platz, was fehlt als { Missing } dazwischen.
// tracks: Titel der Playlist (Jellyfin), wanted: [{ title, artist, album, id }]. Die gemerkte Liste kann veraltet
// sein: Steht ein Eintrag ohne Id in Wahrheit schon in der Playlist, rückt der Titel an seinen Platz, statt oben
// „Nicht vorhanden“ zu zeigen und ihn unten noch einmal anzuhängen (Abuzz' „Chromed“, 8.12.). Nur sichere Treffer.
// Was die Liste gar nicht kennt, steht am Ende.
export function placeWishlist(tracks, wanted) {
  if (!wanted.length) return tracks;
  const waiting = new Map();
  for (const track of tracks) {
    if (waiting.has(track.Id)) waiting.get(track.Id).push(track);
    else waiting.set(track.Id, [track]);
  }
  const used = new Set();
  const linked = wanted.map((entry) => {
    const track = entry.id ? waiting.get(entry.id)?.shift() : null;
    if (track) used.add(track);
    return track || null;
  });
  // Erst nach den festen Zuordnungen, damit kein Eintrag einem anderen seinen Titel wegnimmt
  let spare = tracks.filter((track) => !used.has(track));
  const rows = [];
  wanted.forEach((entry, i) => {
    if (linked[i]) return rows.push(linked[i]);
    if (spare.length) {
      const find = matcher(spare.map((track) => ({ track, title: track.Name, artist: track.Artists?.join(', ') || track.AlbumArtist || '', album: track.Album || '' })));
      const hit = find(entry);
      if (hit?.exact) {
        spare = spare.filter((track) => track !== hit.track.track);
        return rows.push(hit.track.track);
      }
    }
    // Ein zugeordneter Titel, der aus der Playlist entfernt wurde, taucht nicht als fehlend auf
    if (!entry.id) rows.push({ Missing: true, Name: entry.title, Artist: entry.artist });
    return undefined;
  });
  return rows.concat(spare);
}

// CSV-Parser (Anführungszeichen, Trennzeichen und Zeilenumbrüche in Feldern)
export function parseCSV(text, delimiter = ',') {
  text = String(text).replace(/^﻿/, '');
  const rows = [];
  let row = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          cell += '"';
          i++;
        } else quoted = false;
      } else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === delimiter) {
      row.push(cell);
      cell = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(cell);
      cell = '';
      if (row.some((c) => c !== '')) rows.push(row);
      row = [];
    } else cell += ch;
  }
  row.push(cell);
  if (row.some((c) => c !== '')) rows.push(row);
  return rows;
}

const TITLE_COLUMNS = ['track name', 'title', 'name', 'track', 'track title', 'song', 'titel'];
const ARTIST_COLUMNS = ['artist name(s)', 'artist names', 'artist name', 'artist', 'artists', 'künstler', 'kuenstler', 'interpret'];
const ALBUM_COLUMNS = ['album name', 'album'];

// Tabelle mit Kopfzeile (Exportify und ähnliche; Komma, Semikolon oder Tabulator). Ohne Titelspalte null.
function fromTable(text) {
  const firstLine = text.replace(/^﻿/, '').split(/\r?\n/, 1)[0];
  const delimiter = [',', ';', '\t'].map((d) => [d, firstLine.split(d).length]).sort((a, b) => b[1] - a[1])[0][0];
  const rows = parseCSV(text, delimiter);
  if (rows.length < 2) return null;
  const head = rows[0].map((h) => h.trim().toLowerCase());
  const find = (names) => head.findIndex((h) => names.includes(h));
  const iT = find(TITLE_COLUMNS);
  const iA = find(ARTIST_COLUMNS);
  const iAl = find(ALBUM_COLUMNS);
  if (iT < 0) return null;
  return rows.slice(1).map((r) => ({
    title: (r[iT] || '').trim(),
    artist: iA >= 0 ? (r[iA] || '').replace(/;/g, ', ').trim() : '',
    album: iAl >= 0 ? (r[iAl] || '').trim() : '',
  }));
}

// "Künstler - Titel" in einer Zeile. Die Reihenfolge ist nicht sicher, deshalb gilt die Zeile als lose:
// findet der Abgleich nichts, probiert er es mit vertauschten Seiten.
function fromLine(line) {
  const text = line.replace(/^\s*\d{1,3}[.)]\s+/, '').trim();
  const cut = /\s[-–—]\s/.exec(text);
  if (!cut) return { title: text, artist: '', album: '' };
  return { title: text.slice(cut.index + cut[0].length).trim(), artist: text.slice(0, cut.index).trim(), album: '', loose: true };
}

// Liest eine Titelliste: CSV mit Kopfzeile, M3U-Playlist oder einfachen Text mit einem Titel je Zeile.
// Gibt [{ title, artist, album, loose? }] zurück.
export function tracksFromText(text) {
  text = String(text || '');
  let tracks;
  if (/^﻿?#EXTM3U|^#EXTINF:/m.test(text)) {
    tracks = text
      .split(/\r?\n/)
      .filter((line) => line.startsWith('#EXTINF:'))
      .map((line) => fromLine(line.slice(line.indexOf(',') + 1)));
  } else {
    tracks = fromTable(text) || text.split(/\r?\n/).filter((line) => line.trim() && !line.startsWith('#')).map(fromLine);
  }
  return tracks.filter((t) => t.title);
}

// Gleicht eine Wunschliste ab: [{ title, artist, found, exact }], found ist der Titel aus der Bibliothek oder null
export function matchAll(wanted, library) {
  const find = matcher(library);
  return wanted.map((want) => {
    let hit = find(want);
    if (!hit && want.loose) {
      // "Titel - Künstler" statt "Künstler - Titel": ab hier mit den richtigen Seiten weiter
      const swapped = { title: want.artist, artist: want.title };
      hit = find(swapped);
      if (hit) want = swapped;
    }
    return { title: want.title, artist: want.artist, found: hit?.track || null, exact: Boolean(hit?.exact) };
  });
}
