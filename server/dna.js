import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fetchRelease } from './credits.js';
import { fold, bare } from './fold.js';
import { matchTracks, trackSeconds } from './match.js';
import { sinceStart } from './heavy.js';

// SongDNA: Graph aus Songs und Personen der eigenen Bibliothek. Der Index kommt aus Jellyfin (Interpreten, People)
// und wächst mit den Angaben von MusicBrainz (Produzenten, Autoren, Samples) und Genius, die beim Öffnen einer
// Song-Seite (oder beim Vorladen des nächsten Titels) pro Album/Titel einmal geholt und in data/dna.json gemerkt
// werden. Die Titelliste selbst liegt am PC in data/dna-library.json.

const DAY = 24 * 60 * 60 * 1000;
// Alben ohne Treffer oder ohne Personen kommen nach 14, dann nach 60 Tagen noch einmal dran
const RECHECK_DAYS = [14, 60];
const HOUR = 60 * 60 * 1000;
const INDEX_AGE = 10 * 60 * 1000;
const FULL_AGE = 24 * 60 * 60 * 1000;
// So lange wartet eine Song-Anfrage auf MusicBrainz/Genius; danach antwortet sie mit dem, was da ist (complete:
// false), der Abruf läuft im Hintergrund weiter und die Seite fragt von selbst nach. Vorher 15 s: Die Karte im
// Player blieb bei jedem neuen Album so lange leer.
const WAIT_EXTRA = 1500;
// So lange wartet eine Song-Anfrage auf den Bibliotheks-Index; danach antwortet sie aus dem einen Titel
const WAIT_INDEX = 2500;
// Bibliothek in Seiten: Am Handy geht jede Antwort durch die Capacitor-Brücke, eine einzige mit ~14 MB hing dort
export const PAGE = 2000;
// So viele Millisekunden rechnet der Aufbau am Stück, dann ist die Oberfläche (Handy) oder eine andere Route dran
const SLICE = 8;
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
  const resolve = (name, mbid) => {
    const folded = fold(name);
    if (!folded) return '';
    return (mbid && byMbid.get(mbid)) || byName.get(folded) || folded;
  };
  resolve.byMbid = byMbid;
  resolve.byName = byName;
  return resolve;
}

// Ergibt die neue Zuordnung für alles, was schon aufgelöst wurde, dasselbe wie die alte? Nur dann darf der Index
// am Platz ergänzt werden: Neue Namen, die auf sich selbst zeigen, und neue MBIDs ändern für andere Titel nichts.
function sameResolution(before, after) {
  for (const [mbid, key] of before.byMbid) if (after.byMbid.get(mbid) !== key) return false;
  for (const [name, key] of before.byName) if (after.byName.get(name) !== key) return false;
  for (const [name, key] of after.byName) if (!before.byName.has(name) && key !== name) return false;
  return true;
}

// Ein Titel aus dem Jellyfin-Eintrag: { track, lib, item }. lib: Schlüssel, deren Name aus der Bibliothek stammt.
function makeTrack(raw, resolve, extras, enrich) {
  // enrich ergänzt Gäste im Eintrag selbst. Hier arbeitet es auf einer Kopie: Stünden die Gäste danach in der gemerkten
  // Liste, sähe jeder Titel mit „(feat. …)“ beim nächsten Vergleich mit Jellyfin geändert aus (changedTracks)
  const item = enrich({ ...raw });
  const artists = (item.Artists?.length ? item.Artists : item.AlbumArtist ? [item.AlbumArtist] : []).filter(Boolean);
  const artistImages = new Map((item.ArtistItems || []).map((artist) => [resolve(artist.Name), artist.Id]));
  const people = new Map();
  // lib: Name stammt aus der Bibliothek (nicht aus MusicBrainz) und gilt dann als Anzeigename der Person
  const lib = new Set();
  artists.forEach((name, index) => {
    const key = resolve(name);
    if (!key) return;
    const person = addRole(people, key, name, index === 0 ? MAIN : GUEST, artistImages.get(key) || null);
    person.main = true;
    lib.add(key);
  });
  for (const entry of item.People || []) {
    const role = PEOPLE_ROLES[entry.Type];
    const key = resolve(entry.Name);
    if (role && key) {
      addRole(people, key, entry.Name, role);
      lib.add(key);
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
  return { track, lib, item };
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
  const meta = new Map(); // Titel-Id → { order, raw, lib }: damit sich einzelne Titel später neu einsetzen lassen
  const resolve = makeResolver(extras);
  let count = 0;
  let order = 0;
  let since = Date.now();
  for (const raw of items) {
    // Nach Zeit statt nach Titeln: Ein Handy rechnet vielfach langsamer als ein PC
    if (pause && ++count % 25 === 0 && Date.now() - since >= SLICE) {
      await pause();
      since = Date.now();
    }
    if (!raw?.Id) continue;
    const { track, lib, item } = makeTrack(raw, resolve, extras, enrich);
    tracks.set(track.id, track);
    meta.set(track.id, { order: order++, raw, lib });
    if (track.albumId) {
      if (!albumTracks.has(track.albumId)) albumTracks.set(track.albumId, []);
      albumTracks.get(track.albumId).push(track);
      const mbid = item.ProviderIds?.MusicBrainzAlbum;
      if (mbid && !albumMbids.has(track.albumId)) albumMbids.set(track.albumId, mbid);
    }
    const title = bare(track.name);
    if (title) {
      const same = byTitle.get(title);
      if (same) same.push(track);
      else byTitle.set(title, [track]);
    }
    for (const person of track.people.values()) {
      let known = persons.get(person.key);
      if (!known) persons.set(person.key, (known = { key: person.key, name: person.name, imageId: null, trackIds: new Set(), lib: false }));
      // Anzeigename: der aus der Bibliothek, sonst der zuerst gesehene
      if (!known.lib && lib.has(person.key)) {
        known.name = person.name;
        known.lib = true;
      }
      if (!known.imageId && person.imageId) known.imageId = person.imageId;
      known.trackIds.add(track.id);
    }
  }
  const partnerCache = new Map();
  return { tracks, persons, byTitle, albumTracks, albumMbids, partnerCache, meta, resolve };
}

// Co- und Zusatzproduktion laufen bei MusicBrainz unter producer. Keine Technik, kein Mix oder Mastering.
const production = new Set(['Produzent', 'Co-Produzent', 'Zusatzproduktion', 'Produktion']);
const producerOf = (person) => person.roles.some((role) => production.has(role));

export function hiddenProducer(index, { ids, artists }) {
  const known = new Set(artists.slice(0, 5).map((name) => index.resolve(name)));
  const credits = new Map();
  let checked = 0;
  for (const id of new Set(ids)) {
    const track = index.tracks.get(id);
    if (!track) continue;
    const people = [...track.people.values()].filter(producerOf);
    if (!people.length) continue;
    checked++;
    for (const { key, roles } of people) {
      if (known.has(key) || roles.includes(MAIN)) continue;
      const entry = credits.get(key) || { name: index.persons.get(key).name, titles: 0, covers: [] };
      entry.titles++;
      const cover = track.imageId;
      if (cover && entry.covers.length < 3 && !entry.covers.includes(cover)) entry.covers.push(cover);
      credits.set(key, entry);
    }
  }
  const first = [...credits.values()].sort((a, b) => b.titles - a.titles)[0];
  return first?.titles >= 3 ? { ...first, checked } : null;
}

// Einzelne Titel (ids) mit neuen extras (MusicBrainz/Genius) im fertigen Index ersetzen, am Platz. Ergebnis wie ein
// ganzer Neuaufbau (gleiche Reihenfolge der Titel einer Person, gleiche Anzeigenamen). false: Die Zuordnung der
// Personen hat sich auch für andere Titel geändert (Namensvettern), dann muss neu gebaut werden.
export function patchIndex(index, extras, enrich, ids) {
  const resolve = makeResolver(extras);
  if (!sameResolution(index.resolve, resolve)) return false;
  const touched = new Set(); // Personen, deren Titelliste oder Namen sich ändern
  const replaced = new Set();
  for (const id of ids) {
    const meta = index.meta.get(id);
    const old = index.tracks.get(id);
    if (!meta || !old) continue;
    const { track, lib } = makeTrack(meta.raw, resolve, extras, enrich);
    for (const key of old.people.keys()) touched.add(key);
    for (const key of track.people.keys()) touched.add(key);
    index.tracks.set(id, track);
    meta.lib = lib;
    replaced.add(id);
    const swap = (list) => {
      const at = list?.indexOf(old);
      if (at >= 0) list[at] = track;
    };
    swap(index.albumTracks.get(track.albumId));
    swap(index.byTitle.get(bare(track.name)));
  }
  if (!replaced.size) return true;
  // Titel je Person in der Reihenfolge der Bibliothek, wie im Neuaufbau
  const holders = new Map();
  for (const key of touched) holders.set(key, []);
  for (const id of replaced) {
    for (const key of index.tracks.get(id).people.keys()) holders.get(key).push(id);
  }
  for (const key of touched) {
    const known = index.persons.get(key);
    const ids = new Set(holders.get(key));
    for (const id of known?.trackIds || []) if (!replaced.has(id)) ids.add(id);
    if (!ids.size) {
      index.persons.delete(key);
      continue;
    }
    const sorted = [...ids].sort((a, b) => index.meta.get(a).order - index.meta.get(b).order);
    const person = { key, name: '', imageId: null, trackIds: new Set(), lib: false };
    for (const id of sorted) {
      const entry = index.tracks.get(id).people.get(key);
      if (!person.trackIds.size) person.name = entry.name;
      if (!person.lib && index.meta.get(id).lib.has(key)) {
        person.name = entry.name;
        person.lib = true;
      }
      if (!person.imageId && entry.imageId) person.imageId = entry.imageId;
      person.trackIds.add(id);
    }
    index.persons.set(key, person);
  }
  index.partnerCache.clear();
  index.resolve = resolve;
  return true;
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
// extra: weitere Abfrageparameter für jede Seite (minDateLastSaved: nur Geänderte)
export async function loadTracks(library, page = PAGE, parallel = inBrowser ? 2 : 4, extra = {}) {
  const ask = (start) =>
    library('Items', {
      includeItemTypes: 'Audio',
      recursive: 'true',
      fields: FIELDS,
      enableImageTypes: 'Primary',
      enableUserData: 'false',
      sortBy: 'SortName',
      ...extra,
      startIndex: String(start),
      limit: String(page),
    }).then((data) => {
      if (!data) throw new Error('Jellyfin ist nicht verbunden.');
      // Sofort verkleinern: Sonst liegt die ganze Bibliothek bis zur letzten Seite in voller Größe im Speicher
      const raw = data.Items || [];
      return { total: data.TotalRecordCount, count: raw.length, items: raw.filter((item) => item?.Id).map(compact) };
    });
  const first = await ask(0);
  const pages = [first];
  const total = first.total;
  if (total) {
    // Gesamtzahl bekannt: restliche Seiten in Wellen zu je `parallel`
    const starts = [];
    for (let start = page; start < total; start += page) starts.push(start);
    for (let i = 0; i < starts.length; i += parallel) {
      const batch = await Promise.all(starts.slice(i, i + parallel).map(ask));
      pages.push(...batch);
    }
  } else {
    // Ohne Gesamtzahl: weiter, bis eine Seite nicht mehr voll ist
    for (let start = page; pages.at(-1).count >= page; start += page) pages.push(await ask(start));
  }
  const seen = new Set();
  const items = [];
  // Die Release-Id des Albums reicht einmal je Album (spart Platz im Index und in dna-library.json)
  const withMbid = new Set();
  for (const small of pages.flatMap((part) => part.items)) {
    if (!seen.has(small.Id)) {
      seen.add(small.Id);
      if (small.ProviderIds) {
        if (withMbid.has(small.AlbumId)) small.ProviderIds = undefined;
        else withMbid.add(small.AlbumId);
      }
      items.push(small);
    }
  }
  return items;
}

// Wegen des Puffers (eine Stunde) liefert Jellyfin einen geänderten Titel bei mehreren Abfragen hintereinander. Es
// zählen nur Titel, die sich gegenüber der Liste wirklich unterscheiden; sonst würde der Index bis zu einer Stunde
// lang alle 10 Min. neu gebaut. Die Release-Id gilt je Album (siehe loadTracks).
export function changedTracks(old, fresh) {
  const byId = new Map(old.map((item) => [item.Id, item]));
  const release = new Map();
  for (const item of old) if (item.ProviderIds) release.set(item.AlbumId, JSON.stringify(item.ProviderIds));
  const plain = (item) => JSON.stringify({ ...item, ProviderIds: undefined });
  return fresh.filter((item) => {
    const before = byId.get(item.Id);
    if (!before || plain(before) !== plain(item)) return true;
    return Boolean(item.ProviderIds) && JSON.stringify(item.ProviderIds) !== release.get(item.AlbumId);
  });
}

// Geänderte und neue Titel in die alte Liste einsetzen: gleiche Id ersetzt, neue hängen hinten an, die Reihenfolge
// bleibt. Die Release-Id steht nur beim ersten Titel je Album (siehe loadTracks); bei den betroffenen Alben wird sie
// daher neu verteilt: Sie bleibt, wo sie schon steht, sonst kommt die des ersetzten Titels an den ersten Titel.
export function mergeTracks(old, fresh) {
  const byId = new Map(fresh.map((item) => [item.Id, item]));
  const lost = new Map(); // Album-Id → Release-Id eines ersetzten Titels
  const merged = old.map((item) => {
    const next = byId.get(item.Id);
    if (!next) return item;
    byId.delete(item.Id);
    if (item.ProviderIds) lost.set(item.AlbumId, item.ProviderIds);
    return next;
  });
  for (const item of byId.values()) merged.push(item);
  const touched = new Set(fresh.map((item) => item.AlbumId));
  const keep = new Map(); // Album-Id → Titel, der die Release-Id behält
  for (const item of merged) if (touched.has(item.AlbumId) && item.ProviderIds && !keep.has(item.AlbumId)) keep.set(item.AlbumId, item);
  const given = new Set();
  return merged.map((item) => {
    if (!touched.has(item.AlbumId)) return item;
    let wanted;
    if (keep.has(item.AlbumId)) wanted = keep.get(item.AlbumId) === item ? item.ProviderIds : undefined;
    else if (!given.has(item.AlbumId)) wanted = lost.get(item.AlbumId);
    given.add(item.AlbumId);
    return wanted === item.ProviderIds ? item : { ...item, ProviderIds: wanted };
  });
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

// Atomar (tmp + rename) und asynchron schreiben, höchstens ein Schreibvorgang gleichzeitig; kommt währenddessen
// ein neuer Text, zählt nur der letzte. flushSync schreibt beim Beenden, was noch aussteht.
let counter = 0; // gilt für alle Schreiber, damit zwei Dienste im selben Ordner nie dieselbe tmp-Datei benutzen
function makeWriter(file, label) {
  let pending = null; // Text, der noch nicht auf der Platte ist
  let inflight = null; // Text, der gerade geschrieben wird
  let running = null;
  let current = null; // tmp-Datei des laufenden Schreibvorgangs
  async function run() {
    while (pending !== null) {
      inflight = pending;
      pending = null;
      const tmp = (current = `${file}.${process.pid}-${++counter}.tmp`);
      try {
        await fs.promises.writeFile(tmp, inflight);
        await fs.promises.rename(tmp, file);
      } catch (err) {
        console.error(`${label} nicht gespeichert: ${err.message}`);
        fs.promises.unlink(tmp).catch(() => {});
      }
      inflight = null;
    }
  }
  return {
    write(text) {
      pending = text;
      running ??= run().finally(() => {
        running = null;
      });
      return running;
    },
    idle: () => running || Promise.resolve(),
    flushSync(text = pending ?? inflight) {
      if (text === null) return;
      pending = null;
      try {
        fs.writeFileSync(`${file}.sync.tmp`, text);
        fs.renameSync(`${file}.sync.tmp`, file);
        if (current) fs.rmSync(current, { force: true });
      } catch (err) {
        console.error(`${label} nicht gespeichert: ${err.message}`);
      }
    },
  };
}

// Beim Beenden (auch Strg+C, Beenden durch das System) wird noch Ausstehendes weggeschrieben
const exitFlushers = new Set();
let exitHooked = false;
function hookExit() {
  if (exitHooked || inBrowser || typeof process?.on !== 'function') return;
  exitHooked = true;
  // 'exit' schreibt Ausstehendes weg; Signale übernimmt nur holdSignals() im eigenständigen Serverbetrieb
  process.on('exit', () => exitFlushers.forEach((flush) => flush()));
}
// Nur für "node server/index.js": Strg+C und Beenden durch das System lösen 'exit' aus. Unter Electron nicht
// aufrufen, dort beendet die App selbst geordnet (main.js, will-quit).
export function holdSignals() {
  if (inBrowser || typeof process?.on !== 'function' || process.versions?.electron) return;
  for (const [signal, code] of [['SIGINT', 130], ['SIGTERM', 143]]) {
    // Nur übernehmen, wenn sonst niemand das Signal behandelt (sonst beendet Node den Prozess ohne 'exit')
    if (process.listenerCount(signal) === 0) process.on(signal, () => process.exit(code));
  }
}
// So lange nach der letzten Änderung wird gespeichert (am PC)
const SAVE_DELAY = 3000;

// heavy: Schlange für schwere Abfragen (heavy.js), damit nie zwei Vollabfragen zugleich laufen
// calm: So viele Millisekunden nach dem Prozessstart wird eine gemerkte, aber veraltete Liste nicht neu geladen
// (die Oberfläche feuert beim Start ~25 Anfragen; mit der alten Liste antwortet SongDNA solange weiter)
export function createDna(dataDir, credits, { waitIndex = WAIT_INDEX, waitExtra = WAIT_EXTRA, indexAge = INDEX_AGE, fullAge = FULL_AGE, genius = null, heavy = (job) => job(), calm = 0 } = {}) {
  const file = path.join(dataDir, 'dna.json');
  let albums = {}; // Album-Id → { at, found, tracks: { Titel-Id: { people, uses, usedIn } } }
  let songs = {}; // Titel-Id → { at, albumId, people, uses, usedIn } aus Genius
  // Gelesen wird die Datei erst mit der ersten Frage, nicht schon beim Start (am Handy im Thread der Oberfläche)
  let read = false;
  function open() {
    if (read) return;
    read = true;
    try {
      const saved = JSON.parse(fs.readFileSync(file, 'utf8'));
      albums = saved.albums || {};
      songs = saved.songs || {};
    } catch (err) {
      if (err.code !== 'ENOENT') console.error(`${file} ist nicht lesbar und wird neu aufgebaut: ${err.message}`);
    }
  }
  // Am PC asynchron und gebündelt, in der App (Browser-Kontext) wie bisher gebündelt und synchron
  const writer = makeWriter(file, 'SongDNA');
  let saveTimer = null;
  let unsaved = false;
  const text = () => JSON.stringify({ albums, songs });
  function saveNow() {
    clearTimeout(saveTimer);
    saveTimer = null;
    if (!unsaved) return writer.idle();
    unsaved = false;
    return writer.write(text());
  }
  const persist = () => {
    unsaved = true;
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      if (!inBrowser) return void saveNow();
      unsaved = false;
      try {
        fs.writeFileSync(`${file}.tmp`, text());
        fs.renameSync(`${file}.tmp`, file);
      } catch (err) {
        console.error(`SongDNA nicht gespeichert: ${err.message}`);
      }
    }, inBrowser ? 5000 : SAVE_DELAY);
    if (!inBrowser) saveTimer.unref?.();
  };

  // Bibliothek: Die Liste der Titel gilt 10 Min. als frisch. Danach wird sie im Hintergrund nachgeholt, bis dahin
  // antwortet weiter die alte (vorher wartete jede Anfrage alle 10 Min. auf das ganze Neuladen, ~20 s). Nachgeholt
  // werden nur die Titel, die sich seit der letzten Abfrage in Jellyfin geändert haben (minDateLastSaved, eine Stunde
  // Puffer); die ganze Bibliothek (~30 s, +86 MB, bremst Jellyfin) höchstens alle 24 Std., nur sie bemerkt gelöschte
  // Titel. Am PC liegt die letzte Liste zusätzlich in dna-library.json: Nach einem Neustart ist SongDNA sofort da und
  // wird nur nachgeladen. Am Handy nicht, dort reicht der Speicher der Oberfläche (localStorage) dafür nicht.
  const libraryFile = path.join(dataDir, 'dna-library.json');
  const libraryWriter = makeWriter(libraryFile, 'SongDNA-Bibliothek');
  let list = null; // { at, fullAt, items }: at = letzte Abfrage, fullAt = letzte ganze Liste
  let libraryHash = null; // Fingerabdruck der Titel auf der Platte bzw. zuletzt geladen; gleich: nichts neu bauen, nichts schreiben
  let libraryDiskAt = 0;
  const hashOf = (itemsText) => crypto.createHash('sha1').update(itemsText).digest('hex');
  if (!inBrowser) {
    try {
      const saved = JSON.parse(fs.readFileSync(libraryFile, 'utf8'));
      if (Array.isArray(saved.items)) {
        // Alte Datei ohne fullAt: beim nächsten Neuladen einmal ganz laden
        list = { at: Number(saved.at) || 0, fullAt: Number(saved.fullAt) || 0, items: saved.items };
        libraryDiskAt = list.at;
      }
    } catch (err) {
      if (err.code !== 'ENOENT') console.error(`${libraryFile} ist nicht lesbar: ${err.message}`);
    }
  }
  let fetching = null;
  const writeLibrary = (itemsText) => {
    libraryDiskAt = list.at;
    libraryWriter.write(`{"at":${list.at},"fullAt":${list.fullAt},"items":${itemsText}}`);
  };
  // Alle Titel laden (mit Fingerabdruck: gleiche Titel lassen die alte Liste und den Index stehen)
  async function refreshFull(library, at) {
    const items = await heavy(() => loadTracks(library));
    if (inBrowser) return (list = { at, fullAt: at, items });
    const itemsText = JSON.stringify(items);
    const hash = hashOf(itemsText);
    libraryHash ??= list ? hashOf(JSON.stringify(list.items)) : null;
    const same = hash === libraryHash && list;
    // Gleiche Titel: die alte Liste bleibt (derselbe Index gilt weiter), nur der Zeitpunkt wird neu
    list = { at, fullAt: at, items: same ? list.items : items };
    libraryHash = hash;
    // Gleiche Liste: nur selten neu schreiben, damit der Zeitpunkt auf der Platte nicht uralt wird
    if (!same || at - libraryDiskAt > HOUR) writeLibrary(itemsText);
    return list;
  }
  // Nur die seit der letzten Abfrage geänderten Titel (eine Stunde Puffer wie versions.js); `at` ist der Beginn der
  // Abfrage, damit nichts zwischen Anfrage und Antwort verloren geht. Die Abfrage ist leicht und läuft ohne heavy.
  async function refreshPart(library, at) {
    const before = list;
    const fetched = await loadTracks(library, PAGE, undefined, { minDateLastSaved: new Date(before.at - HOUR).toISOString() });
    const fresh = changedTracks(before.items, fetched);
    if (!fresh.length) {
      // Nichts (wirklich) geändert: dieselbe items-Liste (der Index bleibt), nur der Zeitpunkt rückt vor
      list = { at, fullAt: before.fullAt, items: before.items };
      if (!inBrowser && at - libraryDiskAt > HOUR) writeLibrary(JSON.stringify(list.items));
      return list;
    }
    const items = mergeTracks(before.items, fresh);
    list = { at, fullAt: before.fullAt, items };
    if (!inBrowser) {
      const itemsText = JSON.stringify(items);
      libraryHash = hashOf(itemsText);
      writeLibrary(itemsText);
    }
    return list;
  }
  function refresh(library) {
    if (!fetching) {
      const at = Date.now();
      const full = !list || at - list.fullAt > fullAge;
      fetching = (full ? refreshFull(library, at) : refreshPart(library, at)).finally(() => {
        fetching = null;
      });
    }
    return fetching;
  }
  // Index aus der Liste: neu gebaut nur, wenn sich die Titel der Bibliothek ändern. Was MusicBrainz/Genius für ein
  // Album oder einen Titel brachten, wird in den fertigen Index eingesetzt (patchIndex); nur wenn sich dadurch die
  // Zuordnung von Namen auch für andere Titel ändert, wird ganz neu gebaut.
  let built = null; // { items, index: Promise, albums: Set, tracks: Set }
  const build = (items) => buildIndex(items, mergeExtras(albums, songs), credits.enrich, inBrowser ? () => sleep(0) : () => new Promise((resolve) => setImmediate(resolve)));
  function watch(entry) {
    entry.index.then(
      (index) => {
        if (built === entry) recheck(index).catch(() => {});
      },
      () => {
        if (built === entry) built = null;
      }
    );
  }
  function changed({ albumId, trackId }) {
    if (!built) return;
    if (albumId) built.albums.add(albumId);
    if (trackId) built.tracks.add(trackId);
  }
  function indexOf(current) {
    if (!built || built.items !== current.items) {
      const entry = { items: current.items, index: build(current.items), albums: new Set(), tracks: new Set() };
      built = entry;
      watch(entry);
    } else if (built.albums.size || built.tracks.size) {
      const entry = built;
      const albumIds = [...entry.albums];
      const trackIds = [...entry.tracks];
      entry.albums.clear();
      entry.tracks.clear();
      entry.index = entry.index.then((index) => {
        const ids = new Set(trackIds);
        for (const albumId of albumIds) for (const track of index.albumTracks.get(albumId) || []) ids.add(track.id);
        if (patchIndex(index, mergeExtras(albums, songs), credits.enrich, ids)) return index;
        const fresh = build(entry.items);
        fresh.then((next) => {
          if (built === entry) recheck(next).catch(() => {});
        }, () => {});
        return fresh;
      });
      // Schlägt das Einsetzen fehl, kommt beim nächsten Aufruf ein Neuaufbau
      entry.index.catch(() => {
        if (built === entry) built = null;
      });
    }
    return built.index;
  }
  function getIndex(library) {
    open();
    const stale = !list || Date.now() - list.at > indexAge;
    if (stale && !(list && sinceStart() < calm)) {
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
      const release = await fetchRelease(credits, { mbid: index.albumMbids?.get(albumId), album: items[0].album, artist: items[0].albumArtist, count: items.length }, RELEASE_INC);
      const found = release ? parseRelease(release, items.map((track) => ({ id: track.id, name: track.name, disc: track.disc, pos: track.pos, seconds: track.seconds }))) : {};
      const entry = { at: Date.now(), n: (have?.n || 0) + 1, found: Boolean(release), tracks: found };
      entry.share = shareOf(entry, items.length);
      albums[albumId] = entry;
      changed({ albumId });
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
      changed({ trackId: track.id });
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

  // Der Rückblick wartet nur kurz auf die Bibliothek, nie auf MusicBrainz. Je Aufruf höchstens zwölf fehlende Alben
  // nacheinander über dieselbe Warteschlange wie bei einer geöffneten Titelseite.
  let filling = false;
  async function producer(top, library) {
    if (top.ids.length < 3) return null;
    const ready = getIndex(library);
    if (!filling) {
      filling = true;
      ready.then(async (index) => {
        const requested = new Set();
        for (const id of top.ids) {
          const track = index.tracks.get(id);
          if (!track?.albumId || requested.has(track.albumId) || [...track.people.values()].some(producerOf)) continue;
          if (!isDue(albums[track.albumId], index.albumTracks.get(track.albumId).length)) continue;
          requested.add(track.albumId);
          await loadAlbum(index, track.albumId);
          if (requested.size === 12) break;
        }
      }).catch(() => {}).finally(() => { filling = false; });
    }
    const index = await Promise.race([ready, sleep(waitIndex)]);
    return index ? hiddenProducer(index, top) : null;
  }

  // Ausstehendes sofort speichern (Beenden, Tests)
  async function flush() {
    await saveNow();
    await libraryWriter.idle();
  }
  if (!inBrowser) {
    hookExit();
    exitFlushers.add(() => {
      if (unsaved) writer.flushSync(text());
      else writer.flushSync();
      libraryWriter.flushSync();
    });
  }

  return { song, person, pair, producer, flush };
}
