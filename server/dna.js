import fs from 'node:fs';
import path from 'node:path';
import { fold, bare } from './fold.js';
import { matchTracks, trackSeconds } from './match.js';

// SongDNA: Graph aus Songs und Personen der eigenen Bibliothek. Der Index kommt aus Jellyfin (Interpreten, People)
// und wächst mit den Angaben von MusicBrainz (Produzenten, Autoren, Samples) und Genius, die beim Öffnen einer
// Song-Seite (oder beim Vorladen des nächsten Titels) pro Album/Titel einmal geholt und in data/dna.json gemerkt
// werden. Die Titelliste selbst liegt am PC in data/dna-library.json.

const DAY = 24 * 60 * 60 * 1000;
// Alben ohne Treffer oder ohne Personen kommen nach 14, dann nach 60 Tagen noch einmal dran
const RECHECK_DAYS = [14, 60];
const INDEX_AGE = 10 * 60 * 1000;
// So lange wartet eine Song-Anfrage auf MusicBrainz/Genius; danach antwortet sie mit dem, was da ist (complete:
// false), der Abruf läuft im Hintergrund weiter und die Seite fragt von selbst nach. Vorher 15 s: Die Karte im
// Player blieb bei jedem neuen Album so lange leer.
const WAIT_EXTRA = 1500;
// So lange wartet eine Song-Anfrage auf den Bibliotheks-Index; danach antwortet sie aus dem einen Titel
const WAIT_INDEX = 2500;
// Bibliothek in Seiten: Am Handy geht jede Antwort durch die Capacitor-Brücke, eine einzige mit ~14 MB hing dort
export const PAGE = 2000;
const FIELDS = 'People,ArtistItems,Album,AlbumId,ProductionYear,AlbumArtist,ProviderIds';
// In der Android-App läuft dieser Teil im UI-Thread der WebView (Browser-Kontext); am PC unter Node nicht
const inBrowser = typeof window !== 'undefined';
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// Eine gemeinsame Funktion für dna.js, credits.js und genius.js (fold.js)
export { fold, bare };

export const MAIN = 'Hauptkünstler';
export const GUEST = 'Mitwirkender Künstler';
// Jellyfin-People-Typen (wie ROLES in web/src/credits.jsx)
const PEOPLE_ROLES = {
  Composer: 'Komponist',
  Lyricist: 'Texter',
  Writer: 'Autor',
  Producer: 'Produzent',
  Arranger: 'Arrangeur',
  Mixer: 'Mix',
  Engineer: 'Technik',
  Conductor: 'Dirigent',
  Remixer: 'Remix',
};
// MusicBrainz-Beziehungstypen (Künstler → Aufnahme, Werk oder Release). instrument, vocal und performer haben
// Attribute und gehen über rolesOf. Gesang, Instrumente und Chor stehen in der Oberfläche in der Gruppe „Künstler“
// (web/src/dna.jsx: unbekannte Rollen fallen dorthin), Mastering in der Gruppe „Produktion und Technik“.
export const MB_ROLES = {
  producer: 'Produzent',
  composer: 'Komponist',
  lyricist: 'Texter',
  writer: 'Autor',
  mix: 'Mix',
  engineer: 'Technik',
  recording: 'Technik',
  mastering: 'Mastering',
  arranger: 'Arrangeur',
  orchestrator: 'Orchestrierung',
  vocal: 'Gesang',
  conductor: 'Dirigent',
  remixer: 'Remix',
  programming: 'Programmierung',
  'performing orchestra': 'Orchester',
};
// Die häufigsten Instrumente auf Deutsch; alles andere bleibt im Original (mit großem Anfangsbuchstaben)
const INSTRUMENTS = {
  guitar: 'Gitarre',
  'electric guitar': 'E-Gitarre',
  'acoustic guitar': 'Akustikgitarre',
  'classical guitar': 'Konzertgitarre',
  'steel guitar': 'Steel-Gitarre',
  'bass guitar': 'Bass',
  bass: 'Bass',
  'electric bass guitar': 'E-Bass',
  'double bass': 'Kontrabass',
  drums: 'Schlagzeug',
  'drum kit': 'Schlagzeug',
  'drum machine': 'Drumcomputer',
  percussion: 'Percussion',
  piano: 'Klavier',
  'electric piano': 'E-Piano',
  keyboard: 'Keyboard',
  keyboards: 'Keyboard',
  synthesizer: 'Synthesizer',
  organ: 'Orgel',
  violin: 'Violine',
  viola: 'Bratsche',
  cello: 'Cello',
  strings: 'Streicher',
  flute: 'Flöte',
  saxophone: 'Saxophon',
  'alto saxophone': 'Altsaxophon',
  'tenor saxophone': 'Tenorsaxophon',
  'baritone saxophone': 'Baritonsaxophon',
  'soprano saxophone': 'Sopransaxophon',
  trumpet: 'Trompete',
  trombone: 'Posaune',
  horn: 'Horn',
  'french horn': 'Waldhorn',
  tuba: 'Tuba',
  harp: 'Harfe',
  clarinet: 'Klarinette',
  oboe: 'Oboe',
  bassoon: 'Fagott',
  banjo: 'Banjo',
  mandolin: 'Mandoline',
  harmonica: 'Mundharmonika',
  accordion: 'Akkordeon',
  turntable: 'Plattenspieler',
  turntables: 'Plattenspieler',
  sampler: 'Sampler',
  tambourine: 'Tamburin',
  timpani: 'Pauken',
  vibraphone: 'Vibraphon',
  xylophone: 'Xylophon',
  bagpipes: 'Dudelsack',
  recorder: 'Blockflöte',
};
// Zusätze, die keine Instrumente sind
const MODIFIERS = new Set(['additional', 'guest', 'solo', 'minor', 'co', 'assistant', 'assisted', 'executive', 'associate', 'task', 'uncredited', 'instrument']);
const VOCALS = {
  'lead vocals': 'Gesang',
  'background vocals': 'Hintergrundgesang',
  'choir vocals': 'Chor',
  'spoken vocals': 'Sprecher',
};
const capital = (text) => text.charAt(0).toUpperCase() + text.slice(1);

// Rollen aus einer MusicBrainz-Beziehung (Künstler → …): meist eine, bei instrument eine je Instrument
export function rolesOf(relation) {
  const type = relation?.type;
  const attributes = (relation?.attributes || []).map((attribute) => String(attribute).toLowerCase());
  if (type === 'instrument' || type === 'performer') {
    // Ohne Angabe, welches Instrument, steht da nichts Brauchbares
    const roles = attributes.filter((attribute) => !MODIFIERS.has(attribute)).map((attribute) => INSTRUMENTS[attribute] || capital(attribute));
    return [...new Set(roles)];
  }
  if (type === 'vocal') {
    const named = attributes.map((attribute) => VOCALS[attribute]).filter(Boolean);
    // Gastgesang nur für den Hauptgesang eines Gastes; Hintergrund und Chor behalten ihren Namen
    if (attributes.includes('guest') && !named.some((role) => role !== 'Gesang')) return ['Gastgesang'];
    return named.length ? [...new Set(named)] : ['Gesang'];
  }
  const role = MB_ROLES[type];
  return role ? [role] : [];
}
// Rollen, die für das ganze Album gelten, wenn sie am Release hängen
const ALBUM_ROLES = new Set(['Produzent', 'Mix', 'Mastering', 'Technik']);

// ---------- reine Logik (ohne Netz) ----------

// Rollen einer Person auf einem Titel: ohne Doppelte, in der Reihenfolge des Auftretens
function addRole(map, key, name, role, imageId = null) {
  let person = map.get(key);
  if (!person) map.set(key, (person = { key, name, roles: [], main: false, imageId }));
  if (!person.imageId && imageId) person.imageId = imageId;
  if (role && !person.roles.includes(role)) person.roles.push(role);
  return person;
}

// Personen über ihre MusicBrainz-Id (MBID) zusammenführen statt über den Namen: dieselbe Person mit verschiedenen
// Schreibweisen ist eine, Namensvettern sind zwei. Schlüssel ist der gefaltete Name; hat ein zweiter Mensch denselben
// Namen, bekommt er "<name>-<MBID-Anfang>". Namen ohne MBID (Jellyfin, Genius) gehen zu der Person, der der Name
// eindeutig gehört, sonst zum einfachen Schlüssel.
function makeResolver(extras) {
  const byMbid = new Map(); // MBID → Schlüssel
  const taken = new Set();
  const byName = new Map(); // gefalteter Name → Schlüssel (null: gehört mehreren)
  for (const album of Object.values(extras)) {
    for (const entry of Object.values(album?.tracks || {})) {
      for (const [name, , mbid] of entry.people || []) {
        const folded = fold(name);
        if (!mbid || !folded) continue;
        let key = byMbid.get(mbid);
        if (!key) {
          key = taken.has(folded) ? `${folded}-${mbid.slice(0, 8)}` : folded;
          taken.add(key);
          byMbid.set(mbid, key);
        }
        const have = byName.get(folded);
        if (have === undefined) byName.set(folded, key);
        else if (have !== key) byName.set(folded, null);
      }
    }
  }
  return (name, mbid) => {
    const folded = fold(name);
    if (!folded) return '';
    return (mbid && byMbid.get(mbid)) || byName.get(folded) || folded;
  };
}

// items: Jellyfin-Titel (mit People, ArtistItems), extras: { Album-Id: { tracks: { Titel-Id: { people, uses, usedIn } } } }
// people-Einträge: [Name, Rolle] oder [Name, Rolle, MBID]
// enrich: credits.enrich (ergänzt Gäste); pause: wird bei großen Schleifen gelegentlich abgewartet (Browser)
export async function buildIndex(items, extras = {}, enrich = (item) => item, pause = null) {
  const tracks = new Map(); // Titel-Id → { id, name, year, artists, albumId, imageId, people: Map, uses, usedIn }
  const persons = new Map(); // key → { key, name, imageId, trackIds: Set, lib }
  const byTitle = new Map(); // bare(Titel) → [Titel]
  const albumTracks = new Map(); // Album-Id → [Titel]
  const albumMbids = new Map(); // Album-Id → MusicBrainz-Release-Id aus Jellyfin
  const resolve = makeResolver(extras);
  let count = 0;
  for (const raw of items) {
    if (pause && ++count % 500 === 0) await pause();
    if (!raw?.Id) continue;
    const item = enrich(raw);
    const artists = (item.Artists?.length ? item.Artists : item.AlbumArtist ? [item.AlbumArtist] : []).filter(Boolean);
    const artistImages = new Map((item.ArtistItems || []).map((artist) => [resolve(artist.Name), artist.Id]));
    const people = new Map();
    // lib: Name stammt aus der Bibliothek (nicht aus MusicBrainz) und gilt dann als Anzeigename der Person
    const libraryNames = new Set();
    artists.forEach((name, index) => {
      const key = resolve(name);
      if (!key) return;
      const person = addRole(people, key, name, index === 0 ? MAIN : GUEST, artistImages.get(key) || null);
      person.main = true;
      libraryNames.add(key);
    });
    for (const entry of item.People || []) {
      const role = PEOPLE_ROLES[entry.Type];
      const key = resolve(entry.Name);
      if (role && key) {
        addRole(people, key, entry.Name, role);
        libraryNames.add(key);
      }
    }
    const extra = extras[item.AlbumId]?.tracks?.[item.Id];
    for (const [name, role, mbid] of extra?.people || []) {
      const key = resolve(name, mbid);
      if (key) addRole(people, key, name, role);
    }
    const track = {
      id: item.Id,
      name: item.Name || '',
      year: item.ProductionYear || null,
      artists,
      albumId: item.AlbumId || null,
      album: item.Album || '',
      albumArtist: item.AlbumArtist || '',
      imageId: item.ImageTags?.Primary ? item.Id : item.AlbumId || null,
      disc: item.ParentIndexNumber || null,
      pos: item.IndexNumber || null,
      seconds: trackSeconds(item.RunTimeTicks),
      people,
      uses: extra?.uses || [],
      usedIn: extra?.usedIn || [],
    };
    tracks.set(track.id, track);
    if (track.albumId) {
      if (!albumTracks.has(track.albumId)) albumTracks.set(track.albumId, []);
      albumTracks.get(track.albumId).push(track);
      const mbid = item.ProviderIds?.MusicBrainzAlbum;
      if (mbid && !albumMbids.has(track.albumId)) albumMbids.set(track.albumId, mbid);
    }
    const title = bare(track.name);
    if (title) byTitle.set(title, [...(byTitle.get(title) || []), track]);
    for (const person of people.values()) {
      let known = persons.get(person.key);
      if (!known) persons.set(person.key, (known = { key: person.key, name: person.name, imageId: null, trackIds: new Set(), lib: false }));
      // Anzeigename: der aus der Bibliothek, sonst der zuerst gesehene
      if (!known.lib && libraryNames.has(person.key)) {
        known.name = person.name;
        known.lib = true;
      }
      if (!known.imageId && person.imageId) known.imageId = person.imageId;
      known.trackIds.add(track.id);
    }
  }
  const partnerCache = new Map();
  return { tracks, persons, byTitle, albumTracks, albumMbids, partnerCache };
}

// Mitwirkende, die mit dieser Person auf Titeln stehen: Map key → gemeinsame Songs
export function partnersOf(index, key) {
  let counts = index.partnerCache.get(key);
  if (counts) return counts;
  counts = new Map();
  for (const id of index.persons.get(key)?.trackIds || []) {
    for (const other of index.tracks.get(id).people.keys()) {
      if (other !== key) counts.set(other, (counts.get(other) || 0) + 1);
    }
  }
  index.partnerCache.set(key, counts);
  return counts;
}

const personRef = (index, key) => {
  const person = index.persons.get(key);
  return { key, name: person.name, imageId: person.imageId };
};
const trackRef = (track) => ({ id: track.id, name: track.name, artists: track.artists, albumId: track.albumId, imageId: track.imageId, year: track.year });

// Titel in der Bibliothek zu "Titel + Künstler" (für Samples); null, wenn nicht vorhanden
export function findInLibrary(index, title, artist) {
  const wanted = fold(artist);
  const candidates = index.byTitle.get(bare(title)) || [];
  const hit = candidates.find((track) => !wanted || track.artists.some((name) => fold(name) === wanted || fold(name).includes(wanted) || wanted.includes(fold(name))));
  return hit || null;
}

export function matchSamples(index, list) {
  return (list || []).map((sample) => {
    const hit = findInLibrary(index, sample.title, sample.artist);
    return { title: sample.title, artist: sample.artist, id: hit?.id || null, imageId: hit?.imageId || null };
  });
}

export function songView(index, id, complete = true) {
  const track = index.tracks.get(id);
  if (!track) return null;
  const order = [...track.people.keys()];
  const people = [...track.people.values()]
    .map((person) => ({
      key: person.key,
      name: index.persons.get(person.key)?.name || person.name,
      roles: person.roles,
      main: person.main,
      imageId: index.persons.get(person.key)?.imageId || null,
      songs: index.persons.get(person.key).trackIds.size,
      partners: partnersOf(index, person.key).size,
    }))
    // Hauptkünstler zuerst, dann nach Zahl der Rollen und Songs; sonst bleibt die Reihenfolge
    .sort((a, b) => b.main - a.main || b.roles.length - a.roles.length || b.songs - a.songs || order.indexOf(a.key) - order.indexOf(b.key));
  return {
    track: { id: track.id, name: track.name, year: track.year, artists: track.artists, albumId: track.albumId, imageId: track.imageId },
    people,
    samples: { uses: matchSamples(index, track.uses), usedIn: matchSamples(index, track.usedIn) },
    complete,
  };
}

export function personView(index, key) {
  const person = index.persons.get(key);
  if (!person) return null;
  const songs = [...person.trackIds].map((id) => {
    const track = index.tracks.get(id);
    return { ...trackRef(track), roles: track.people.get(key).roles };
  });
  songs.sort((a, b) => (b.roles.includes(MAIN) - a.roles.includes(MAIN)) || (b.year || 0) - (a.year || 0));
  const partners = [...partnersOf(index, key)]
    .map(([other, count]) => ({ ...personRef(index, other), count }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name))
    .slice(0, 60);
  return { person: personRef(index, key), songs: songs.slice(0, 200), partners };
}

export function pairView(index, a, b) {
  if (!index.persons.has(a) || !index.persons.has(b)) return null;
  const songs = [];
  for (const id of index.persons.get(a).trackIds) {
    const track = index.tracks.get(id);
    if (!track.people.has(b)) continue;
    songs.push({ ...trackRef(track), rolesA: track.people.get(a).roles, rolesB: track.people.get(b).roles });
  }
  songs.sort((x, y) => (y.year || 0) - (x.year || 0));
  return { a: personRef(index, a), b: personRef(index, b), songs };
}

// MusicBrainz-Release (inc=recordings+artist-credits+…-rels) → pro Titel Rollen und Samples.
// tracks: [{ id, name, disc?, pos?, seconds? }] der Bibliothek; Abgleich zuerst über Disc und Position, dann über den
// Namen (match.js). people-Einträge: [Name, Rolle] oder [Name, Rolle, MBID] (die MBID steht nur beim ersten Eintrag
// einer Person auf dem Titel, das spart Platz in dna.json). Rollen am Release (Produzent, Mix, Mastering, Technik fürs
// ganze Album) gelten für jeden zugeordneten Titel, der für diese Rolle selbst nichts hat.
export function parseRelease(release, tracks) {
  const matched = matchTracks(release, tracks);
  const result = {};
  const creditName = (credit) => (credit || []).map((part) => part.name || part.artist?.name).filter(Boolean).join(', ');
  const addPerson = (people, relation) => {
    const name = relation.artist?.name;
    const mbid = relation.artist?.id;
    if (!name) return;
    for (const role of rolesOf(relation)) {
      if (people.some(([have, haveRole, haveMbid]) => haveRole === role && (mbid && haveMbid ? haveMbid === mbid : fold(have) === fold(name)))) continue;
      const seen = people.some(([have, , haveMbid]) => (mbid && haveMbid === mbid) || fold(have) === fold(name));
      people.push(seen || !mbid ? [name, role] : [name, role, mbid]);
    }
  };
  const releasePeople = [];
  for (const relation of release.relations || []) {
    if (relation['target-type'] === 'artist') addPerson(releasePeople, relation);
  }
  for (const track of tracks) {
    const hit = matched.get(track.id);
    if (!hit) continue;
    const people = [];
    const uses = [];
    const usedIn = [];
    for (const relation of hit.entry.recording?.relations || []) {
      const target = relation['target-type'];
      if (target === 'artist') addPerson(people, relation);
      else if (target === 'work' && relation.work) {
        // Komponist, Texter usw. hängen am Werk der Aufnahme
        for (const inner of relation.work.relations || []) if (inner['target-type'] === 'artist') addPerson(people, inner);
      } else if (target === 'recording' && relation.type === 'samples material' && relation.recording?.title) {
        const sample = { title: relation.recording.title, artist: creditName(relation.recording['artist-credit']) };
        // forward: dieser Titel sampelt den anderen; backward: dieser wird im anderen gesampelt
        (relation.direction === 'backward' ? usedIn : uses).push(sample);
      }
    }
    const own = new Set(people.map(([, role]) => role));
    for (const entry of releasePeople) {
      if (!ALBUM_ROLES.has(entry[1]) || own.has(entry[1])) continue;
      const seen = people.some(([have, , haveMbid]) => (entry[2] && haveMbid === entry[2]) || fold(have) === fold(entry[0]));
      people.push(seen ? [entry[0], entry[1]] : [...entry]);
    }
    result[track.id] = { people, uses, usedIn };
  }
  return result;
}

// ---------- Dienst ----------

// Nur die Felder, die buildIndex und credits.enrich lesen: Der Index braucht so rund ein Fünftel des Speichers, und
// die Kopie auf der Platte (dna-library.json) bleibt klein
export function compact(item) {
  return {
    Id: item.Id,
    Type: item.Type,
    Name: item.Name,
    Artists: item.Artists,
    AlbumArtist: item.AlbumArtist,
    Album: item.Album,
    AlbumId: item.AlbumId,
    ProductionYear: item.ProductionYear,
    ImageTags: item.ImageTags?.Primary ? { Primary: item.ImageTags.Primary } : undefined,
    IndexNumber: item.IndexNumber,
    ParentIndexNumber: item.ParentIndexNumber,
    RunTimeTicks: item.RunTimeTicks,
    ProviderIds: item.ProviderIds?.MusicBrainzAlbum ? { MusicBrainzAlbum: item.ProviderIds.MusicBrainzAlbum } : undefined,
    ArtistItems: (item.ArtistItems || []).map(({ Name, Id }) => ({ Name, Id })),
    People: (item.People || []).filter((p) => PEOPLE_ROLES[p.Type]).map(({ Name, Type }) => ({ Name, Type })),
  };
}

// Alle Titel der Bibliothek, Seite für Seite; doppelte (bei Änderungen zwischen zwei Seiten) nur einmal. Die erste
// Seite verrät die Gesamtzahl, die übrigen laufen dann parallel (am PC 4, am Handy 2 gleichzeitig wegen der Brücke).
export async function loadTracks(library, page = PAGE, parallel = inBrowser ? 2 : 4) {
  const ask = (start) =>
    library('Items', {
      includeItemTypes: 'Audio',
      recursive: 'true',
      fields: FIELDS,
      enableImageTypes: 'Primary',
      enableUserData: 'false',
      sortBy: 'SortName',
      startIndex: String(start),
      limit: String(page),
    }).then((data) => {
      if (!data) throw new Error('Jellyfin ist nicht verbunden.');
      return data;
    });
  const first = await ask(0);
  const pages = [first.Items || []];
  const total = first.TotalRecordCount;
  if (total) {
    // Gesamtzahl bekannt: restliche Seiten in Wellen zu je `parallel`
    const starts = [];
    for (let start = page; start < total; start += page) starts.push(start);
    for (let i = 0; i < starts.length; i += parallel) {
      const batch = await Promise.all(starts.slice(i, i + parallel).map(ask));
      pages.push(...batch.map((data) => data.Items || []));
    }
  } else {
    // Ohne Gesamtzahl: weiter, bis eine Seite nicht mehr voll ist
    for (let start = page; pages.at(-1).length >= page; start += page) pages.push((await ask(start)).Items || []);
  }
  const seen = new Set();
  const items = [];
  // Die Release-Id des Albums reicht einmal je Album (spart Platz im Index und in dna-library.json)
  const withMbid = new Set();
  for (const item of pages.flat()) {
    if (item?.Id && !seen.has(item.Id)) {
      seen.add(item.Id);
      const small = compact(item);
      if (small.ProviderIds) {
        if (withMbid.has(small.AlbumId)) small.ProviderIds = undefined;
        else withMbid.add(small.AlbumId);
      }
      items.push(small);
    }
  }
  return items;
}

// Genius-Angaben (pro Titel) dort einsetzen, wo MusicBrainz für den Titel keine Personen hatte
export function mergeExtras(albums, songs) {
  const merged = { ...albums };
  for (const [id, entry] of Object.entries(songs || {})) {
    if (!entry.albumId || !entry.people?.length) continue;
    const album = merged[entry.albumId] || { tracks: {} };
    const have = album.tracks?.[id];
    if (have?.people?.length) continue;
    merged[entry.albumId] = {
      ...album,
      tracks: { ...album.tracks, [id]: { people: entry.people, uses: have?.uses?.length ? have.uses : entry.uses, usedIn: have?.usedIn?.length ? have.usedIn : entry.usedIn } },
    };
  }
  return merged;
}

export function createDna(dataDir, credits, { waitIndex = WAIT_INDEX, waitExtra = WAIT_EXTRA, indexAge = INDEX_AGE, genius = null } = {}) {
  const file = path.join(dataDir, 'dna.json');
  let albums = {}; // Album-Id → { at, found, tracks: { Titel-Id: { people, uses, usedIn } } }
  let songs = {}; // Titel-Id → { at, albumId, people, uses, usedIn } aus Genius
  try {
    const saved = JSON.parse(fs.readFileSync(file, 'utf8'));
    albums = saved.albums || {};
    songs = saved.songs || {};
  } catch (err) {
    if (err.code !== 'ENOENT') console.error(`${file} ist nicht lesbar und wird neu aufgebaut: ${err.message}`);
  }
  const save = () => {
    const tmp = `${file}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify({ albums, songs }));
    fs.renameSync(tmp, file);
  };
  // In der App gebündelt speichern
  let saveTimer = null;
  const persist = () => {
    if (!inBrowser) return save();
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      try {
        save();
      } catch (err) {
        console.error(`SongDNA nicht gespeichert: ${err.message}`);
      }
    }, 5000);
  };

  // Bibliothek: Die Liste der Titel gilt 10 Min. als frisch. Danach wird sie im Hintergrund neu geholt, bis dahin
  // antwortet weiter die alte (vorher wartete jede Anfrage alle 10 Min. auf das ganze Neuladen, ~20 s). Am PC liegt
  // die letzte Liste zusätzlich in dna-library.json: Nach einem Neustart ist SongDNA sofort da und wird nur
  // nachgeladen. Am Handy nicht, dort reicht der Speicher der Oberfläche (localStorage) dafür nicht.
  const libraryFile = path.join(dataDir, 'dna-library.json');
  let list = null; // { at, items }
  if (!inBrowser) {
    try {
      const saved = JSON.parse(fs.readFileSync(libraryFile, 'utf8'));
      if (Array.isArray(saved.items)) list = { at: Number(saved.at) || 0, items: saved.items };
    } catch (err) {
      if (err.code !== 'ENOENT') console.error(`${libraryFile} ist nicht lesbar: ${err.message}`);
    }
  }
  let fetching = null;
  function refresh(library) {
    if (!fetching) {
      fetching = loadTracks(library)
        .then((items) => {
          list = { at: Date.now(), items };
          if (!inBrowser) {
            try {
              fs.writeFileSync(`${libraryFile}.tmp`, JSON.stringify(list));
              fs.renameSync(`${libraryFile}.tmp`, libraryFile);
            } catch (err) {
              console.error(`SongDNA-Bibliothek nicht gespeichert: ${err.message}`);
            }
          }
          return list;
        })
        .finally(() => {
          fetching = null;
        });
    }
    return fetching;
  }
  // Index aus der Liste, neu gebaut, sobald die Liste neu ist oder MusicBrainz/Genius etwas brachten (version)
  let version = 0;
  let built = null; // { list, version, index: Promise }
  function indexOf(current) {
    if (!built || built.list !== current || built.version !== version) {
      const entry = { list: current, version, index: buildIndex(current.items, mergeExtras(albums, songs), credits.enrich, inBrowser ? () => sleep(0) : null) };
      built = entry;
      entry.index.then(
        (index) => {
          if (built === entry) recheck(index).catch(() => {});
        },
        () => {
          if (built === entry) built = null;
        }
      );
    }
    return built.index;
  }
  function getIndex(library) {
    const stale = !list || Date.now() - list.at > indexAge;
    if (stale) {
      const job = refresh(library);
      // Ohne alte Liste muss gewartet werden; mit alter Liste läuft das Neuladen nur im Hintergrund
      if (!list) return job.then(indexOf);
      job.catch((err) => console.error(`SongDNA: Bibliothek nicht neu geladen: ${err.message}`));
    }
    return indexOf(list);
  }

  // Wann ein Album bei MusicBrainz (erneut) gefragt wird. Ohne Treffer, oder mit Treffer, aber ohne oder mit wenigen
  // Personen (unter FEW der Titel haben welche): nach 14 und nach 60 Tagen noch einmal (neue Einträge bei MusicBrainz),
  // ohne Treffer danach alle 180 Tage. Alte Einträge ohne n und share gelten als einmal gefragt; der Anteil wird dann
  // aus den gemerkten Titeln und der Titelzahl der Bibliothek berechnet.
  const FEW = 0.5;
  const withPeople = (have) => Object.values(have.tracks || {}).filter((entry) => entry.people?.length).length;
  const shareOf = (have, count) => (count ? withPeople(have) / count : 1);
  function isDue(have, count) {
    if (!have) return true;
    const n = have.n || 1;
    const age = Date.now() - have.at;
    if (!have.found) return age >= (RECHECK_DAYS[n - 1] ?? 180) * DAY;
    if ((have.share ?? shareOf(have, count)) >= FEW) return false;
    const days = RECHECK_DAYS[n - 1];
    return days !== undefined && age >= days * DAY;
  }

  const RELEASE_INC = 'recordings+artist-credits+recording-level-rels+work-level-rels+artist-rels+recording-rels+work-rels';
  // Release direkt per MBID aus Jellyfin (ProviderIds.MusicBrainzAlbum); ohne sie, oder wenn MusicBrainz sie nicht
  // (mehr) kennt, wie bisher per Textsuche
  async function fetchRelease(index, albumId, items) {
    const mbid = index.albumMbids?.get(albumId);
    if (mbid) {
      try {
        return await credits.musicbrainz(`release/${mbid}?inc=${RELEASE_INC}&fmt=json`);
      } catch (err) {
        if (err.status !== 404 && err.status !== 400) throw err;
      }
    }
    const id = await credits.findRelease(items[0].album, items[0].albumArtist, items.length);
    return id ? credits.musicbrainz(`release/${id}?inc=${RELEASE_INC}&fmt=json`) : null;
  }

  // MusicBrainz pro Album einmal (und bei Bedarf nach 14/60 Tagen wieder); gleichzeitige Anfragen teilen sich den Abruf.
  // Alle Anfragen laufen durch die Warteschlange in credits.musicbrainz (höchstens 1 pro Sekunde).
  const loading = new Map();
  function loadAlbum(index, albumId) {
    if (loading.has(albumId)) return loading.get(albumId);
    const items = index.albumTracks.get(albumId) || [];
    if (!items.length) return Promise.resolve(false);
    const have = albums[albumId];
    if (!isDue(have, items.length)) return Promise.resolve(false);
    const work = (async () => {
      const release = await fetchRelease(index, albumId, items);
      const found = release ? parseRelease(release, items.map((track) => ({ id: track.id, name: track.name, disc: track.disc, pos: track.pos, seconds: track.seconds }))) : {};
      const entry = { at: Date.now(), n: (have?.n || 0) + 1, found: Boolean(release), tracks: found };
      entry.share = shareOf(entry, items.length);
      albums[albumId] = entry;
      version++;
      persist();
      return true;
    })().finally(() => loading.delete(albumId));
    loading.set(albumId, work);
    return work;
  }

  // Im Hintergrund: Alben, die schon einmal gefragt wurden und jetzt wieder dran sind, nacheinander über die
  // Warteschlange. Läuft am PC nach jedem frischen Index; am Handy nur beim Öffnen einer Song-Seite.
  let rechecking = false;
  async function recheck(index) {
    if (rechecking || inBrowser) return;
    rechecking = true;
    try {
      for (const [albumId, have] of Object.entries(albums)) {
        const items = index.albumTracks.get(albumId);
        if (!items?.length || loading.has(albumId) || !isDue(have, items.length)) continue;
        try {
          await loadAlbum(index, albumId);
        } catch (err) {
          console.error(`SongDNA: Album nicht erneut abgefragt: ${err.message}`);
        }
      }
    } finally {
      rechecking = false;
    }
  }

  // Genius pro Titel, nur wenn MusicBrainz keine Personen hat. Ohne Treffer nach 7 Tagen neu versuchen.
  const asking = new Map();
  function loadGenius(track) {
    if (!genius || asking.has(track.id)) return asking.get(track.id) || Promise.resolve(false);
    if ([...track.people.values()].some((person) => !person.main)) return Promise.resolve(false);
    const have = songs[track.id];
    if (have && (have.people?.length || Date.now() - have.at < 7 * DAY)) return Promise.resolve(false);
    const work = (async () => {
      const found = await genius.track(track.name, track.artists[0] || track.albumArtist);
      songs[track.id] = { at: Date.now(), albumId: track.albumId, ...(found || { people: [], uses: [], usedIn: [] }) };
      version++;
      persist();
      return true;
    })().finally(() => asking.delete(track.id));
    asking.set(track.id, work);
    return work;
  }

  // Wartet höchstens waitExtra; true, wenn die Arbeit fertig ist. Sonst läuft sie im Hintergrund weiter.
  const LATE = Symbol('später');
  async function waitFor(work) {
    let timer;
    try {
      const result = await Promise.race([work.then(() => true), new Promise((resolve) => (timer = setTimeout(resolve, waitExtra, LATE)))]);
      return result === true;
    } catch (err) {
      console.error(`SongDNA: MusicBrainz/Genius nicht erreicht: ${err.message}`);
      return false;
    } finally {
      clearTimeout(timer);
    }
  }

  // MusicBrainz fürs Album, danach Genius für den Titel (nur wenn MusicBrainz keine Personen brachte). Läuft als
  // ein Strang, damit Genius auch dann folgt, wenn die Anfrage schon geantwortet hat.
  const extraJobs = new Map();
  function loadExtras(index, id, library) {
    if (extraJobs.has(id)) return extraJobs.get(id);
    const track = index.tracks.get(id);
    const job = (async () => {
      if (track.albumId) {
        try {
          await loadAlbum(index, track.albumId);
        } catch (err) {
          console.error(`SongDNA: MusicBrainz nicht erreicht: ${err.message}`);
        }
      }
      if (genius) {
        const known = (await getIndex(library)).tracks.get(id);
        if (known) await loadGenius(known);
      }
    })().finally(() => extraJobs.delete(id));
    extraJobs.set(id, job);
    job.catch(() => {});
    return job;
  }

  const missing = () => Object.assign(new Error('Unbekannt.'), { status: 404 });

  // Nur der eine Titel: reicht für Mitwirkende und die Karte im Player; Songzahlen und Samples kommen mit dem Index
  async function quickSong(id, library) {
    const data = await library('Items', { ids: id, fields: FIELDS, enableImageTypes: 'Primary', enableUserData: 'false' });
    if (!data) throw new Error('Jellyfin ist nicht verbunden.');
    const index = await buildIndex(data.Items || [], mergeExtras(albums, songs), credits.enrich);
    const view = songView(index, id, false);
    if (!view) throw missing();
    return view;
  }

  async function song(id, library) {
    // Ist der Index nicht schnell da (erster Aufruf, am Handy), lädt er im Hintergrund weiter; die Antwort
    // kommt aus dem einen Titel und meldet complete: false, die Song-Seite fragt dann von selbst nach
    const cold = !list;
    const building = getIndex(library);
    // Noch gar keine Liste (am Handy nach jedem Start): Die ganze Bibliothek braucht ~12 s, Warten lohnt nicht
    if (cold) {
      building.catch(() => {});
      return quickSong(id, library);
    }
    let timer;
    const late = new Promise((resolve) => (timer = setTimeout(resolve, waitIndex, null)));
    let index;
    try {
      index = await Promise.race([building, late]);
    } catch {
      index = null;
    } finally {
      clearTimeout(timer);
    }
    if (!index) return quickSong(id, library);
    const track = index.tracks.get(id);
    // Neu in der Bibliothek, aber noch nicht im gemerkten Index
    if (!track) return quickSong(id, library);
    const complete = await waitFor(loadExtras(index, id, library));
    // Auch unfertig: was MusicBrainz schon brachte, steht im neuen Index
    index = await getIndex(library);
    return songView(index, id, complete);
  }
  // Schlüssel von Namensvettern ("name-1a2b3c4d") bleiben, wie sie sind; sonst wird der Name gefaltet
  const keyIn = (index, key) => (index.persons.has(key) ? key : fold(key));
  async function person(key, library) {
    const index = await getIndex(library);
    const view = personView(index, keyIn(index, key));
    if (!view) throw missing();
    return view;
  }
  async function pair(a, b, library) {
    const index = await getIndex(library);
    const view = pairView(index, keyIn(index, a), keyIn(index, b));
    if (!view) throw missing();
    return view;
  }

  return { song, person, pair };
}
