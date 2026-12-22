// Große Bibliothek für die Prüfung von Bibliothek und Playlists (bibliothekShots.mjs, bibliothekTempo.mjs): legt sich
// vor das nachgebaute Jellyfin (fakeJellyfin.mjs), ohne es zu ändern. Vor startStack() aufrufen. Alles erfunden, nie
// das echte Konto. Cover sind erzeugte Bilder, damit Mosaike und Farbverläufe wie mit echten Covern wirken.
import http from 'node:http';
import { png } from './fakeJellyfin.mjs';

const ALBUM = 'ab';
const TICK = 10_000_000;
const pad = (prefix, n) => prefix + String(n).padStart(32 - prefix.length, '0');

const hsl = (h, s, l) => {
  const f = (n) => {
    const k = (n + h / 30) % 12;
    return Math.round(255 * (l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1))));
  };
  return [f(0), f(8), f(4)];
};
const mix = (a, b, t) => a.map((v, i) => Math.round(v + (b[i] - v) * t));
// Sechs einfache Bildarten mal Farbton: sehen im Mosaik wie verschiedene Cover aus
function coverImage(n) {
  const S = 160;
  const h = (n * 47) % 360;
  const grey = n % 11 === 7;
  const a = hsl(h, grey ? 0 : 0.55, 0.28);
  const b = hsl((h + 35 + (n % 5) * 30) % 360, grey ? 0 : 0.62, 0.58);
  const c = hsl((h + 180) % 360, grey ? 0 : 0.4, 0.86);
  const kind = n % 6;
  return png(S, (x, y) => {
    const u = x / S;
    const v = y / S;
    const base = mix(a, b, kind === 1 ? u : kind === 2 ? (u + v) / 2 : v);
    if (kind === 0) return Math.hypot(u - 0.5, v - 0.44) < 0.25 ? c : base;
    if (kind === 1) return v > 0.62 + Math.sin(u * 7 + n) * 0.07 ? a : base;
    if (kind === 2) return Math.abs(u - v) < 0.09 ? c : base;
    if (kind === 3) return Math.hypot(u - 0.5, v - 1) < 0.62 && Math.floor(Math.hypot(u - 0.5, v - 1) * 26) % 2 ? c : base;
    if (kind === 4) return u > 0.18 && u < 0.82 && v > 0.18 && v < 0.82 ? mix(base, c, 0.35) : a;
    return Math.hypot(u - 0.3, v - 0.35) < 0.18 || Math.hypot(u - 0.66, v - 0.6) < 0.27 ? mix(c, base, 0.25) : base;
  });
}

const ARTISTS = ['Lena Morgenrot', 'Kanal Nord', 'The Paper Lanterns', 'Odile Brandt', 'Halbmond', 'Ravi Costa', 'Neon Hafen', 'Selma Wild', 'Trio Kaltfront', 'Marlow & Finch', 'Juno Adler', 'Vierter Stock', 'Echo Park West', 'Pina Solano'];
const WORDS = ['Nachtfahrt', 'Glas', 'Südwind', 'Papierhimmel', 'Kupfer', 'Zweite Haut', 'Langer Sommer', 'Fernlicht', 'Kieselweg', 'Morgen um vier', 'Brandung', 'Leises Haus', 'Orbit', 'Kreidezeit', 'Hinterhof', 'Winterlicht', 'Salz', 'Atlas', 'Rückenwind', 'Zimmer 12'];

// albums, longList (Titel der ersten Playlist), songs (verschiedene Titel), favorites (so viele davon mit Herz, sonst
// jeder neunte): für Leistungsmessungen mit großer Bibliothek
export function makeData({ albums = 60, longList = 420, songs = 700, favorites = 0 } = {}) {
  const now = Date.now();
  const iso = (days) => new Date(now - days * 86400000).toISOString();
  const artists = ARTISTS.map((Name, i) => ({ Id: pad('af', i + 1), Name, Type: 'MusicArtist', ImageTags: { Primary: 't' }, UserData: {} }));
  const albumList = Array.from({ length: albums }, (_, i) => {
    const artist = artists[(i * 5) % artists.length];
    const Name = i < WORDS.length ? WORDS[i] : `${WORDS[(i * 7) % WORDS.length]} ${Math.floor(i / WORDS.length) + 1}`;
    return { Id: pad(ALBUM, i + 1), Name, SortName: Name.toLowerCase(), Type: 'MusicAlbum', AlbumArtist: artist.Name, AlbumArtists: [{ Id: artist.Id, Name: artist.Name }], ProductionYear: 1998 + (i % 28), ChildCount: 10, ImageTags: { Primary: 't' }, DateCreated: iso(i * 3), UserData: { IsFavorite: false } };
  });
  const track = (n, albumAt = n % albums) => {
    const album = albumList[albumAt];
    const Name = `${WORDS[(n * 3 + 5) % WORDS.length]}${n % 4 === 1 ? ' (Live)' : n % 7 === 2 ? ' im Regen' : ''}`;
    return { Id: pad('ac', n + 1), Name, Type: 'Audio', MediaType: 'Audio', Album: album.Name, AlbumId: album.Id, AlbumArtist: album.AlbumArtist, AlbumArtists: album.AlbumArtists, AlbumPrimaryImageTag: 't', Artists: [album.AlbumArtist], ArtistItems: album.AlbumArtists, IndexNumber: (n % 10) + 1, ParentIndexNumber: 1, RunTimeTicks: (150 + ((n * 37) % 190)) * TICK, ProductionYear: album.ProductionYear, ImageTags: {}, DateCreated: iso(n % 300), UserData: { IsFavorite: favorites ? n < favorites : n % 9 === 0, PlayCount: n % 13, LastPlayedDate: n < 200 ? iso(n / 4) : undefined }, Container: 'flac' };
  };
  const tracks = Array.from({ length: songs }, (_, i) => track(i));
  // [Name, Anzahl, erstes Album, Zahl verschiedener Alben, eigenes Bild]
  const specs = [
    ['Nachtfahrt', longList, 0, 40], ['Sommer 2026', 38, 4, 12, true], ['Küche laut', 24, 9, 9], ['Regentage', 17, 14, 8], ['Neue Ideen', 0, 0, 0],
    ['Ein Album am Stück', 10, 20, 1], ['Laufen', 31, 22, 10], ['Fokus', 52, 27, 14], ['Autobahn A7', 44, 31, 12], ['Sonntag, langsam', 19, 36, 7],
    ['Für Mama', 12, 3, 5], ['90er', 61, 41, 15], ['Klavier', 14, 45, 4], ['Konzert Hamburg', 22, 47, 6], ['Alles mit Bass', 73, 7, 20],
    ['Frühstück', 16, 12, 6], ['Wenn der Zug Verspätung hat und die Kopfhörer noch Akku haben', 27, 17, 9], ['Party', 88, 24, 22], ['Einschlafen', 9, 29, 4], ['Wiederentdeckt', 33, 34, 11],
  ];
  const lists = specs.map(([Name, count, first, spread, own], i) => ({
    Id: pad('ad', i + 1),
    Name,
    Type: 'Playlist',
    ImageTags: own ? { Primary: 't' } : {},
    Overview: i === 1 ? 'Alles, was dieses Jahr am See lief.' : undefined,
    DateCreated: iso(i * 9),
    CanDelete: true,
    UserData: { LastPlayedDate: i < 12 && i !== 4 ? iso(i * 1.5) : undefined },
    items: Array.from({ length: count }, (_, k) => ({ ...track((i * 40 + k * 3) % songs, (first + (k % Math.max(1, spread))) % albums), Id: tracks[(i * 40 + k * 3) % songs].Id, PlaylistItemId: pad('ae', i * 1000 + k + 1) })),
  }));
  const folder = (name, key, days) => ({ type: 'folder', id: `folder-${key}`, name, addedAt: now - days * 86400000 });
  const inFolder = { 6: 'unterwegs1', 8: 'unterwegs1', 13: 'unterwegs1', 16: 'unterwegs1', 7: 'arbeit0001', 12: 'arbeit0001' };
  const library = [
    folder('Unterwegs', 'unterwegs1', 1),
    folder('Arbeit und Ruhe', 'arbeit0001', 6),
    folder('Leerer Ordner', 'leer000001', 40),
    ...lists.map((list, i) => ({ type: 'playlist', id: list.Id, addedAt: now - i * 5 * 86400000, ...(inFolder[i] ? { folder: `folder-${inFolder[i]}` } : {}) })),
    ...albumList.slice(0, albums > 60 ? albums : 26).map((album, i) => ({ type: 'album', id: album.Id, addedAt: now - (i * 4 + 2) * 86400000 })),
    ...artists.slice(0, 9).map((artist, i) => ({ type: 'artist', id: artist.Id, addedAt: now - (i * 11 + 3) * 86400000 })),
  ];
  const pin = (list) => ({ type: 'playlist', id: list.Id, name: list.Name, imageId: list.ImageTags.Primary ? list.Id : null, sub: `Playlist · ${list.items.length} Titel` });
  const pins = [pin(lists[1]), pin(lists[0]), { type: 'album', id: albumList[2].Id, name: albumList[2].Name, imageId: albumList[2].Id, sub: `Album · ${albumList[2].AlbumArtist}` }];
  return { artists, albums: albumList, tracks, lists, library, pins };
}

// flags.white = ein Bild statt aller Cover, flags.slow = ms Wartezeit für alle Daten, flags.slowImages = dasselbe für Bilder
// (flags.images zählt die ausgelieferten), flags.down = Verbindung reißt ab, flags.log = Schreibzugriffe
export function installBigLibrary(options) {
  const data = makeData(options);
  const flags = { slow: 0, slowImages: 0, images: 0, down: false, log: [] };
  const known = new Map([...data.artists, ...data.albums, ...data.tracks, ...data.lists].map((item) => [item.Id, item]));
  const images = new Map();
  const image = (key) => {
    const n = Number(key.slice(2)) + (key.startsWith('af') ? 100 : key.startsWith('ad') ? 201 : 0);
    const design = n % 72;
    if (!images.has(design)) images.set(design, coverImage(design));
    return images.get(design);
  };
  const publicList = ({ items, ...list }) => ({ ...list, ChildCount: items.length });
  let entrySeq = 0;
  const answer = (req, url) => {
    const get = (name) => [...url.searchParams].find(([key]) => key.toLowerCase() === name.toLowerCase())?.[1] || '';
    const p = url.pathname.replace(/^\/Users\/[0-9a-f]{32}(?=\/Items)/, '');
    const img = /^\/Items\/(a[bdf]0[0-9a-f]{29})\/Images\//.exec(p);
    if (img) return { image: flags.white || image(img[1]) };
    const page = (items) => {
      const start = Number(get('startIndex') || 0);
      return { Items: items.slice(start, start + Number(get('limit') || items.length)), TotalRecordCount: items.length, StartIndex: start };
    };
    const inList = /^\/Playlists\/(ad0[0-9a-f]{29})\/Items(?:\/(\w+)\/Move\/(\d+))?$/.exec(p);
    if (inList) {
      const list = known.get(inList[1]);
      if (!list) return null;
      if (req.method === 'GET') return { body: page(list.items) };
      flags.log.push(`${req.method} ${p}${url.search}`);
      if (inList[2]) {
        const at = list.items.findIndex((item) => item.PlaylistItemId === inList[2]);
        list.items.splice(Number(inList[3]), 0, list.items.splice(at, 1)[0]);
      } else if (req.method === 'POST') {
        for (const one of get('ids').split(',')) if (known.has(one)) list.items.push({ ...known.get(one), PlaylistItemId: pad('ae', 900000 + ++entrySeq) });
      } else {
        const gone = get('entryIds').split(',');
        list.items = list.items.filter((item) => !gone.includes(item.PlaylistItemId));
      }
      return { status: 204 };
    }
    const heart = /^\/UserFavoriteItems\/(a[bcdf]0[0-9a-f]{29})$/.exec(p);
    if (heart && known.has(heart[1])) {
      flags.log.push(`${req.method} ${p}`);
      const { UserData } = known.get(heart[1]);
      UserData.IsFavorite = req.method === 'POST';
      return { body: UserData };
    }
    if (p === '/Items/Latest') return { body: data.albums.slice(0, 20) };
    const one = /^\/Items\/(a[bcdf]0[0-9a-f]{29})$/.exec(p);
    if (one && req.method === 'GET') return known.has(one[1]) ? { body: known.get(one[1]).items ? publicList(known.get(one[1])) : known.get(one[1]) } : null;
    if (/^\/Items\/a[bcdf]0[0-9a-f]{29}\/InstantMix$/.test(p)) return { body: page(data.tracks.slice(300, 340)) };
    if (p === '/Items' && req.method === 'GET') {
      const ids = get('ids').split(',').filter(Boolean);
      if (ids.length) return ids.some((x) => known.has(x)) ? { body: page(ids.map((x) => known.get(x)).filter(Boolean).map((x) => (x.items ? publicList(x) : x))) } : null;
      const types = get('includeItemTypes');
      const term = get('searchTerm').toLowerCase();
      const named = (items) => (term ? items.filter((item) => item.Name.toLowerCase().includes(term)) : items);
      if (types === 'Playlist') return { body: page(named(data.lists).map(publicList)) };
      const parent = get('parentId') || get('albumIds');
      if (parent && known.has(parent)) return { body: page(data.tracks.filter((t) => t.AlbumId === parent)) };
      if (types === 'Audio' && (get('isFavorite') === 'true' || get('filters').includes('IsFavorite'))) return { body: page(data.tracks.filter((t) => t.UserData.IsFavorite)) };
      if (types === 'Audio') return { body: page(named(data.tracks)) };
      if (types === 'MusicAlbum') return { body: page(named(data.albums)) };
    }
    return null;
  };
  // Alle Server dieses Prozesses laufen durch die Schicht; sie antwortet nur auf Jellyfin-Pfade der großen Bibliothek
  const create = http.createServer.bind(http);
  http.createServer = (...args) => {
    const listener = args.pop();
    return create(...args, async (req, res) => {
      const url = new URL(req.url, 'http://x');
      const jellyfin = /^\/(Users\/[0-9a-f]{32}\/Items|Items|Playlists|UserFavoriteItems)(\/|$)/.test(url.pathname);
      if (jellyfin && flags.down) return req.socket.destroy();
      const hit = jellyfin && answer(req, url);
      if (!hit) return listener(req, res);
      if (hit.image) {
        if (flags.slowImages) await new Promise((resolve) => setTimeout(resolve, flags.slowImages));
        if (req.destroyed || res.destroyed) return undefined;
        flags.images += 1;
        res.writeHead(200, { 'Content-Type': 'image/png', 'Content-Length': hit.image.length, 'Cache-Control': 'max-age=3600' });
        return res.end(hit.image);
      }
      if (flags.slow) await new Promise((resolve) => setTimeout(resolve, flags.slow));
      if (hit.status === 204) return res.writeHead(204).end();
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify(hit.body));
    });
  };
  return { ...data, flags };
}

// Bibliothek und Angeheftetes ans Konto des Teststands legen, bevor ein Gerät startet
export async function seedAccount(stack, data) {
  const put = (path, body) => fetch(`${stack.app}/api/${path}`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).then((r) => r.json());
  const [library, pins] = [await put('library', { items: data.library }), await put('pins', { pins: data.pins })];
  if (!library.available || !pins.available) throw new Error(`Bibliothek anlegen: ${JSON.stringify([library, pins]).slice(0, 300)}`);
}
