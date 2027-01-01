import http from 'node:http';
import net from 'node:net';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

// Testaufbau: ein Mock-Jellyfin auf 127.0.0.1 und der Dienst auf einem freien Testport mit temporärem Datenordner.
// Nichts davon berührt den echten Server, echte Konten oder %APPDATA%\musikapp.

const SERVICE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../social/service.js');
export const API_KEY = 'feedface'.repeat(4);
// Ein Konto nur zum Aufwärmen des Dienstes; es steht in keiner Kontenliste
const WARMUP_TOKEN = '0f'.repeat(16);
const WARMUP_ID = 'f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0';

const hex = (prefix, n) => prefix.repeat(32).slice(0, 32 - String(n).length) + n;
export const USERS = {
  alice: { id: 'aaaaaaaa11111111aaaaaaaa11111111', name: 'Alice', token: '0a'.repeat(16) },
  bob: { id: 'bbbbbbbb22222222bbbbbbbb22222222', name: 'Bob', token: '0b'.repeat(16) },
  carol: { id: 'cccccccc33333333cccccccc33333333', name: 'Carol', token: '0c'.repeat(16) },
  dave: { id: 'dddddddd44444444dddddddd44444444', name: 'Dave', token: '0d'.repeat(16), disabled: true },
};
// Weitere aktive Konten ohne Zugang, nur zum Suchen und für Obergrenzen
export const EXTRA = Array.from({ length: 10 }, (_, i) => ({ id: hex('e', i + 1), name: `Mia${String(i + 1).padStart(2, '0')}`, token: null }));
export const TRACKS = {
  one: { id: hex('7', 1), name: 'Erster Song', artist: 'Band A' },
  two: { id: hex('7', 2), name: 'Zweiter Song', artist: 'Band B' },
};
export const PLAYLISTS = Array.from({ length: 7 }, (_, i) => hex('9', i + 1));

const json = (res, status, body) => {
  res.writeHead(status, { 'Content-Type': 'application/json', Connection: 'close' });
  res.end(body === undefined ? '' : JSON.stringify(body));
};
const dashed = (id) => `${id.slice(0, 8)}-${id.slice(8, 12)}-${id.slice(12, 16)}-${id.slice(16, 20)}-${id.slice(20)}`;

export async function startMock() {
  const state = {
    log: [], // { method, path, who, body }
    forbidden: [], // Aufrufe von Sessions/Playing*
    failDelete: false,
    failPost: false,
    apiKeyCanRevoke: false, // Jellyfin prüft die Nutzer-Id: ein API-Schlüssel hat keine, also 403
    postDelay: 0, // Millisekunden, bevor ein POST auf Playlist-Nutzer antwortet
    deleteDelay: 0,
    playlists: new Map(), // id → { owner, name, shares: Map(userId → canEdit) }
    sessions: [],
    recent: {}, // userId → [[itemId, DateCreated]]
    perItem: null, // [[userId, itemId, Wiedergaben]] statt der festen Antwort der Wiedergaben je Konto und Titel (alle Zeiträume)
    top: {}, // userId → [[itemId, Wiedergaben, Sekunden]] (Top-Songs der letzten 30 Tage)
    last: [], // [userId, itemId, Sekunden her]
    albums: [], // Alben der Bibliothek, wie Jellyfin sie liefert; ChildCount: so viele Titel liegen da
    failMe: false, // /Users/Me antwortet mit 500 (Jellyfin hat gerade ein Problem)
  };
  const everyone = [...Object.values(USERS), ...EXTRA];
  const byToken = (token) => Object.values(USERS).find((u) => u.token === token);
  const catalog = new Map(Object.values(TRACKS).map((t) => [t.id, { Id: t.id, Type: 'Audio', Name: t.name, Artists: [t.artist], AlbumArtist: t.artist, ArtistItems: [{ Id: hex('a', 1), Name: t.artist }], AlbumId: hex('b', 1) }]));

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://x');
    const token = /Token="([^"]*)"/.exec(req.headers.authorization || '')?.[1];
    const user = byToken(token);
    const admin = token === API_KEY;
    let text = '';
    for await (const chunk of req) text += chunk;
    let body = null;
    try {
      body = text ? JSON.parse(text) : null;
    } catch {
      // kein JSON
    }
    state.log.push({ method: req.method, path: url.pathname + url.search, who: admin ? 'apikey' : user?.name || 'anon', body });
    if (/^\/Sessions\/Playing/i.test(url.pathname)) {
      state.forbidden.push(`${req.method} ${url.pathname}`);
      return json(res, 200, {});
    }
    if (state.failMe && url.pathname === '/Users/Me') return json(res, 500, {});
    if (!admin && token !== WARMUP_TOKEN && (!user || user.disabled)) return json(res, 401, { error: 'unauthorized' });

    if (req.method === 'GET' && url.pathname === '/Users/Me' && token === WARMUP_TOKEN) return json(res, 200, { Id: WARMUP_ID, Name: 'Warmup', Policy: { IsDisabled: false } });
    if (req.method === 'GET' && url.pathname === '/Users/Me') {
      return user ? json(res, 200, { Id: user.id, Name: user.name, Policy: { IsDisabled: false } }) : json(res, 400, {});
    }
    if (req.method === 'GET' && url.pathname === '/Users') {
      if (!admin) return json(res, 403, {});
      return json(res, 200, everyone.map((u) => ({ Id: u.id, Name: u.name, Policy: { IsDisabled: Boolean(u.disabled) } })));
    }
    if (req.method === 'GET' && url.pathname === '/Items') {
      const parent = url.searchParams.get('parentId');
      if (parent) return json(res, 200, { Items: [], TotalRecordCount: state.albums.find((a) => a.Id === parent)?.ChildCount || 0 });
      if (!url.searchParams.has('ids') && url.searchParams.get('includeItemTypes') === 'MusicAlbum') return json(res, 200, { Items: state.albums });
      const ids = (url.searchParams.get('ids') || '').split(',').filter(Boolean);
      const items = ids.map((id) => catalog.get(id) || (state.playlists.has(id) ? { Id: id, Type: 'Playlist', Name: state.playlists.get(id).name } : null)).filter(Boolean);
      return json(res, 200, { Items: items });
    }
    if (req.method === 'GET' && url.pathname === '/Sessions') return json(res, 200, state.sessions);
    if (req.method === 'POST' && url.pathname === '/user_usage_stats/submit_custom_query') {
      const sql = body?.CustomQueryString || '';
      const who = /UserId = '([0-9a-f]{32})'/.exec(sql)?.[1];
      let results = [];
      if (/ORDER BY DateCreated DESC LIMIT 20/.test(sql)) results = state.recent[who] || [];
      else if (/ORDER BY 2 DESC LIMIT \d+/.test(sql)) results = state.top[who] || [];
      else if (/MAX\(DateCreated\)/.test(sql)) results = state.last;
      else if (/SELECT UserId, ItemId, COUNT/.test(sql)) results = state.perItem || [[USERS.alice.id, TRACKS.one.id, 5], [USERS.bob.id, TRACKS.one.id, 3]];
      else if (/SELECT UserId, COUNT/.test(sql)) results = [[USERS.alice.id, 5, 900, 1, 1], [USERS.bob.id, 3, 500, 1, 1]];
      return json(res, 200, { results });
    }

    // Playlist ändern: "Users" ersetzt die ganze Rechteliste
    const update = req.method === 'POST' && /^\/Playlists\/([0-9a-f]{32})$/.exec(url.pathname);
    if (update) {
      const playlist = state.playlists.get(update[1]);
      if (!playlist) return json(res, 404, { title: 'Playlist not found.' });
      if (user?.id !== playlist.owner) return json(res, 403, { title: 'Access forbidden.' });
      if (state.failPost) return json(res, 500, {});
      if (body?.Users) playlist.shares = new Map(body.Users.map((u) => [u.UserId.replace(/-/g, '').toLowerCase(), Boolean(u.CanEdit)]));
      if (state.postDelay) await new Promise((resolve) => setTimeout(resolve, state.postDelay));
      return json(res, 204);
    }

    // Titel einer Playlist: nur für den Eigentümer und alle, mit denen sie geteilt ist
    const titles = req.method === 'GET' && /^\/Playlists\/([0-9a-f]{32})\/Items$/.exec(url.pathname);
    if (titles) {
      const playlist = state.playlists.get(titles[1]);
      if (!playlist) return json(res, 404, { title: 'Playlist not found.' });
      if (user?.id !== playlist.owner && !playlist.shares.has(user?.id)) return json(res, 403, { title: 'Access forbidden.' });
      return json(res, 200, { Items: [] });
    }

    const pl = /^\/Playlists\/([0-9a-f]{32})\/Users(?:\/([0-9a-f]{32}))?$/.exec(url.pathname);
    if (pl) {
      const [, id, target] = pl;
      const playlist = state.playlists.get(id);
      if (!playlist) return json(res, 404, { title: 'Playlist not found.' });
      const caller = user?.id;
      const isOwner = caller === playlist.owner;
      const canView = isOwner || playlist.shares.get(caller) === true;
      if (req.method === 'GET' && !target) {
        if (!canView) return json(res, 403, { title: 'Access forbidden.' });
        // Jellyfin-Kennungen können mit Bindestrichen kommen: Der Dienst muss damit umgehen
        return json(res, 200, [...playlist.shares].map(([uid, canEdit]) => ({ UserId: dashed(uid), CanEdit: canEdit })));
      }
      if (req.method === 'POST' && target) {
        if (!isOwner) return json(res, 403, { title: 'Access forbidden.' });
        // Wie Jellyfin 12.4: Absturz, solange das Konto die private Playlist noch nicht sehen kann
        if (!playlist.shares.has(target)) return json(res, 500, { title: 'NullReferenceException' });
        playlist.shares.set(target, Boolean(body?.CanEdit));
        return json(res, 204);
      }
      if (req.method === 'DELETE' && target) {
        if (state.deleteDelay) await new Promise((resolve) => setTimeout(resolve, state.deleteDelay));
        if (state.failDelete) return json(res, 500, {});
        if (!isOwner && !(admin && state.apiKeyCanRevoke)) return json(res, 403, { title: 'Forbidden' });
        if (!playlist.shares.delete(target)) return json(res, 404, {});
        return json(res, 204);
      }
    }
    json(res, 404, {});
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));

  return {
    url: `http://127.0.0.1:${server.address().port}`,
    state,
    // Einen weiteren Titel (und seine Künstler, mit Bild) in die Bibliothek legen: { id, name, artist, artistId, ms, albumId }
    addTrack({ id, name, artist, artistId, ms = 200000, album, albumId = hex('b', 1) }) {
      catalog.set(id, { Id: id, Type: 'Audio', Name: name, Artists: [artist], AlbumArtist: artist, ArtistItems: [{ Id: artistId, Name: artist }], Album: album, AlbumId: albumId, RunTimeTicks: ms * 1e4 });
      catalog.set(artistId, { Id: artistId, Type: 'MusicArtist', Name: artist, ImageTags: { Primary: 'x' } });
    },
    // Eine Playlist des Eigentümers anlegen (Standard: Alice)
    addPlaylist(id, owner = USERS.alice, name = 'Meine Playlist') {
      state.playlists.set(id, { owner: owner.id, name, shares: new Map() });
    },
    // Anfragen an Jellyfin, die der Test auswerten will
    calls: (pattern) => state.log.filter((entry) => pattern.test(`${entry.method} ${entry.path}`)),
    close: () =>
      new Promise((resolve) => {
        server.close(resolve);
        server.closeAllConnections?.();
      }),
  };
}

// Freie Ports bestimmt das Betriebssystem (listen(0)). Frühere feste Bereiche je Dateiname waren in zwei gleichzeitigen
// Läufen (zwei Jobs, zwei Terminals) identisch: Beide Läufe probierten dieselben Ports, und ein Lauf sprach mit dem
// Dienst des anderen. Zusätzlich merkt sich der Prozess vergebene Ports, damit er nie zweimal denselben nimmt. Nie 4320.
const usedPorts = new Set();
async function freePort() {
  for (let tries = 0; tries < 100; tries++) {
    const port = await new Promise((resolve) => {
      const probe = net.createServer();
      probe.once('error', () => resolve(0));
      probe.listen(0, '127.0.0.1', () => {
        const { port: got } = probe.address();
        probe.close(() => resolve(got));
      });
    });
    if (!port || port === 4320 || usedPorts.has(port)) continue;
    usedPorts.add(port);
    return port;
  }
  throw new Error('Kein freier Testport');
}

// Startet den Dienst als eigenen Prozess. Immer mit ausdrücklichem Port und Datenordner, LIDARR_URL leer.
export async function startService(mock, { env = {}, dir } = {}) {
  const dataDir = dir || fs.mkdtempSync(path.join(os.tmpdir(), 'mx-social-'));
  const logs = [];
  let child;
  let port;
  let base;

  // Startet den Prozess und wartet, bis er antwortet. Ein Aufwärmen mit einem eigenen Konto (das kein Test benutzt)
  // löst die erste Anfrage an Jellyfin aus: In dieser Testumgebung (Windows, viele parallele Prozesse) stürzt ein
  // frisch gestarteter Node-Prozess gelegentlich beim ersten ausgehenden Aufruf nativ ab (Exit-Code 0xC0000409, ohne
  // jede Meldung, außerhalb der parallelen Suite nicht nachzustellen). Dann wird neu gestartet, statt den Test zu kippen.
  async function launch() {
    port = await freePort();
    const logFile = path.join(os.tmpdir(), `mx-social-log-${process.pid}-${port}.txt`);
    const logFd = fs.openSync(logFile, 'w');
    child = spawn(process.execPath, [SERVICE], {
      env: { ...process.env, JELLYFIN_URL: mock.url, JELLYFIN_API_KEY: API_KEY, PORT: String(port), DATA_DIR: dataDir, LIDARR_URL: '', LIDARR_API_KEY: '', TRUSTED_PROXY: '', SAVE_DELAY_MS: '0', ...env },
      stdio: ['ignore', logFd, logFd],
    });
    fs.closeSync(logFd);
    // Das Protokoll des Dienstes liegt in einer Datei; logs.join('') liest es bei Bedarf
    logs.join = () => {
      try {
        return fs.readFileSync(logFile, 'utf8');
      } catch {
        return '';
      }
    };
    base = `http://127.0.0.1:${port}`;
    const deadline = Date.now() + 8000;
    for (;;) {
      try {
        // Erst wenn UNSER Prozess meldet, dass er den Port belegt hat; sonst könnte ein fremder Dienst auf dem Port antworten
        if (logs.join().includes(`läuft auf Port ${port} `) && (await fetch(`${base}/health`, { headers: { Connection: 'close' } })).ok) break;
      } catch {
        // noch nicht bereit
      }
      if (child.exitCode !== null) throw new Error(`Dienst beendet sich: ${logs.join('')}`);
      if (Date.now() > deadline) throw new Error(`Dienst startet nicht: ${logs.join('')}`);
      await new Promise((resolve) => setTimeout(resolve, 40));
    }
    // Hat jemand anderes den Port erwischt, antwortet dessen Dienst, nicht unserer: dann neu starten
    if (child.exitCode !== null) throw new Error(`Dienst beendet sich: ${logs.join('')}`);
    const warm = await fetch(`${base}/v1/unread`, { headers: { Connection: 'close', Authorization: `Bearer ${WARMUP_TOKEN}` } });
    await warm.arrayBuffer();
    if (warm.status !== 200) throw new Error(`Aufwärmen fehlgeschlagen: ${warm.status}`);
  }
  for (let attempt = 1; ; attempt++) {
    try {
      await launch();
      break;
    } catch (err) {
      child?.kill();
      if (attempt >= 4) throw err;
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
  }

  // who: 'alice' usw., ein rohes Token oder null
  async function req(who, method, route, body, { headers = {}, raw, signal } = {}) {
    const token = who === null ? null : USERS[who]?.token || who;
    const res = await fetch(base + route, {
      method,
      headers: { Connection: 'close', ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(body !== undefined || raw ? { 'Content-Type': 'application/json' } : {}), ...headers },
      body: raw ?? (body === undefined ? undefined : JSON.stringify(body)),
      signal,
    }).catch(async (err) => {
      if (err?.name === 'AbortError') throw err;
      await new Promise((resolve) => setTimeout(resolve, 400));
      throw new Error(`${err.message} (${err.cause?.code}), Dienst beendet: ${child.exitCode ?? child.signalCode}, Log: ${logs.join('')}`);
    });
    const text = await res.text();
    let data;
    try {
      data = text ? JSON.parse(text) : null;
    } catch {
      data = text;
    }
    return { status: res.status, body: data, headers: res.headers };
  }
  const api = {
    base,
    port,
    dir: dataDir,
    logs,
    req,
    get: (who, route, opts) => req(who, 'GET', route, undefined, opts),
    post: (who, route, body, opts) => req(who, 'POST', route, body ?? {}, opts),
    put: (who, route, body, opts) => req(who, 'PUT', route, body ?? {}, opts),
    del: (who, route, opts) => req(who, 'DELETE', route, undefined, opts),
    stop: () =>
      new Promise((resolve) => {
        if (child.exitCode !== null || child.signalCode !== null) return resolve();
        child.once('exit', resolve);
        child.kill();
      }),
    file: (name) => path.join(dataDir, name),
    readJson: (name) => JSON.parse(fs.readFileSync(path.join(dataDir, name), 'utf8')),
  };
  return api;
}

// Gibt einen Dienst samt Ordner wieder frei
export async function dispose(service) {
  await service.stop();
  fs.rmSync(service.dir, { recursive: true, force: true });
}

// Beide in ein bestimmtes Verhältnis bringen: a und b sind bestätigte Freunde
export async function befriend(service, a, b) {
  const sent = await service.post(a, '/v1/friends/requests', { userId: USERS[b].id });
  if (sent.status !== 200) throw new Error(`Anfrage fehlgeschlagen: ${sent.status} ${JSON.stringify(sent.body)}`);
  const accepted = await service.post(b, `/v1/friends/requests/${USERS[a].id}/accept`);
  if (accepted.status !== 200) throw new Error(`Annahme fehlgeschlagen: ${accepted.status}`);
}

// Wartet auf einen Zustand statt fester Pause (ohne Ablauf wirft es, damit der Test nicht ins Leere läuft)
export async function waitFor(check, what = 'Zustand', ms = 10000) {
  const end = Date.now() + ms;
  while (!check()) {
    if (Date.now() > end) throw new Error(`Zeitüberschreitung beim Warten auf: ${what}`);
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}

export const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// Der Test schlägt fehl, wenn jemand Sessions/Playing* aufgerufen hat
export function assertNoPlayback(mock, assert) {
  assert.deepEqual(mock.state.forbidden, [], 'Sessions/Playing* darf nie aufgerufen werden');
}
