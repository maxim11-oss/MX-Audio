// Minimaler Jellyfin-Mock fuer Tests (nur die benutzten Endpunkte)
const http = require('http');

function wav(seconds, freq) {
  const sr = 8000, n = sr * seconds;
  const buf = Buffer.alloc(44 + n * 2);
  buf.write('RIFF', 0); buf.writeUInt32LE(36 + n * 2, 4); buf.write('WAVEfmt ', 8);
  buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20); buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(sr, 24); buf.writeUInt32LE(sr * 2, 28); buf.writeUInt16LE(2, 32); buf.writeUInt16LE(16, 34);
  buf.write('data', 36); buf.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) buf.writeInt16LE(Math.round(Math.sin((2 * Math.PI * freq * i) / sr) * 8000), 44 + i * 2);
  return buf;
}
const AUDIO = wav(20, 440);

const T = (id, name, artist, album, secs) => ({ Id: id, Name: name, Artists: [artist], AlbumArtist: artist, Album: album, AlbumId: 'alb-' + album, RunTimeTicks: secs * 1e7, ImageTags: {} });
const tracks = [
  T('t1', 'Glasshouse Summer', 'Nova Harbor', 'Low Tide Radio', 214),
  T('t2', 'Paper Moons', 'Kiri Vale', 'Seven Windows', 187),
  T('t3', 'Static Bloom', 'Soft Static', 'Field Notes', 241),
  T('t4', 'Slow Orbit', 'Eli Rowan', 'Small Gravity', 198)
];
const playlists = [{ Id: 'p1', Name: 'Fokus', ChildCount: 2, ids: ['t3', 't4'] }];
const lyrics = {
  t2: { Lyrics: [
    { Start: 0, Text: 'Cut a paper moon' }, { Start: 30000000, Text: 'Pinned it to the wall' },
    { Start: 60000000, Text: 'Seven windows open' }, { Start: 90000000, Text: 'Counting every light' }] },
  t1: { Lyrics: [{ Text: 'Unsynced line one' }, { Text: 'Unsynced line two' }] }
};

function start(port) {
  const log = [];
  const srv = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://x');
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Headers', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET,POST,OPTIONS');
    if (req.method === 'OPTIONS') { res.statusCode = 204; return res.end(); }
    log.push(req.method + ' ' + u.pathname);
    const json = (o, code) => { res.statusCode = code || 200; res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify(o)); };
    let body = '';
    req.on('data', (c) => (body += c));
    req.on('end', () => {
      if (u.pathname === '/Users/AuthenticateByName') {
        const b = JSON.parse(body);
        if (b.Username === 'mamix' && b.Pw === 'pw') return json({ AccessToken: 'TOK', User: { Id: 'u1', Name: 'mamix' } });
        return json({}, 401);
      }
      if (u.pathname === '/Users/u1/Items') {
        const type = u.searchParams.get('IncludeItemTypes');
        if (type === 'Playlist') return json({ Items: playlists.map((p) => ({ Id: p.Id, Name: p.Name, ChildCount: p.ids.length })) });
        const term = (u.searchParams.get('SearchTerm') || '').toLowerCase();
        return json({ Items: tracks.filter((t) => !term || t.Name.toLowerCase().includes(term)) });
      }
      if (u.pathname.startsWith('/Sessions/Playing')) { res.statusCode = 204; return res.end(); }
      let m = u.pathname.match(/^\/Playlists\/(\w+)\/Items$/);
      if (m) { const p = playlists.find((x) => x.Id === m[1]); return json({ Items: tracks.filter((t) => p.ids.includes(t.Id)) }); }
      if (u.pathname === '/Playlists' && req.method === 'POST') {
        const b = JSON.parse(body);
        const id = 'p' + (playlists.length + 1);
        playlists.push({ Id: id, Name: b.Name, ids: b.Ids });
        return json({ Id: id });
      }
      if (/^\/Items\/.+\/Images\/Primary$/.test(u.pathname)) {
        res.setHeader('Content-Type', 'image/svg+xml');
        return res.end('<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64"><rect width="64" height="64" fill="#e8731a"/></svg>');
      }
      m = u.pathname.match(/^\/Audio\/(\w+)\/Lyrics$/);
      if (m) return lyrics[m[1]] ? json(lyrics[m[1]]) : json({}, 404);
      m = u.pathname.match(/^\/Audio\/(\w+)\/universal$/);
      if (m) {
        res.setHeader('Content-Type', 'audio/wav');
        res.setHeader('Accept-Ranges', 'bytes');
        const r = req.headers.range;
        if (r) {
          const [a, b] = r.replace('bytes=', '').split('-');
          const s = +a, e = b ? +b : AUDIO.length - 1;
          res.statusCode = 206;
          res.setHeader('Content-Range', `bytes ${s}-${e}/${AUDIO.length}`);
          res.setHeader('Content-Length', e - s + 1);
          return res.end(AUDIO.subarray(s, e + 1));
        }
        res.setHeader('Content-Length', AUDIO.length);
        return res.end(AUDIO);
      }
      res.statusCode = 404; res.end();
    });
  });
  return new Promise((r) => srv.listen(port, '127.0.0.1', () => r({ srv, log, playlists })));
}
module.exports = { start };
