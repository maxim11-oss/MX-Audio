// Nachgebautes Jellyfin für die Oberflächentests (test/ui/checklist.test.mjs). Ein kleiner Katalog mit den Fällen der
// Prüfliste: Kanye West (Suche „kanye“), ein Sammelname „Bonez MC/DJ MAC/CrashDummy“ neben seinen Teilen, AC/DC (bleibt
// ganz), ein Schwarz-Weiß-Cover und ein helles Cover. Musik ist Stille als WAV mit Range-Anfragen, Bilder sind PNG.
// Alles, was nicht zur Bibliothek gehört (Anmeldung des Dienstes, Konten, Verlauf), geht an das Mock aus
// test/social/helpers.js. Nie das echte Jellyfin.
//
// Störungen für die Tests: fault.audio = 'down' (Verbindung reißt ab), 'late' (kommt erst zur Nachfrage zurück) oder 502, fault.all = 'down' (alles weg),
// fault.slow = Sekunden Vorlauf (Musik tröpfelt danach, cutStreams() reißt sie ab), fault.download = 'empty' (200 ohne Inhalt beim Herunterladen),
// fault.favorite = Status, mit dem Herz setzen und nehmen scheitert; favorites = Ids mit Herz.
// fault.freeze = laufende Streams verstummen für immer (Verbindung bleibt offen), neue Musik-Anfragen bekommen keine Antwort
// (wie am PC eines Freundes am 12.12.), solange es gesetzt ist.
import http from 'node:http';
import zlib from 'node:zlib';
import { USERS } from '../social/helpers.js';

const hex = (prefix, n) => prefix.repeat(32).slice(0, 32 - String(n).length) + n;
export const IDS = {
  kanye: hex('a', 1),
  bonez: hex('a', 2),
  djmac: hex('a', 3),
  crash: hex('a', 4),
  acdc: hex('a', 5),
  graduation: hex('b', 1),
  grau: hex('b', 2),
  hells: hex('b', 3),
  long: hex('b', 4),
  stronger: hex('c', 1),
  goodLife: hex('c', 2),
  flashing: hex('c', 3),
  tagAmMeer: hex('c', 4),
  hellsBells: hex('c', 5),
  backInBlack: hex('c', 6),
  feature: hex('c', 7),
  rap: hex('e', 1),
  rap2: hex('e', 2),
  // Zweite Version von „Stronger“ auf einer Single (gleicher Name, Künstler, Länge) für den Favoritentest
  strongerSingle: hex('c', 8),
  singleAlbum: hex('b', 5),
};
const SECONDS = 240;
const TICKS = SECONDS * 10_000_000;

const artist = (id, name) => ({ Id: id, Name: name, Type: 'MusicArtist', ImageTags: { Primary: `t${id.slice(-4)}` }, Overview: `${name} macht Musik. `.repeat(12) });
export const ARTISTS = [artist(IDS.kanye, 'Kanye West'), artist(IDS.bonez, 'Bonez MC'), artist(IDS.djmac, 'DJ MAC'), artist(IDS.crash, 'CrashDummy'), artist(IDS.acdc, 'AC/DC')];
const byArtist = Object.fromEntries(ARTISTS.map((a) => [a.Id, a]));
const ref = (id) => ({ Id: id, Name: byArtist[id].Name });

const album = (id, name, artistId, year) => ({
  Id: id,
  Name: name,
  Type: 'MusicAlbum',
  AlbumArtist: byArtist[artistId].Name,
  AlbumArtists: [ref(artistId)],
  Artists: [byArtist[artistId].Name],
  ArtistItems: [ref(artistId)],
  ProductionYear: year,
  ChildCount: 2,
  RunTimeTicks: 2 * TICKS,
  ImageTags: { Primary: `t${id.slice(-4)}` },
  UserData: { IsFavorite: false, PlayCount: 0 },
});
export const ALBUMS = [album(IDS.graduation, 'Graduation', IDS.kanye, 2007), album(IDS.grau, 'Grau in Grau', IDS.bonez, 2020), album(IDS.hells, 'Back in Black', IDS.acdc, 1980), album(IDS.long, 'Lange Nacht', IDS.acdc, 1990)];
// Die Single liegt nicht in ALBUMS: Bibliothek und Prüfliste sehen sie nicht, nur die Suche nach dem Titel findet sie
const SINGLE_ALBUM = album(IDS.singleAlbum, 'Stronger (Single)', IDS.kanye, 2007);
const byAlbum = Object.fromEntries([...ALBUMS, SINGLE_ALBUM].map((a) => [a.Id, a]));

// artists: Namen wie Jellyfin sie liefert (auch der Sammelname), items: verlinkte Künstler
const track = (id, name, albumId, index, artists, items, people) => ({
  Id: id,
  Name: name,
  Type: 'Audio',
  MediaType: 'Audio',
  Album: byAlbum[albumId].Name,
  AlbumId: albumId,
  AlbumArtist: byAlbum[albumId].AlbumArtist,
  AlbumArtists: byAlbum[albumId].AlbumArtists,
  AlbumPrimaryImageTag: `t${albumId.slice(-4)}`,
  Artists: artists,
  ArtistItems: items.map(ref),
  IndexNumber: index,
  ParentIndexNumber: 1,
  RunTimeTicks: TICKS,
  ProductionYear: byAlbum[albumId].ProductionYear,
  DateCreated: '2026-10-23T10:00:00.0000000Z',
  ImageTags: {},
  UserData: { IsFavorite: false, PlayCount: 3 },
  Container: 'wav',
  // Mitwirkende aus den Tags (Credits, credits.jsx); der Interpret als Autor wird dort mit ihm zusammengelegt
  People: people || [
    { Name: artists[0], Type: 'Composer' },
    { Name: 'Testproduzent', Type: 'Producer' },
    { Name: 'Testtechnik', Type: 'Mixer' },
  ],
});
// Mitwirkende für SongDNA: gemeinsame Personen über mehrere Titel, damit ein Graph entsteht
const mara = { Name: 'Mara Voss', Type: 'Producer' };
const jonas = { Name: 'Jonas Reuter', Type: 'Composer' };
const lena = { Name: 'Lena Kraft', Type: 'Lyricist' };
export const TRACKS = [
  track(IDS.stronger, 'Stronger', IDS.graduation, 1, ['Kanye West'], [IDS.kanye], [mara, jonas, lena, { Name: 'Kanye West', Type: 'Lyricist' }]),
  track(IDS.goodLife, 'Good Life', IDS.graduation, 2, ['Kanye West', 'T-Pain'], [IDS.kanye], [mara, lena, { Name: 'Kanye West', Type: 'Lyricist' }]),
  track(IDS.tagAmMeer, 'Tag am Meer', IDS.grau, 1, ['Bonez MC/DJ MAC/CrashDummy', 'DJ MAC', 'CrashDummy'], [IDS.bonez, IDS.djmac, IDS.crash], [mara, jonas]),
  track(IDS.flashing, 'Flashing Lights', IDS.grau, 2, ['Bonez MC'], [IDS.bonez], [mara, lena, jonas, { Name: 'Bonez MC', Type: 'Lyricist' }]),
  track(IDS.hellsBells, 'Hells Bells', IDS.hells, 1, ['AC/DC'], [IDS.acdc]),
  track(IDS.backInBlack, 'Back in Black', IDS.hells, 2, ['AC/DC'], [IDS.acdc]),
  track(IDS.feature, 'Gastauftritt (feat. Kanye West)', IDS.grau, 3, ['Bonez MC', 'Kanye West'], [IDS.bonez, IDS.kanye], [jonas, mara]),
  // Gleiche Aufnahme auf der Single, ohne Wiedergaben (steht nicht oben in „Am häufigsten gehört“)
  { ...track(IDS.strongerSingle, 'Stronger', IDS.singleAlbum, 1, ['Kanye West'], [], []), UserData: { IsFavorite: false, PlayCount: 0 } },
  // Ein langes Album für die Warteschlange rechts
  ...Array.from({ length: 30 }, (_, i) => ({ ...track(hex('d', i + 1), `Nachtlied ${i + 1}`, IDS.long, i + 1, ['AC/DC'], [IDS.acdc]), UserData: { IsFavorite: false, PlayCount: 0 } })),
];
// Zwei Playlists mit demselben Namen und denselben Titeln: nur die Kennung unterscheidet sie
const playlist = (id) => ({ Id: id, Name: 'RAP', Type: 'Playlist', DateCreated: '2026-10-20T10:00:00.0000000Z', ChildCount: 2, ImageTags: {}, UserData: { IsFavorite: false, PlayCount: 0 }, CanDelete: true });
export const PLAYLISTS = [playlist(IDS.rap), playlist(IDS.rap2)];
const inPlaylist = () => [IDS.stronger, IDS.hellsBells].map((id) => ({ ...TRACKS.find((t) => t.Id === id), PlaylistItemId: `e${id}` }));
const all = [...ARTISTS, ...ALBUMS, ...TRACKS];
const byId = new Map([...all, ...PLAYLISTS].map((item) => [item.Id, item]));
// Stress-Daten für SongDNA (nur mit MX_DNA_DATA=1, damit andere Tests unverändert bleiben): ein Titel mit sehr langem
// Namen und 28 Mitwirkenden (lange Namen, alle Rollen), dazu ein Titel nur mit dem Interpreten
if (process.env.MX_DNA_DATA) {
  const roles = ['Composer', 'Lyricist', 'Producer', 'Mixer', 'Engineer', 'Arranger', 'Writer', 'Conductor'];
  const many = Array.from({ length: 28 }, (_, i) => ({ Name: i % 5 === 0 ? `Maximilian Alexander von Hohenzollern-Sigmaringen der ${i + 1}.` : `Mitwirkende Person ${i + 1}`, Type: roles[i % roles.length] }));
  IDS.dnaMany = hex('c', 40);
  IDS.dnaFew = hex('c', 41);
  const extra = [
    track(IDS.dnaMany, 'Ein außergewöhnlich langer Titel mit sehr vielen Mitwirkenden und Zusatz (Extended Radio Edit Remastered 2024)', IDS.graduation, 3, ['Kanye West', 'T-Pain', 'Bonez MC'], [IDS.kanye, IDS.bonez], many),
    track(IDS.dnaFew, 'Solo', IDS.hells, 3, ['AC/DC'], [IDS.acdc], []),
  ];
  for (const item of extra) {
    item.UserData = { IsFavorite: false, PlayCount: 99 };
    TRACKS.push(item);
    all.unshift(item);
    byId.set(item.Id, item);
  }
}

// ── Dateien ──
// Stille, 22,05 kHz mono 16 Bit (rund 44 KB je Sekunde, ähnlich wie echte Musik; bei sehr kleinen Dateien wartet
// Chromium zu lange, bis es anfängt)
const RATE = 22050;
const BPS = RATE * 2;
function wav(seconds) {
  const data = seconds * BPS;
  const head = Buffer.alloc(44);
  head.write('RIFF', 0);
  head.writeUInt32LE(36 + data, 4);
  head.write('WAVEfmt ', 8);
  head.writeUInt32LE(16, 16);
  head.writeUInt16LE(1, 20);
  head.writeUInt16LE(1, 22);
  head.writeUInt32LE(RATE, 24);
  head.writeUInt32LE(BPS, 28);
  head.writeUInt16LE(2, 32);
  head.writeUInt16LE(16, 34);
  head.write('data', 36);
  head.writeUInt32LE(data, 40);
  return Buffer.concat([head, Buffer.alloc(data, 0)]);
}
const AUDIO = wav(SECONDS);
// Download in kleiner Fassung (stream.mp3): so groß wie eine MP3 mit 256 kbit/s, Inhalt egal (wird nicht abgespielt)
let smallCopy = null;
const SMALL = () => (smallCopy ??= Buffer.alloc(SECONDS * 32000, 0xff));

// Umgewandelt fürs Mobilnetz (web/src/unterwegs): echte, stille MP3 (44,1 kHz, stereo) ab einer Stelle, wie Jellyfin ohne
// Länge und ohne Sprungziele. fault.slow und cutStreams() gelten wie bei der Originaldatei.
const MP3_RATES = [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320];
const MP3_FRAME = 1152 / 44100;
function silentMp3(seconds, kbps) {
  const frame = Buffer.alloc(Math.floor((144 * kbps * 1000) / 44100));
  frame.set([0xff, 0xfb, MP3_RATES.indexOf(kbps) << 4, 0]);
  return Buffer.concat(Array(Math.ceil(seconds / MP3_FRAME) + 1).fill(frame));
}
function sendConverted(url, res, fault, streams) {
  const kbps = Number(url.searchParams.get('audioBitRate')) / 1000;
  const from = Number(url.searchParams.get('startTimeTicks') || 0) / 1e7;
  const data = silentMp3(SECONDS - from, kbps);
  const second = kbps * 125;
  res.writeHead(200, { 'Content-Type': 'audio/mpeg' });
  if (!fault.slow) return res.end(data);
  let at = fault.slow * second;
  res.write(data.subarray(0, at));
  streams.add(res);
  const timer = setInterval(() => {
    res.write(data.subarray(at, (at += Math.round(second * 0.27))));
    if (at >= data.length) res.end();
  }, 250);
  res.on('close', () => {
    clearInterval(timer);
    streams.delete(res);
  });
}

const crcTable = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
const crc = (buf) => {
  let c = 0xffffffff;
  for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};
const chunk = (type, data) => {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type), data]);
  const sum = Buffer.alloc(4);
  sum.writeUInt32BE(crc(body));
  return Buffer.concat([len, body, sum]);
};
// pixel(x, y) → [r, g, b]
export function png(size, pixel) {
  const rows = [];
  for (let y = 0; y < size; y++) {
    rows.push(0);
    for (let x = 0; x < size; x++) rows.push(...pixel(x, y));
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(Buffer.from(rows))), chunk('IEND', Buffer.alloc(0))]);
}
// Schwarz-Weiß (Grau in Grau), fast weiß mit wenig Rot (wie 808s), sonst kräftige Farbe
const IMAGES = {
  [IDS.grau]: png(64, (x, y) => ((x >> 3) + (y >> 3)) % 2 ? [235, 235, 235] : [25, 25, 25]),
  [IDS.graduation]: png(64, (x, y) => (Math.hypot(x - 32, y - 32) < 8 ? [200, 40, 40] : [242, 240, 238])),
  [IDS.hells]: png(64, () => [180, 30, 30]),
};
const fallbackImage = png(64, (x, y) => [40 + x, 80, 120 + y]);

// ── Abfragen ──
const send = (res, status, body) => {
  res.writeHead(status, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(body));
};
const param = (url, name) => {
  for (const [key, value] of url.searchParams) if (key.toLowerCase() === name.toLowerCase()) return value;
  return null;
};
const list = (url, items) => {
  const start = Number(param(url, 'startIndex') || 0);
  const limit = Number(param(url, 'limit') || items.length);
  return { Items: items.slice(start, start + limit), TotalRecordCount: items.length, StartIndex: start };
};
const typesOf = (url) => (param(url, 'includeItemTypes') || '').split(',').filter(Boolean);
function query(url, favs) {
  const ids = (param(url, 'ids') || '').split(',').filter(Boolean);
  if (ids.length) return ids.map((id) => byId.get(id)).filter(Boolean);
  let items = all;
  const types = typesOf(url);
  if (types.length) items = items.filter((item) => types.includes(item.Type));
  else items = items.filter((item) => item.Type !== 'MusicArtist');
  const parent = param(url, 'parentId');
  if (parent && byAlbum[parent]) items = TRACKS.filter((t) => t.AlbumId === parent);
  const albumIds = (param(url, 'albumIds') || '').split(',').filter(Boolean);
  if (albumIds.length) items = items.filter((t) => albumIds.includes(t.AlbumId));
  const artistIds = (param(url, 'artistIds') || param(url, 'albumArtistIds') || param(url, 'contributingArtistIds') || '').split(',').filter(Boolean);
  if (artistIds.length) items = items.filter((t) => (t.ArtistItems || []).some((a) => artistIds.includes(a.Id)) || (t.AlbumArtists || []).some((a) => artistIds.includes(a.Id)));
  const term = (param(url, 'searchTerm') || param(url, 'nameStartsWith') || '').toLowerCase();
  // Wie Jellyfin: gesucht wird nur im Namen, „kanye“ findet keinen Titel von Kanye West, nur den mit „feat. Kanye West“
  if (term) items = items.filter((item) => item.Name.toLowerCase().includes(term));
  if (param(url, 'isFavorite') === 'true' || (param(url, 'filters') || '').includes('IsFavorite')) items = items.filter((item) => favs.has(item.Id));
  if (types.includes('Playlist')) items = PLAYLISTS.filter((list) => !term || list.Name.toLowerCase().includes(term));
  if (types.includes('MusicGenre')) items = [];
  return items;
}

// Antwortet auf Bibliotheksabfragen; null heißt: nicht zuständig (geht an das Mock)
function library(req, url, fault, favs) {
  const p = url.pathname.replace(/^\/Users\/[0-9a-f]{32}(?=\/Items)/, '');
  const audio = /^\/Audio\/([0-9a-f]{32})\/(stream|universal)/.exec(p);
  if (audio) return { audio: audio[1] };
  const image = /^\/Items\/([0-9a-f]{32})\/Images\/\w+/.exec(p);
  if (image) return { image: IMAGES[image[1]] || fallbackImage };
  if (fault.json) return { status: fault.json, body: {} };
  if (/^\/Users\/[0-9a-f]{32}\/Images/.test(p)) return { status: 404, body: {} };
  if (p === '/Items/Latest') return { status: 200, body: ALBUMS };
  if (p === '/Items' || p === '/Items/Filters') return { status: 200, body: list(url, query(url, favs).map((item) => ({ ...item, UserData: { ...item.UserData, IsFavorite: favs.has(item.Id) } }))) };
  if (p === '/Artists' || p === '/Artists/AlbumArtists') {
    const term = (param(url, 'searchTerm') || '').toLowerCase();
    return { status: 200, body: list(url, ARTISTS.filter((a) => !term || a.Name.toLowerCase().includes(term))) };
  }
  const one = /^\/Items\/([0-9a-f]{32})$/.exec(p);
  if (one) return byId.has(one[1]) ? { status: 200, body: byId.get(one[1]) } : { status: 404, body: {} };
  if (/^\/(Items|Artists)\/[0-9a-f]{32}\/(Similar|InstantMix)$/.test(p)) return { status: 200, body: { Items: [], TotalRecordCount: 0 } };
  if (/^\/Audio\/[0-9a-f]{32}\/Lyrics$/.test(p)) return { status: 404, body: {} };
  if (p === '/MusicGenres' || p === '/UserItems/Resume' || p === '/Genres') return { status: 200, body: { Items: [], TotalRecordCount: 0 } };
  if (/^\/Playlists\/[0-9a-f]{32}\/Items$/.test(p)) return { status: 200, body: { Items: inPlaylist(), TotalRecordCount: 2 } };
  if (p === '/System/Info/Public') return { status: 200, body: { ServerName: 'Test', Version: '10.11.0', Id: 'f'.repeat(32) } };
  if (/^\/Sessions\/Playing/.test(p)) return { status: 204, body: null };
  // Herz setzen und nehmen merkt sich der Teststand (api.favorites); fault.favorite = Status, mit dem es scheitert
  const heart = /^\/UserFavoriteItems\/([0-9a-f]{32})|^\/Users\/[0-9a-f]{32}\/FavoriteItems\/([0-9a-f]{32})/.exec(p);
  if (heart) {
    const id = heart[1] || heart[2];
    if (fault.favorite) return { status: fault.favorite, body: {} };
    if (!byId.has(id)) return { status: 404, body: {} };
    favs[req.method === 'POST' ? 'add' : 'delete'](id);
    return { status: 200, body: { IsFavorite: req.method === 'POST' } };
  }
  return null;
}

// fault.slow: Musik kommt nur wenig schneller als Echtzeit (wie über Mobilfunk), damit ein Abriss die Wiedergabe trifft.
// streams: laufende Antworten, damit cutStreams() sie mitten im Titel abreißen kann
function sendAudio(req, res, fault, streams) {
  const range = /bytes=(\d+)-(\d*)/.exec(req.headers.range || '');
  const start = range ? Number(range[1]) : 0;
  const end = range?.[2] ? Math.min(Number(range[2]), AUDIO.length - 1) : AUDIO.length - 1;
  const head = { 'Content-Type': 'audio/wav', 'Content-Length': end - start + 1, 'Accept-Ranges': 'bytes' };
  if (range) res.writeHead(206, { ...head, 'Content-Range': `bytes ${start}-${end}/${AUDIO.length}` });
  else res.writeHead(200, head);
  if (!fault.slow) return res.end(AUDIO.subarray(start, end + 1));
  let dead = false;
  // Ein paar Sekunden vorweg (mit weniger fängt Chromium nicht an), dann kaum schneller als Echtzeit: So liegt nie viel
  // im Puffer, und ein Abriss trifft die Wiedergabe nach wenigen Sekunden
  let at = Math.min(end + 1, start + fault.slow * BPS);
  res.write(AUDIO.subarray(start, at));
  streams.add(res);
  const timer = setInterval(() => {
    if (res.destroyed) return clearInterval(timer);
    // Verstummt: Diese Verbindung schickt nie wieder etwas, bleibt aber offen
    if (fault.freeze) dead = true;
    if (dead) return undefined;
    const next = Math.min(end + 1, at + Math.round(BPS * 0.27));
    res.write(AUDIO.subarray(at, next));
    at = next;
    if (at > end) {
      clearInterval(timer);
      streams.delete(res);
      res.end();
    }
  }, 250);
  res.on('close', () => {
    clearInterval(timer);
    streams.delete(res);
  });
}

// Startet den Vorschalt-Server. mock: startMock() aus test/social/helpers.js
export async function startFakeJellyfin(mock) {
  const fault = { audio: null, all: null, json: null, slow: false, download: null, favorite: null, freeze: false };
  const favorites = new Set();
  const streams = new Set();
  const log = [];
  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://x');
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const body = Buffer.concat(chunks);
    log.push(`${req.method} ${url.pathname}${url.search}`);
    if (fault.all === 'down') return req.socket.destroy();
    // Der Dienst (Freunde, MX Connect) steht wie im Heimnetz hinter /musikapp-social
    if (url.pathname.startsWith('/musikapp-social/') && api.socialBase) {
      const up = await fetch(api.socialBase + url.pathname.slice('/musikapp-social'.length) + url.search, {
        method: req.method,
        headers: { authorization: req.headers.authorization || '', 'content-type': req.headers['content-type'] || 'application/json' },
        body: ['GET', 'HEAD'].includes(req.method) ? undefined : body,
      }).catch(() => null);
      if (!up) return req.socket.destroy();
      const text = await up.text();
      res.writeHead(up.status, { 'Content-Type': 'application/json', ...(up.headers.get('retry-after') ? { 'Retry-After': up.headers.get('retry-after') } : {}) });
      return res.end(text);
    }
    if (req.method === 'POST' && url.pathname === '/Users/AuthenticateByName') {
      const name = String(JSON.parse(body.toString() || '{}').Username).toLowerCase();
      const user = Object.values(USERS).find((u) => u.name.toLowerCase() === name);
      return user ? send(res, 200, { AccessToken: user.token, User: { Id: user.id, Name: user.name }, ServerId: 'f'.repeat(32) }) : send(res, 401, {});
    }
    const hit = library(req, url, fault, favorites);
    if (hit?.audio) {
      // 'late': Musik reißt weiter ab, bis die App nachfragt, ob der Server antwortet (bytes=0-0); ab da geht alles wieder
      if (fault.audio === 'late' && req.headers.range === 'bytes=0-0') fault.audio = null;
      if (fault.audio === 'down' || fault.audio === 'late') return req.socket.destroy();
      // Keine Antwort, Verbindung bleibt offen
      if (fault.freeze) return streams.add(res);
      if (fault.audio) return send(res, fault.audio, {});
      if (url.pathname.endsWith('/stream.mp3') && url.searchParams.has('playSessionId')) return sendConverted(url, res, fault, streams);
      if (url.pathname.endsWith('/stream.mp3')) {
        // Wie Jellyfin am 24.11.2026, als es nicht umrechnen konnte: 200 ohne Inhalt
        const data = fault.download === 'empty' ? Buffer.alloc(0) : SMALL();
        res.writeHead(200, { 'Content-Type': 'audio/mpeg', 'Content-Length': data.length });
        return res.end(data);
      }
      return sendAudio(req, res, fault, streams);
    }
    if (hit?.image) {
      res.writeHead(200, { 'Content-Type': 'image/png', 'Content-Length': hit.image.length });
      return res.end(hit.image);
    }
    if (hit) {
      if (hit.status === 204) return res.writeHead(204).end();
      return send(res, hit.status, hit.body);
    }
    const hasBody = !['GET', 'HEAD'].includes(req.method);
    const up = await fetch(mock.url + url.pathname + url.search, {
      method: req.method,
      headers: { authorization: req.headers.authorization || '', 'content-type': req.headers['content-type'] || 'application/json' },
      body: hasBody ? body : undefined,
    }).catch(() => null);
    if (!up) return send(res, 502, {});
    res.writeHead(up.status, { 'Content-Type': up.headers.get('content-type') || 'application/json' });
    res.end(Buffer.from(await up.arrayBuffer()));
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const api = {
    socialBase: null,
    url: `http://127.0.0.1:${server.address().port}`,
    fault,
    log,
    // Ids mit Herz (wie Jellyfin sie für das Konto speichert)
    favorites,
    audioRequests: () => log.filter((line) => /\/Audio\//.test(line)),
    // Reißt alle laufenden Musik-Antworten ab (Funkloch)
    cutStreams() {
      for (const res of streams) res.destroy();
      streams.clear();
    },
    close: () =>
      new Promise((resolve) => {
        server.close(resolve);
        server.closeAllConnections?.();
      }),
  };
  return api;
}
