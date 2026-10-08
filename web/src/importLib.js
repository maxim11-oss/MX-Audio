// Playlist-Import: CSV lesen und Titel mit der eigenen Bibliothek abgleichen

// Normalisiert Titel/Namen für den Vergleich: klein, ohne Akzente, ohne Klammern und "feat."
export function norm(s) {
  return String(s || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/\(.*?\)|\[.*?\]/g, ' ')
    .replace(/\s-\s.*$/, ' ')
    .replace(/\b(feat|ft)\b\.?.*$/, ' ')
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function artistTokens(s) {
  return String(s || '')
    .split(/,|&|\band\b|\bfeat\b\.?|\bft\b\.?|;|\//i)
    .map(norm)
    .filter(Boolean);
}

// Bereitet die Bibliothek einmal vor und liefert eine Suche: Titel muss gleich sein, ein Künstler muss
// passen, ein gleiches Album gibt den Ausschlag. Ohne Treffer null.
export function matcher(library) {
  const byTitle = new Map();
  for (const c of library) {
    const key = norm(c.title);
    if (!key) continue;
    const entry = { track: c, artists: artistTokens(c.artist), album: norm(c.album) };
    if (byTitle.has(key)) byTitle.get(key).push(entry);
    else byTitle.set(key, [entry]);
  }
  return (want) => {
    const wantArtists = artistTokens(want.artist);
    const wantAlbum = norm(want.album);
    let best = null;
    let bestScore = 0;
    for (const c of byTitle.get(norm(want.title)) || []) {
      let score = 1;
      if (wantArtists.some((a) => c.artists.some((h) => h === a || h.includes(a) || a.includes(h)))) score += 2;
      else if (wantArtists.length) continue; // Titel gleich, Künstler passt nicht: kein Treffer
      if (wantAlbum && c.album === wantAlbum) score += 0.5;
      if (score > bestScore) {
        best = c.track;
        bestScore = score;
      }
    }
    return best;
  };
}

// CSV-Parser (Anführungszeichen, Kommas und Zeilenumbrüche in Feldern)
export function parseCSV(text) {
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
    else if (ch === ',') {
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

// Liest eine Exportify-/Spotify-CSV und gibt [{title, artist, album}] zurück
export function tracksFromCSV(text) {
  const rows = parseCSV(text);
  if (rows.length < 2) return [];
  const head = rows[0].map((h) => h.trim().toLowerCase());
  const find = (...names) => head.findIndex((h) => names.includes(h));
  const iT = find('track name', 'title', 'name', 'track');
  const iA = find('artist name(s)', 'artist names', 'artist name', 'artist', 'artists');
  const iAl = find('album name', 'album');
  if (iT < 0) return [];
  return rows
    .slice(1)
    .map((r) => ({
      title: (r[iT] || '').trim(),
      artist: iA >= 0 ? (r[iA] || '').replace(/;/g, ', ').trim() : '',
      album: iAl >= 0 ? (r[iAl] || '').trim() : '',
    }))
    .filter((t) => t.title);
}
