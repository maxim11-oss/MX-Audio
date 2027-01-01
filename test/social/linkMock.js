import http from 'node:http';
import { USERS, startMock } from './helpers.js';

// Testaufbau für öffentliche Links: vor dem Mock-Jellyfin aus helpers.js steht einer, der zusätzlich Alben, Titel einer
// Playlist und Cover kennt. state.hidden: Kennungen, die nur Alice sehen darf (wie eine gesperrte Bibliothek).
export const ALBUM = 'c1'.repeat(16);
export const SONG = 'c2'.repeat(16);
export const LIST = 'c3'.repeat(16);
export const PUBLIC = 'https://musik.example.org/jellyfin';
export const SECRET_TAG = 'Standort 52.5200 13.4050';

const segment = (marker, body) => {
  const head = Buffer.from([0xff, marker, 0, 0]);
  head.writeUInt16BE(body.length + 2, 2);
  return Buffer.concat([head, body]);
};
// Kleinster Aufbau eines JPEG (nicht darstellbar): Kameradaten, Farbprofil, Kommentar, Maße 64 × 32, Bilddaten, Anhang
export const jpeg = () =>
  Buffer.concat([
    Buffer.from([0xff, 0xd8]),
    segment(0xe0, Buffer.from('JFIF\0')),
    segment(0xe1, Buffer.from(`Exif\0\0${SECRET_TAG}`)),
    segment(0xe2, Buffer.from('ICC_PROFILE\0farben')),
    segment(0xfe, Buffer.from(SECRET_TAG)),
    segment(0xc0, Buffer.from([8, 0, 32, 0, 64, 1, 1, 0x11, 0])),
    segment(0xda, Buffer.from([1, 1, 0, 0, 63, 0])),
    Buffer.from([1, 2, 0xff, 0, 3, 0xff, 0xd0, 4, 0xff, 0xd9]),
    Buffer.from(SECRET_TAG),
  ]);

export async function startLinkMock() {
  const mock = await startMock();
  const song = (n, extra) => ({ Id: n ? `d${n}`.padEnd(32, '0') : SONG, Type: 'Audio', Name: `Titel ${n}`, Artists: ['Band A'], AlbumArtist: 'Band A', AlbumId: ALBUM, AlbumPrimaryImageTag: 'tag', RunTimeTicks: 185 * 1e7, ImageBlurHashes: { Primary: { tag: 'L6PZfSjE.AyE_3t7t7R**0o#DgR4' } }, ...extra });
  const state = {
    image: jpeg(),
    hidden: new Set(),
    forbidden: mock.state.forbidden,
    requests: 0,
    items: new Map([
      [SONG, song(0, { Name: 'Nachtfahrt' })],
      [ALBUM, { Id: ALBUM, Type: 'MusicAlbum', Name: 'Erstes Album', AlbumArtist: 'Band A', ProductionYear: 2019, ImageTags: { Primary: 'tag' }, ImageBlurHashes: { Primary: { tag: 'L6PZfSjE.AyE_3t7t7R**0o#DgR4' } } }],
      [LIST, { Id: LIST, Type: 'Playlist', Name: 'Sommer' }],
    ]),
    album: [song(1), song(2, { Artists: ['Band A', 'Gast'] })],
    list: [song(3), song(4, { Name: 'Anderer Song', Artists: ['Band B'] })],
  };
  const front = http.createServer(async (req, res) => {
    state.requests += 1;
    const url = new URL(req.url, 'http://x');
    const token = /Token="([^"]*)"/.exec(req.headers.authorization || '')?.[1];
    const json = (status, body) => res.writeHead(status, { 'Content-Type': 'application/json', Connection: 'close' }).end(JSON.stringify(body));
    const may = (id) => Object.values(USERS).some((user) => user.token === token && !user.disabled) && (!state.hidden.has(id) || token === USERS.alice.token);
    const page = (items) => json(200, { Items: items.slice(0, Number(url.searchParams.get('limit')) || undefined), TotalRecordCount: items.length });
    const id = url.searchParams.get('ids');
    if (url.pathname === '/Items' && state.items.has(id)) return json(200, { Items: may(id) ? [state.items.get(id)] : [] });
    if (url.pathname === '/Items' && url.searchParams.get('parentId') === ALBUM) return page(may(ALBUM) ? state.album : []);
    if (url.pathname === `/Playlists/${LIST}/Items`) return may(LIST) ? page(state.list) : json(403, {});
    if (/^\/Items\/[0-9a-f]{32}\/Images\/Primary$/.test(url.pathname)) return state.image && may() ? res.writeHead(200, { 'Content-Type': 'image/jpeg', Connection: 'close' }).end(state.image) : json(404, {});
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const up = await fetch(mock.url + req.url, { method: req.method, headers: { authorization: req.headers.authorization || '', 'content-type': 'application/json' }, body: chunks.length ? Buffer.concat(chunks) : undefined });
    res.writeHead(up.status, { 'Content-Type': 'application/json', Connection: 'close' }).end(Buffer.from(await up.arrayBuffer()));
  });
  await new Promise((resolve) => front.listen(0, '127.0.0.1', resolve));
  const close = async () => {
    front.close();
    front.closeAllConnections();
    await mock.close();
  };
  return { ...mock, url: `http://127.0.0.1:${front.address().port}`, state, close };
}
