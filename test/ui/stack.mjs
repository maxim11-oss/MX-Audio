// Testaufbau für die Oberfläche von Freunde, Chat und Profil. Alles lokal und wegwerfbar:
// Mock-Jellyfin (test/social/helpers.js), der Dienst social/ auf einem Testport mit temporärem Datenordner,
// ein Vorschalt-Server (Jellyfin plus /musikapp-social), zwei App-Server mit eigenem DATA_DIR und zwei Vite-Server.
// Nie der echte Dienst, nie das echte Konto, nie %APPDATA%\musikapp. Aufruf: node test/ui/stack.mjs <Ordner>
// Der Ordner bekommt stack.json (Ports, Prozesskennungen). Beenden: Datei STOP im Ordner anlegen.
// Steuern: GET http://127.0.0.1:4391/__ctl?social=on|off|old
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { startMock, startService, befriend, USERS, TRACKS, PLAYLISTS } from '../social/helpers.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const dir = path.resolve(process.argv[2] || 'ui-stack');
fs.mkdirSync(dir, { recursive: true });
const FRONT = 4391;
const APPS = { alice: 4392, bob: 4393 };
const WEBS = { alice: 5181, bob: 5182 };

const mock = await startMock();
mock.addPlaylist(PLAYLISTS[0], USERS.alice, 'Alices Mix');
mock.addPlaylist(PLAYLISTS[1], USERS.alice, 'Zweite Liste');
const service = await startService(mock, { dir: path.join(dir, 'social-data'), env: { WAIT_MS: '4000' } });

let mode = 'on';
const catalog = Object.values(TRACKS).map((t) => ({ Id: t.id, Type: 'Audio', Name: t.name, Artists: [t.artist], AlbumArtist: t.artist, AlbumId: 'b'.repeat(32) }));
const send = (res, status, body) => {
  res.writeHead(status, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(body));
};
const front = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  const chunks = [];
  for await (const c of req) chunks.push(c);
  const body = Buffer.concat(chunks);
  const hasBody = !['GET', 'HEAD'].includes(req.method);
  if (url.pathname === '/__ctl') {
    // demo=1: Hördaten für Profil (Top des Monats) und Freunde-Statistik
    if (url.searchParams.get('demo') === '1') {
      mock.state.top[USERS.alice.id] = [[TRACKS.one.id, 5, 900], [TRACKS.two.id, 2, 400]];
      mock.state.top[USERS.bob.id] = [[TRACKS.one.id, 3, 500]];
      mock.state.last = [[USERS.alice.id, TRACKS.one.id, 120], [USERS.bob.id, TRACKS.two.id, 300]];
      // „Was wir gemeinsam hören“ (Profil von Bob aus Sicht von Alice): Versionen, mehrere Künstler und ein Tipp
      const id = (n) => String(n).repeat(32);
      mock.addTrack({ id: id(1), name: 'Nachtfahrt', artist: 'Band Eins', artistId: id('d') });
      mock.addTrack({ id: id(2), name: 'Nachtfahrt', artist: 'Band Eins', artistId: id('d'), ms: 201000 });
      mock.addTrack({ id: id(3), name: 'Ein sehr langer Songname, der auf dem Handy umbrechen muss', artist: 'Die Zweite Band mit langem Namen', artistId: id('e') });
      mock.addTrack({ id: id(4), name: 'Nur Bob hört das', artist: 'Band Drei', artistId: id('f') });
      mock.state.perItem = [
        [USERS.alice.id, TRACKS.one.id, 5], [USERS.bob.id, TRACKS.one.id, 3],
        [USERS.alice.id, id(1), 12], [USERS.bob.id, id(2), 48],
        [USERS.alice.id, id(3), 1234], [USERS.bob.id, id(3), 2],
        [USERS.bob.id, id(4), 7],
      ];
    }
    mode = url.searchParams.get('social') || mode;
    return send(res, 200, { mode });
  }
  if (url.pathname.startsWith('/musikapp-social/')) {
    if (mode === 'off') return req.socket.destroy();
    const rest = url.pathname.slice('/musikapp-social'.length) + url.search;
    if (mode === 'old' && url.pathname.endsWith('/health')) return send(res, 200, { service: 'musikapp-social', version: 5 });
    if (mode === 'old') return send(res, 404, {});
    const up = await fetch(service.base + rest, {
      method: req.method,
      headers: { authorization: req.headers.authorization || '', 'content-type': req.headers['content-type'] || 'application/json' },
      body: hasBody ? body : undefined,
    }).catch(() => null);
    if (!up) return req.socket.destroy();
    const text = await up.text();
    res.writeHead(up.status, { 'Content-Type': 'application/json', ...(up.headers.get('retry-after') ? { 'Retry-After': up.headers.get('retry-after') } : {}) });
    return res.end(text);
  }
  if (req.method === 'POST' && url.pathname === '/Users/AuthenticateByName') {
    const name = String(JSON.parse(body.toString() || '{}').Username).toLowerCase();
    const user = Object.values(USERS).find((u) => u.name.toLowerCase() === name);
    return user ? send(res, 200, { AccessToken: user.token, User: { Id: user.id, Name: user.name } }) : send(res, 401, {});
  }
  if (req.method === 'GET' && url.pathname === '/Items' && (url.searchParams.get('searchTerm') || url.searchParams.get('includeItemTypes') === 'Playlist')) {
    if (url.searchParams.get('includeItemTypes') === 'Playlist') {
      return send(res, 200, { Items: [PLAYLISTS[0], PLAYLISTS[1]].map((id, i) => ({ Id: id, Type: 'Playlist', Name: i ? 'Zweite Liste' : 'Alices Mix', ChildCount: 2 })), TotalRecordCount: 2 });
    }
    const term = url.searchParams.get('searchTerm').toLowerCase();
    return send(res, 200, { Items: catalog.filter((t) => t.Name.toLowerCase().includes(term)) });
  }
  if (url.pathname === '/System/Info/Public') return send(res, 200, { ServerName: 'Test' });
  if (/^\/Playlists\/[0-9a-f]{32}\/Items$/.test(url.pathname)) return send(res, 200, { Items: catalog });
  const up = await fetch(mock.url + url.pathname + url.search, { method: req.method, headers: { authorization: req.headers.authorization || '' }, body: hasBody ? body : undefined }).catch(() => null);
  if (!up) return send(res, 502, {});
  res.writeHead(up.status, { 'Content-Type': up.headers.get('content-type') || 'application/json' });
  res.end(Buffer.from(await up.arrayBuffer()));
});
await new Promise((resolve) => front.listen(FRONT, '127.0.0.1', resolve));

const children = [];
const run = (args, env) => {
  const child = spawn(process.execPath, args, { cwd: ROOT, env: { ...process.env, ...env }, stdio: 'ignore' });
  children.push(child);
  return child.pid;
};
for (const who of Object.keys(APPS)) {
  const data = path.join(dir, `app-${who}`);
  fs.mkdirSync(data, { recursive: true });
  run(['server/index.js'], { PORT: String(APPS[who]), DATA_DIR: data, JELLYFIN_URL: `http://127.0.0.1:${FRONT}`, LIDARR_URL: '', LIDARR_API_KEY: '', LASTFM_USER: '' });
}
for (const who of Object.keys(APPS)) {
  for (let i = 0; i < 100; i++) {
    const ok = await fetch(`http://127.0.0.1:${APPS[who]}/api/music/status`).then((r) => r.ok).catch(() => false);
    if (ok) break;
    await new Promise((r) => setTimeout(r, 100));
  }
  const res = await fetch(`http://127.0.0.1:${APPS[who]}/api/music/connect`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ server: `http://127.0.0.1:${FRONT}`, username: who, password: 'test' }),
  });
  if (!res.ok) throw new Error(`Anmeldung ${who}: ${res.status}`);
}
const vite = path.join(ROOT, 'node_modules/vite/bin/vite.js');
for (const who of Object.keys(WEBS)) run([vite, '--config', 'web/vite.config.js', '--port', String(WEBS[who]), '--strictPort', '--host', '127.0.0.1'], { MX_API: `http://127.0.0.1:${APPS[who]}` });

// Ein Verlauf mit Carol zum Nachladen: 70 ältere Nachrichten direkt in die Datei, dann eine echte Nachricht
await befriend(service, 'alice', 'carol');
const [a, c] = [USERS.alice.id, USERS.carol.id].sort();
fs.mkdirSync(path.join(service.dir, 'chat'), { recursive: true });
const lines = Array.from({ length: 70 }, (_, i) => JSON.stringify({ id: i + 1, from: i % 2 ? USERS.alice.id : USERS.carol.id, at: Date.now() - (80 - i) * 3600_000, type: 'text', text: `Alte Nachricht ${i + 1}` }));
fs.writeFileSync(path.join(service.dir, 'chat', `${a}_${c}.jsonl`), `${lines.join('\n')}\n`);
await service.post('carol', `/v1/threads/${USERS.alice.id}/messages`, { type: 'text', text: 'Neueste von Carol' });

fs.writeFileSync(path.join(dir, 'stack.json'), JSON.stringify({ pid: process.pid, front: FRONT, apps: APPS, webs: WEBS, children: children.map((x) => x.pid), serviceDir: service.dir }));
console.log('bereit');
const stop = async () => {
  for (const child of children) child.kill();
  await service.stop();
  await mock.close();
  front.close();
  fs.rmSync(service.dir, { recursive: true, force: true });
  process.exit(0);
};
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
fs.watchFile(path.join(dir, 'STOP'), { interval: 500 }, () => fs.existsSync(path.join(dir, 'STOP')) && stop());
