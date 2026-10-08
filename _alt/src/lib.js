// Kleine Helfer ohne Abhaengigkeiten. Laeuft im Browser (window.Lib) und in Node (Tests).
(function (root) {
  function fmt(sec) {
    sec = Math.max(0, Math.floor(sec || 0));
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return m + ':' + (s < 10 ? '0' : '') + s;
  }

  // Normalisiert Titel/Namen fuer den Vergleich: klein, ohne Akzente, ohne Klammern und "feat."
  function norm(s) {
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

  // Findet in "candidates" den besten Treffer fuer einen Spotify-Titel, sonst null.
  function bestMatch(want, candidates) {
    const t = norm(want.title);
    if (!t) return null;
    const wantArtists = artistTokens(want.artist);
    let best = null;
    let bestScore = 0;
    for (const c of candidates) {
      if (norm(c.title) !== t) continue;
      let score = 1;
      const have = artistTokens(c.artist);
      const overlap = wantArtists.some((a) => have.some((h) => h === a || h.includes(a) || a.includes(h)));
      if (overlap) score += 2;
      else if (wantArtists.length) continue; // Titel gleich, Kuenstler passt nicht: kein Treffer
      if (want.album && norm(c.album) === norm(want.album)) score += 0.5;
      if (score > bestScore) {
        best = c;
        bestScore = score;
      }
    }
    return best;
  }

  // CSV-Parser (Anfuehrungszeichen, Kommas und Zeilenumbrueche in Feldern)
  function parseCSV(text) {
    text = String(text).replace(/^﻿/, '');
    const rows = [];
    let row = [];
    let cell = '';
    let q = false;
    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      if (q) {
        if (ch === '"') {
          if (text[i + 1] === '"') {
            cell += '"';
            i++;
          } else q = false;
        } else cell += ch;
      } else if (ch === '"') q = true;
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

  // Liest eine Exportify-/Spotify-CSV und gibt [{title, artist, album}] zurueck
  function tracksFromCSV(text) {
    const rows = parseCSV(text);
    if (rows.length < 2) return [];
    const head = rows[0].map((h) => h.trim().toLowerCase());
    const find = (...names) => head.findIndex((h) => names.some((n) => h === n));
    const iT = find('track name', 'title', 'name', 'track');
    const iA = find('artist name(s)', 'artist names', 'artist name', 'artist', 'artists');
    const iAl = find('album name', 'album');
    if (iT < 0) return [];
    return rows
      .slice(1)
      .map((r) => ({
        title: (r[iT] || '').trim(),
        artist: iA >= 0 ? (r[iA] || '').replace(/;/g, ', ').trim() : '',
        album: iAl >= 0 ? (r[iAl] || '').trim() : ''
      }))
      .filter((t) => t.title);
  }

  function hashHue(str) {
    let h = 0;
    for (let i = 0; i < str.length; i++) h = (h * 31 + str.charCodeAt(i)) % 360;
    return h;
  }

  // Fuer die Suche: klein, ohne Akzente, Satzzeichen werden zu Leerzeichen
  function fold(s) {
    return String(s || '')
      .toLowerCase()
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '')
      .replace(/[^\p{L}\p{N}]+/gu, ' ')
      .trim();
  }

  // Sucht in Titel, Kuenstler und Album. Jedes Wort muss vorkommen, Treffer im Titel stehen vorn.
  function searchTracks(term, tracks) {
    const words = fold(term).split(' ').filter(Boolean);
    if (!words.length) return tracks.slice();
    const inTitle = [];
    const rest = [];
    for (const t of tracks) {
      const title = fold(t.title);
      const hay = title + ' ' + fold(t.artist) + ' ' + fold(t.album);
      if (!words.every((w) => hay.includes(w))) continue;
      (words.every((w) => title.includes(w)) ? inTitle : rest).push(t);
    }
    return inTitle.concat(rest);
  }

  function albumKey(t) {
    return t.albumId || 'name:' + (t.album || '');
  }

  // Fasst Titel zu Alben zusammen, nach Namen sortiert. Titel ohne Album landen am Ende.
  function groupAlbums(tracks) {
    const map = new Map();
    for (const t of tracks) {
      const key = albumKey(t);
      let a = map.get(key);
      if (!a) {
        a = { key, name: t.album || '', artist: t.albumArtist || '', imgId: t.imgId, year: t.year || null, tracks: [], dur: 0 };
        map.set(key, a);
      }
      a.tracks.push(t);
      a.dur += t.dur || 0;
    }
    const list = Array.from(map.values());
    for (const a of list) {
      if (!a.artist) a.artist = a.tracks.every((t) => t.artist === a.tracks[0].artist) ? a.tracks[0].artist : 'Verschiedene Interpreten';
    }
    return list.sort((a, b) => (!a.name) - (!b.name) || a.name.localeCompare(b.name, 'de', { sensitivity: 'base', numeric: true }));
  }

  function artistKey(t) {
    return String(t.albumArtist || t.artist || '').toLowerCase();
  }

  // Fasst Titel nach Album-Kuenstler zusammen (sonst Titel-Kuenstler), nach Namen sortiert.
  // "albums" kommt aus groupAlbums; jeder Kuenstler bekommt die Alben, auf denen er vorkommt.
  function groupArtists(tracks, albums) {
    const map = new Map();
    for (const t of tracks) {
      const key = artistKey(t);
      let a = map.get(key);
      if (!a) {
        a = { key, name: t.albumArtist || t.artist || 'Unbekannt', artistId: null, imgId: t.imgId, tracks: [], albums: [], keys: new Set() };
        map.set(key, a);
      }
      if (!a.artistId && t.albumArtist && t.albumArtistId) a.artistId = t.albumArtistId;
      a.tracks.push(t);
      a.keys.add(albumKey(t));
    }
    const list = Array.from(map.values());
    for (const a of list) {
      a.albums = albums.filter((al) => a.keys.has(al.key));
      delete a.keys;
    }
    return list.sort((a, b) => a.name.localeCompare(b.name, 'de', { sensitivity: 'base', numeric: true }));
  }

  // Verstaerkung eines Web-Audio-Biquad-Filters in dB bei der Frequenz f
  function biquadDb(type, f0, gainDb, q, f, fs) {
    const A = Math.pow(10, gainDb / 40);
    const w0 = (2 * Math.PI * f0) / fs;
    const c = Math.cos(w0);
    const s = Math.sin(w0);
    let b0, b1, b2, a0, a1, a2;
    if (type === 'peaking') {
      const al = s / (2 * q);
      b0 = 1 + al * A;
      b1 = -2 * c;
      b2 = 1 - al * A;
      a0 = 1 + al / A;
      a1 = -2 * c;
      a2 = 1 - al / A;
    } else {
      const k = 2 * Math.sqrt(A) * (s / 2) * Math.SQRT2;
      const sg = type === 'lowshelf' ? 1 : -1;
      b0 = A * (A + 1 - sg * (A - 1) * c + k);
      b1 = sg * 2 * A * (A - 1 - sg * (A + 1) * c);
      b2 = A * (A + 1 - sg * (A - 1) * c - k);
      a0 = A + 1 + sg * (A - 1) * c + k;
      a1 = -sg * 2 * (A - 1 + sg * (A + 1) * c);
      a2 = A + 1 + sg * (A - 1) * c - k;
    }
    const w = (2 * Math.PI * f) / fs;
    const c1 = Math.cos(w), s1 = Math.sin(w), c2 = Math.cos(2 * w), s2 = Math.sin(2 * w);
    const num = Math.pow(b0 + b1 * c1 + b2 * c2, 2) + Math.pow(b1 * s1 + b2 * s2, 2);
    const den = Math.pow(a0 + a1 * c1 + a2 * c2, 2) + Math.pow(a1 * s1 + a2 * s2, 2);
    return 10 * Math.log10(num / den);
  }

  // Hoechste Anhebung (dB) der ganzen Equalizer-Kette. Benachbarte Baender addieren sich,
  // deshalb ist das mehr als der hoechste einzelne Regler.
  function eqPeakDb(gains, bands, fs, q) {
    let peak = 0;
    for (let k = 0; k <= 96; k++) {
      const f = 20 * Math.pow(1000, k / 96);
      let db = 0;
      for (let i = 0; i < bands.length; i++) {
        if (!gains[i]) continue;
        const type = i === 0 ? 'lowshelf' : i === bands.length - 1 ? 'highshelf' : 'peaking';
        db += biquadDb(type, bands[i], gains[i], q, f, fs);
      }
      if (db > peak) peak = db;
    }
    return peak;
  }

  const api = { fmt, norm, bestMatch, parseCSV, tracksFromCSV, hashHue, fold, searchTracks, albumKey, groupAlbums, artistKey, groupArtists, biquadDb, eqPeakDb };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Lib = api;
})(typeof window !== 'undefined' ? window : globalThis);
