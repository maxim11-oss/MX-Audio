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

const clean = (value) => String(value ?? '').normalize('NFC').replace(/\s+/g, ' ').trim();
const fold = (value) => clean(value).toLocaleLowerCase();

// Gleicher Name, ohne auf Groß- und Kleinschreibung oder doppelte Leerzeichen zu achten
export const sameName = (a, b) => {
  const left = fold(a);
  return left !== '' && left === fold(b);
};

// "A, B & C" → [{ name: 'A', sep: '' }, { name: 'B', sep: ', ' }, { name: 'C', sep: ' & ' }]
// known: Namen, die ganz bleiben sollen (zusätzlich zu den fest eingebauten). Ein ganzer Name zählt nur, wenn
// danach ein Trenner oder das Ende folgt. Ohne Trenner im Text kommt genau ein Name zurück.
export function splitArtistNames(text, known = []) {
  const source = String(text ?? '').trim();
  if (!source) return [];
  const whole = [...known, ...WHOLE_NAMES]
    .map(clean)
    .filter(Boolean)
    .sort((a, b) => b.length - a.length);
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
  const items = Array.isArray(item?.ArtistItems) ? item.ArtistItems : [];
  return items
    .filter((a) => a && typeof a.Name === 'string' && clean(a.Name))
    .map((a) => ({ id: typeof a.Id === 'string' && a.Id ? a.Id : null, name: clean(a.Name) }));
}
