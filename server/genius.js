// Genius als zweite Quelle für SongDNA: Produzenten, Autoren, weitere Rollen und Samples pro Titel.
// Springt nur ein, wenn MusicBrainz für einen Titel keine Personen kennt (bei neuen Alben fast immer).
// Braucht einen Zugangsschlüssel (Client Access Token von genius.com/api-clients), am PC als GENIUS_TOKEN in der .env.

const API = 'https://api.genius.com';

// Gleiche Regeln wie fold in dna.js (hier wiederholt, damit genius.js ohne dna.js testbar bleibt)
const fold = (text) =>
  String(text || '')
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9а-яё$¥]+/g, '');
const bare = (title) => fold(String(title || '').replace(/\([^()]*\)|\[[^[\]]*\]/g, ' '));

// Freie Bezeichnungen aus custom_performances ("Mixing Engineer", "Label", "Recorded At" …) → Rolle wie in
// MB_ROLES (dna.js) oder null, wenn die Zeile keine Person beschreibt
export function roleFromLabel(label) {
  const text = String(label || '').toLowerCase();
  // Firmen, Rechte und Orte zuerst aussortieren ("Recorded At", "Mixed At" …)
  if (/label|publish|copyright|distribut|\bat\b|studio|manag|marketing|a&r|artwork|photo|design|video/.test(text)) return null;
  // Genaueres vor Allgemeinem: "mixing engineer" enthält "engineer"
  const rules = [
    [/remix/, 'Remix'],
    [/mix/, 'Mix'],
    [/master/, 'Mastering'],
    [/produc/, 'Produzent'],
    [/program/, 'Programmierung'],
    [/arrang/, 'Arrangeur'],
    [/compos/, 'Komponist'],
    [/lyric/, 'Texter'],
    [/writ/, 'Autor'],
    [/vocal|sing|rap|choir|feature/, 'Gesang'],
    [/engineer|record|assist/, 'Technik'],
  ];
  return rules.find(([pattern]) => pattern.test(text))?.[1] ?? null;
}

// Genius-Beziehungen → Samples in der Sprache von SongDNA (uses: dieser Titel verwendet, usedIn: wird verwendet in)
const USES = new Set(['samples', 'interpolates']);
const USED_IN = new Set(['sampled_in', 'interpolated_by']);

// Antwort von /songs/:id → { people: [[Name, Rolle]], uses, usedIn }
export function parseSong(song) {
  const people = [];
  const add = (name, role) => {
    if (name && role && !people.some(([have, haveRole]) => fold(have) === fold(name) && haveRole === role)) people.push([name, role]);
  };
  for (const artist of song?.producer_artists || []) add(artist.name, 'Produzent');
  for (const artist of song?.writer_artists || []) add(artist.name, 'Autor');
  for (const entry of song?.custom_performances || []) {
    const role = roleFromLabel(entry.label);
    for (const artist of entry.artists || []) add(artist.name, role);
  }
  const uses = [];
  const usedIn = [];
  for (const relation of song?.song_relationships || []) {
    const list = USES.has(relation.relationship_type) ? uses : USED_IN.has(relation.relationship_type) ? usedIn : null;
    if (!list) continue;
    for (const other of relation.songs || []) {
      // Andere Fassungen desselben Titels ("Physical Version", "Sped Up") sind keine Samples
      if (other?.title && bare(other.title) === bare(song.title)) continue;
      if (other?.title) list.push({ title: other.title, artist: other.primary_artist?.name || other.artist_names || '' });
    }
  }
  return { people, uses, usedIn };
}

// Treffer der Suche, der zu Titel und Hauptkünstler passt; sonst null (lieber nichts als fremde Credits)
export function pickHit(hits, title, artist) {
  const wantArtist = fold(artist);
  const songs = (hits || [])
    .filter((hit) => hit?.type === 'song' && hit.result)
    .map((hit) => hit.result)
    .filter((result) => {
      const names = [result.primary_artist?.name, ...(result.primary_artists || []).map((a) => a.name)].map(fold).filter(Boolean);
      return !wantArtist || names.some((name) => name === wantArtist || name.includes(wantArtist) || wantArtist.includes(name));
    });
  // Erst genau derselbe Titel (sonst gewinnt ein Remix), dann ohne Klammerzusätze
  const exact = songs.find((result) => fold(result.title) === fold(title));
  return (exact || songs.find((result) => bare(result.title) === bare(title)))?.id ?? null;
}

export function createGenius(token) {
  if (!token) return null;
  async function call(pathname) {
    const response = await fetch(`${API}${pathname}`, {
      headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
      signal: AbortSignal.timeout(12000),
    });
    if (response.status === 401) throw new Error('Genius lehnt den Schlüssel ab.');
    if (!response.ok) throw new Error(`Genius meldet Fehler ${response.status}.`);
    return (await response.json()).response;
  }
  // null: Genius kennt den Titel nicht
  async function track(title, artist) {
    const found = await call(`/search?q=${encodeURIComponent(`${artist} ${String(title).replace(/\([^)]*\)/g, ' ')}`.trim())}`);
    const id = pickHit(found?.hits, title, artist);
    if (!id) return null;
    const data = await call(`/songs/${id}?text_format=plain`);
    return parseSong(data?.song);
  }
  return { track };
}
