import { matchScore } from './searchText.js';

// Künstlernamen eines Titels: welche Namen es gibt, welche Id zu welchem gehört und wie ein Name ohne Id
// sicher zu seiner Künstlerseite führt. Reine Funktionen ohne Oberfläche (getestet in test/artistNames.test.js).
//
// Grundsatz: lieber nicht trennen als falsch trennen. Jellyfin liefert mehrere Künstler als getrennte
// ArtistItems; steht dort ein ganzer Name mit Komma oder "&" als ein Eintrag, kennt die Bibliothek ihn als ein
// Konto ("Tyler, the Creator") und er bleibt ganz. Nur wo es keine Einträge gibt (alte gemerkte Sitzungen),
// wird der Anzeigetext an eindeutigen Trennern zerlegt.

// Eindeutige Trenner zwischen zwei Künstlern (Leerzeichen gehören dazu: "Hall&Oates" bleibt ganz)
const SEPARATOR = /^(, |; | & | feat\. | ft\. )/i;
const SEPARATOR_AT = /, |; | & | feat\. | ft\. /i;

// Bekannte Namen, die selbst einen Trenner enthalten. Sie werden nie zerlegt, auch wenn die Bibliothek sie
// in einer alten Sitzung nicht mehr verrät.
const WHOLE_NAMES = [
  'Tyler, the Creator',
  'Earth, Wind & Fire',
  'Simon & Garfunkel',
  'Crosby, Stills, Nash & Young',
  'Crosby, Stills & Nash',
  'Emerson, Lake & Palmer',
  'Blood, Sweat & Tears',
  'Peter, Bjorn and John',
  'Hall & Oates',
  'Brooks & Dunn',
  'Kool & the Gang',
  'Sly & the Family Stone',
  'Bob Marley & The Wailers',
  'Mumford & Sons',
  'Years & Years',
  'Florence & the Machine',
  'Marina & the Diamonds',
  'Echo & the Bunnymen',
  'Katrina & the Waves',
  'Martha & the Vandellas',
  'Gladys Knight & the Pips',
  'Huey Lewis & the News',
  'Prince & The Revolution',
  'Tom Petty & the Heartbreakers',
  'Derek & the Dominos',
  'Bruce Springsteen & The E Street Band',
];

// Namen und ihre Vergleichsformen werden pro Titel dutzendfach gebraucht (jede Playlist, jede Suche). normalize()
// und die Regex sind am Handy teuer, deshalb merkt sich ein kleiner Speicher die Ergebnisse je Ausgangstext.
const memo = (fn) => {
  const cache = new Map();
  return (value) => {
    const key = typeof value === 'string' ? value : String(value ?? '');
    let out = cache.get(key);
    if (out === undefined) {
      if (cache.size >= 5000) cache.clear();
      out = fn(key);
      cache.set(key, out);
    }
    return out;
  };
};
const clean = memo((value) => value.normalize('NFC').replace(/\s+/g, ' ').trim());
const fold = memo((value) => clean(value).toLocaleLowerCase());

// Vergleichsform ohne Akzente: "Réma" und "Rema" sind derselbe Künstler
const plain = memo((name) => fold(name).normalize('NFD').replace(/\p{M}/gu, ''));

// Gleicher Name, ohne auf Groß- und Kleinschreibung oder doppelte Leerzeichen zu achten
export const sameName = (a, b) => {
  const left = fold(a);
  return left !== '' && left === fold(b);
};

// Länge zuerst: "Crosby, Stills, Nash & Young" vor "Crosby, Stills & Nash"
const longestFirst = (names) => names.map(clean).filter(Boolean).sort((a, b) => b.length - a.length);
const WHOLE_SORTED = longestFirst(WHOLE_NAMES);

// "A, B & C" → [{ name: 'A', sep: '' }, { name: 'B', sep: ', ' }, { name: 'C', sep: ' & ' }]
// known: Namen, die ganz bleiben sollen (zusätzlich zu den fest eingebauten). Ein ganzer Name zählt nur, wenn
// danach ein Trenner oder das Ende folgt. Ohne Trenner im Text kommt genau ein Name zurück.
export function splitArtistNames(text, known = []) {
  const source = String(text ?? '').trim();
  if (!source) return [];
  // Fast jeder Titel hat genau einen Namen. Beim Öffnen einer großen Playlist läuft das für jeden davon
  if (!SEPARATOR_AT.test(source)) {
    const name = clean(source);
    return name ? [{ name, sep: '' }] : [];
  }
  const whole = known.length ? longestFirst([...known, ...WHOLE_NAMES]) : WHOLE_SORTED;
  const out = [];
  let pos = 0;
  let sep = '';
  while (pos < source.length) {
    let end = -1;
    for (const name of whole) {
      if (source.slice(pos, pos + name.length).toLocaleLowerCase() !== name.toLocaleLowerCase()) continue;
      const rest = source.slice(pos + name.length);
      if (!rest || SEPARATOR.test(rest)) {
        end = pos + name.length;
        break;
      }
    }
    if (end < 0) {
      const next = SEPARATOR_AT.exec(source.slice(pos));
      end = next ? pos + next.index : source.length;
    }
    const name = clean(source.slice(pos, end));
    if (name) {
      out.push({ name, sep });
      sep = '';
    }
    const found = SEPARATOR.exec(source.slice(end));
    if (!found) break;
    // Ein leerer Eintrag ("A, , B") behält den ersten Trenner nicht doppelt
    if (!sep) sep = found[1];
    pos = end + found[1].length;
  }
  return out.map((item, i) => ({ name: item.name, sep: i === 0 ? '' : item.sep || ', ' }));
}

// Die Künstler eines Titels als Liste { id, name, sep, check } in der Reihenfolge der Anzeige.
//  id    Jellyfin-Id oder null (dann wird beim Klick über den Namen gesucht)
//  sep   Text vor dem Namen (", ", " & " …); der erste hat keinen
//  check Die Id stammt aus einer alten Sitzung und ist nicht sicher dem Namen zugeordnet: vor dem Öffnen prüfen
// Leere Liste: nichts zum Verlinken (Spotify, Titel ohne Künstlerseite) – dann bleibt der Text einfach Text.
export function artistsOf(track) {
  if (!track || track.spotify) return [];
  if (Array.isArray(track.artists)) {
    const list = track.artists
      .filter((a) => a && typeof a.name === 'string' && clean(a.name))
      .map((a, i) => ({ id: typeof a.id === 'string' && a.id ? a.id : null, name: clean(a.name), sep: i === 0 ? '' : ', ', check: false }));
    if (list.length) return list;
  }
  return legacyArtists(track);
}

// Gemerkte Sitzungen und Warteschlangen aus früheren Versionen kennen nur artist ("A, B"), mainArtist und artistId
function legacyArtists(track) {
  const text = clean(track.artist);
  const id = typeof track.artistId === 'string' && track.artistId ? track.artistId : null;
  if (!text || !id) return [];
  const main = clean(track.mainArtist);
  // Ein Künstler (oder ein Name mit Trenner, den mainArtist als ganzen bestätigt): wie bisher mit der gemerkten Id
  if (!main || sameName(text, main)) return [{ id, name: main || text, sep: '', check: false }];
  const parts = splitArtistNames(text, [main]);
  if (parts.length < 2) return [{ id, name: text, sep: '', check: false }];
  // Die gemerkte Id gehörte zum ersten Namen (ArtistItems[0]); sicherheitshalber wird sie vor dem Öffnen geprüft
  return parts.map((part, i) => ({ id: i === 0 ? id : null, name: part.name, sep: part.sep, check: i === 0 }));
}

// Wohin ein Klick auf diesen Künstler führt. lookup(pfad, parameter) fragt Jellyfin (in der App: jf).
// Ergebnis: { type: 'artist', id, name } oder, wenn kein Künstler eindeutig passt, { type: 'search', term: name }.
// Nie ein anderer als der gemeinte Künstler: Es zählt nur ein exakt gleicher Name, bei mehreren Treffern
// mit verschiedenen Ids entscheidet die Suche.
export async function resolveArtist(entry, lookup) {
  const name = clean(entry?.name);
  if (!name) return null;
  if (entry.id && !entry.check) return { type: 'artist', id: entry.id, name };
  if (entry.id) {
    try {
      const item = await lookup(`Items/${entry.id}`);
      if (sameName(item?.Name, name)) return { type: 'artist', id: entry.id, name };
    } catch {
      // nicht erreichbar oder unbekannt: über den Namen weiter
    }
  }
  // Der Server reicht von Jellyfins Künstlerlisten nur Artists/AlbumArtists durch (server/music.js); Künstler ohne
  // eigenes Album (Gäste) stehen dafür in der Suche nach Künstlern über Items
  const queries = [
    ['Artists/AlbumArtists', { searchTerm: name, limit: 100 }],
    ['Items', { includeItemTypes: 'MusicArtist', recursive: true, searchTerm: name, limit: 100 }],
  ];
  for (const [path, params] of queries) {
    try {
      const found = await lookup(path, params);
      const hits = (found?.Items || []).filter((item) => item?.Id && sameName(item.Name, name));
      const ids = [...new Set(hits.map((item) => item.Id))];
      if (ids.length === 1) return { type: 'artist', id: ids[0], name: clean(hits[0].Name) };
      if (ids.length > 1) break;
    } catch {
      // diese Abfrage ging schief: die nächste oder die Suche
    }
  }
  return { type: 'search', term: name };
}

// Jellyfin-Eintrag → Künstlerliste für track.artists (Reihenfolge von ArtistItems). Leer, wenn es keine gibt;
// dann gilt der alte Weg über artist, mainArtist und artistId.
export function artistsFromItem(item) {
  const entries = (list) =>
    (Array.isArray(list) ? list : [])
      .filter((a) => a && typeof a.Name === 'string' && clean(a.Name))
      .map((a) => ({ id: typeof a.Id === 'string' && a.Id ? a.Id : null, name: clean(a.Name) }));
  const items = entries(item?.ArtistItems);
  if (!items.length) return [];
  // ArtistItems ist nicht immer vollständig (Suche, Favoriten: nur der erste) und schreibt Namen manchmal anders
  // ("Réma" statt "Rema"). Reihenfolge und Schreibweise kommen deshalb aus Artists, die Ids aus ArtistItems.
  const names = (Array.isArray(item.Artists) ? item.Artists : []).filter((name) => typeof name === 'string' && clean(name)).map(clean);
  const list = names.map((name) => ({ id: (items.find((a) => sameName(a.name, name)) || items.find((a) => plain(a.name) === plain(name)))?.id || null, name }));
  const missing = items.filter((a) => !names.some((name) => plain(name) === plain(a.name)));
  return tidyArtists([...list, ...missing], entries(item.AlbumArtists));
}

// ── Sammelnamen neben ihren Teilen ───────────────────────────────────────────────────────────────────────────
// Aus schlecht getaggten Dateien liefert Jellyfin den Sammelnamen und zusätzlich die einzelnen Künstler:
// "Bonez MC/DJ MAC/CrashDummy", "DJ MAC", "CrashDummy". Angezeigt wird jeder nur einmal.
const LIST_SEPARATOR = /\s+w\/\s+|\s*[/;]\s*|,\s*&\s+|,\s+|\s+&\s+|\s+(?:feat|ft)\.?\s+/i;
const TAG_SEPARATOR = /\s+w\/\s+|\s*[/;]\s*/;
const WHOLE_FOLDED = new Set(WHOLE_NAMES.map((name) => fold(name)));
const isWhole = (name) => WHOLE_FOLDED.has(fold(name));

// Eindeutige Trenner (", " "; " " feat. ") zerlegen auch ohne Beweis: Jellyfin legt aus "Kanye West, Ty Dolla $ign"
// einen einzigen Künstler an, obwohl es zwei sind. In Maxims Bibliothek (12.12.: 732 solche Namen) ist jeder ein
// Sammeleintrag, bis auf "Tyler, The Creator" (WHOLE_NAMES). " & " bleibt dabei ganz: "Lucry & Suena".
const clearParts = memo((name) => {
  const out = [];
  for (const part of artistParts(name)) {
    if (out.length && part.sep.trim() === '&') out[out.length - 1] += part.sep + part.name;
    else out.push(part.name);
  }
  return out.length > 1 ? out : null;
});

// list: [{ id, name }]. An eindeutigen Trennern wird immer zerlegt (clearParts), sonst nur mit Beweis: Ein Teil des
// Sammelnamens steht noch einmal als eigener Eintrag in der Liste oder ist (nur bei "/" und ";") der Albumkünstler.
// "AC/DC" oder "Mumford & Sons" bleiben so ganz. Ein herausgelöster Teil ohne Id wird beim Klick über den Namen gesucht.
// known: Einträge mit Id (Albumkünstler), aus denen ein herausgelöster Teil seine Id bekommt.
export function tidyArtists(list, known = []) {
  const entries = list.map((a) => ({ ...a, name: clean(a.name).replace(/^&\s+/, '') })).filter((a) => a.name);
  const out = [];
  const add = (entry) => {
    const at = out.findIndex((o) => plain(o.name) === plain(entry.name));
    if (at < 0) out.push(entry);
    else if (!out[at].id && entry.id) out[at] = { ...entry, name: out[at].name };
  };
  entries.forEach((entry, i) => {
    const others = entries.filter((o, j) => j !== i && !sameName(o.name, entry.name));
    const parts = (separator, proof) => {
      // Ohne Beweis wird nie zerlegt; das Aufteilen selbst kostet bei jedem Titel Zeit
      if (!proof.length) return null;
      const names = entry.name.split(separator).map(clean).filter(Boolean);
      return names.length > 1 && names.some((name) => proof.some((o) => sameName(o.name, name))) ? names : null;
    };
    const names = isWhole(entry.name) ? null : parts(LIST_SEPARATOR, others) || parts(TAG_SEPARATOR, known) || clearParts(entry.name);
    if (!names) return add(entry);
    const ids = [...others, ...known];
    names.forEach((name) => add({ ...entry, id: ids.find((o) => o.id && sameName(o.name, name))?.id || null, name }));
  });
  return out;
}

// ── Suche: nur einzelne Künstler ─────────────────────────────────────────────────────────────────────────────
// Jellyfin legt für Alben mit mehreren Namen in einem Album-Künstler-Feld Sammeleinträge an ("Kanye West, Ty Dolla
// $ign"). Die Suche zeigt sie nie; stattdessen kommen die einzelnen Künstler daraus.

// Teilnamen eines Eintrags; "featuring" und " w/ " gelten hier zusätzlich als Trenner. Ein Name: kein Sammeleintrag.
export function artistParts(name) {
  return splitArtistNames(clean(name).replace(/ featuring /gi, ' feat. ').replace(/ w\/ /gi, ' feat. '));
}

// Teilnamen, wenn der Eintrag aus mehreren Künstlern besteht, sonst null. exists(teilname) sagt, ob es einen
// Künstler dieses Namens gibt. Mit bekanntem Teilnamen ist es sicher ein Sammeleintrag; ohne nur bei eindeutigem
// Trenner (", " "; " " feat. "), nicht bei " & " allein ("Mumford & Sons" ist eine Band).
export function groupedArtist(name, exists = () => false) {
  const parts = artistParts(name);
  if (parts.length < 2) return null;
  if (parts.some((p) => exists(p.name))) return parts.map((p) => p.name);
  const clear = parts.slice(1).some((p) => p.sep.trim() !== '&');
  return clear ? parts.map((p) => p.name) : null;
}

const hasImage = (item) => Boolean(item?.ImageTags?.Primary);

// Aus den gefundenen Künstlern der Suche (artists, Jellyfin-Einträge) und Songs: nur einzelne Künstler.
//  artists    erst die Künstler, die zum Suchbegriff passen (genau, Anfang, enthalten; mit Bild vor ohne), dann der
//             Rest; darin auch die Einzelkünstler hinter Sammeleinträgen, soweit sie zum Suchbegriff passen
//  suggested  Einzelkünstler, die oft mit dem gesuchten zusammen vorkommen (Songs der Suche, Sammeleinträge),
//             jeweils mit oftWith = Name des gesuchten Künstlers
// lookup(pfad, parameter) fragt Jellyfin (in der App: jf). Fehler einzelner Abfragen schaden nicht.
export async function singleArtists({ term, artists, songs = [], lookup, maxSuggestions = 6, score = matchScore }) {
  const pool = [];
  const seen = new Set();
  for (const item of artists || []) {
    if (item?.Id && clean(item.Name) && !seen.has(item.Id)) {
      seen.add(item.Id);
      pool.push(item);
    }
  }
  const parsed = pool.map((item) => ({ item, parts: artistParts(item.Name) }));
  // Namen echter Einzelkünstler (kleingeschrieben → Eintrag)
  const byName = new Map();
  for (const { item, parts } of parsed) if (parts.length < 2) byName.set(fold(item.Name), item);
  const tried = new Set();
  const find = async (name) => {
    const key = fold(name);
    if (!key || byName.has(key) || tried.has(key)) return;
    tried.add(key);
    try {
      const found = await lookup('Items', { includeItemTypes: 'MusicArtist', recursive: true, searchTerm: clean(name), limit: 100 });
      const hit = (found?.Items || []).find((i) => i?.Id && sameName(i.Name, name) && artistParts(i.Name).length < 2);
      if (hit) byName.set(key, hit);
    } catch {
      // nicht erreichbar: der Teilname gilt als unbekannt
    }
  };
  const missing = [];
  for (const { parts } of parsed) for (const p of parts.length > 1 ? parts : []) if (!byName.has(fold(p.name)) && !missing.some((m) => sameName(m, p.name))) missing.push(p.name);
  await Promise.all(missing.slice(0, 12).map(find));

  const singles = [];
  const groups = [];
  for (const { item, parts } of parsed) {
    const grouped = parts.length > 1 ? groupedArtist(item.Name, (n) => byName.has(fold(n))) : null;
    if (grouped) groups.push(grouped);
    else singles.push(item);
  }
  // Rangfolge ohne Akzente: "beyonce" findet "Beyoncé" als genauen Treffer (searchText.js)
  const rank = (list) =>
    list
      .map((item, i) => ({ item, i, s: score(item.Name, term) }))
      .filter((x) => x.s !== null)
      .sort((a, b) => a.s - b.s || Number(hasImage(b.item)) - Number(hasImage(a.item)) || a.i - b.i)
      .map((x) => x.item);
  const ids = new Set(singles.map((s) => s.Id));
  const extras = [];
  for (const parts of groups) {
    for (const name of parts) {
      const item = byName.get(fold(name));
      if (item && !ids.has(item.Id) && !extras.some((e) => e.Id === item.Id)) extras.push(item);
    }
  }
  const relevant = rank([...singles, ...extras]);
  const relevantIds = new Set(relevant.map((r) => r.Id));
  const rest = singles.filter((s) => !relevantIds.has(s.Id));
  // Ohne passenden Einzelkünstler (der Suchbegriff passt nur auf den Sammeleintrag) kommen dessen Teilnamen
  const row = [...relevant, ...rest, ...(relevant.length ? [] : extras)];

  const suggested = [];
  const focus = relevant.length && relevant.length <= 3 ? relevant[0] : null;
  if (focus && maxSuggestions > 0) {
    const me = fold(focus.Name);
    const count = new Map();
    const bump = (name) => {
      const n = clean(name);
      const key = fold(n);
      if (!key || key === me || key.includes(me) || artistParts(n).length > 1) return;
      const entry = count.get(key) || { name: n, n: 0 };
      entry.n += 1;
      count.set(key, entry);
    };
    for (const song of songs) {
      const names = [...(Array.isArray(song?.Artists) ? song.Artists : []), ...(song?.ArtistItems || []).map((a) => a?.Name)].filter((n) => typeof n === 'string');
      if (!names.some((n) => fold(n) === me)) continue;
      new Set(names.map(clean)).forEach(bump);
    }
    for (const parts of groups) if (parts.some((n) => fold(n) === me)) parts.forEach(bump);
    const ranked = [...count.values()].sort((a, b) => b.n - a.n);
    await Promise.all(ranked.slice(0, maxSuggestions + 6).map((c) => find(c.name)));
    const taken = new Set(row.map((r) => r.Id));
    for (const c of ranked) {
      const item = byName.get(fold(c.name));
      if (!item || taken.has(item.Id)) continue;
      taken.add(item.Id);
      suggested.push({ ...item, oftWith: focus.Name });
      if (suggested.length >= maxSuggestions) break;
    }
  }
  return { artists: row, suggested };
}
