import crypto from 'node:crypto';
import http from 'node:http';
import os from 'node:os';

// Fernbedienung vom Handy: ein eigener kleiner Server im Heimnetz, getrennt vom eingebauten Server der App
// (der nur das eigene Fenster bedient). Alles darunter verlangt den geheimen Schlüssel im Link; wer ihn
// nicht hat, bekommt nichts zu sehen. Steuern lässt sich nur die Wiedergabe.
//   getState: liefert, was läuft (siehe window.musikapp.state in player.jsx)
//   command:  führt einen Befehl der Wiedergabe aus
//   cover:    Adresse eines Covers im eingebauten Server, oder null
//   coverHeaders: Kopfzeilen für diesen Abruf (das Sitzungs-Token des eingebauten Servers)
const PORT = 4311;
const COMMANDS = new Set(['toggle', 'next', 'previous', 'setVolume', 'seek']);

// Die Adresse des Rechners im Heimnetz, private Bereiche zuerst
export function lanAddress() {
  const found = Object.values(os.networkInterfaces())
    .flat()
    .filter((net) => net && net.family === 'IPv4' && !net.internal)
    .map((net) => net.address);
  return found.find((ip) => /^(192\.168|10\.|172\.(1[6-9]|2\d|3[01])\.)/.test(ip)) || found[0] || null;
}

const same = (a, b) => {
  const left = Buffer.from(String(a));
  const right = Buffer.from(String(b));
  return left.length === right.length && crypto.timingSafeEqual(left, right);
};

export function createRemote({ getState, command, cover, coverHeaders }) {
  let server = null;
  let token = null;
  let port = null;

  const handle = async (req, res) => {
    const url = new URL(req.url, 'http://remote');
    const [, root, key, action, id] = url.pathname.split('/');
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    if (root !== 'r' || !token || !same(key, token)) {
      res.statusCode = 404;
      return res.end('Nicht gefunden.');
    }
    if (!action) {
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      res.setHeader('Content-Security-Policy', "default-src 'none'; img-src 'self' https://i.scdn.co; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'self'");
      return res.end(PAGE);
    }
    if (action === 'state' && req.method === 'GET') {
      const state = (await getState()) || { track: null };
      if (state.track) state.track.cover = state.track.imageId ? (state.track.imageId.startsWith('https://') ? state.track.imageId : `cover/${state.track.imageId}`) : null;
      res.setHeader('Content-Type', 'application/json');
      return res.end(JSON.stringify(state));
    }
    if (action === 'cmd' && req.method === 'POST') {
      let body = '';
      for await (const chunk of req) {
        body += chunk;
        if (body.length > 2000) {
          // Zu groß: nicht weiterlesen, die Verbindung schließen
          res.statusCode = 413;
          res.setHeader('Connection', 'close');
          return res.end('{}');
        }
      }
      let wanted = null;
      try {
        wanted = JSON.parse(body);
      } catch {
        // bleibt null
      }
      if (!wanted || !COMMANDS.has(wanted.name) || (wanted.arg !== undefined && !Number.isFinite(wanted.arg))) {
        res.statusCode = 400;
        return res.end('{}');
      }
      await command(wanted.name, wanted.arg ?? null);
      res.setHeader('Content-Type', 'application/json');
      return res.end('{"ok":true}');
    }
    if (action === 'cover' && /^[0-9a-f]{32}$/.test(id || '')) {
      const upstream = await fetch(cover(id), { headers: coverHeaders?.(), signal: AbortSignal.timeout(8000) }).catch(() => null);
      if (!upstream?.ok) {
        res.statusCode = 404;
        return res.end();
      }
      res.setHeader('Content-Type', upstream.headers.get('content-type') || 'image/jpeg');
      return res.end(Buffer.from(await upstream.arrayBuffer()));
    }
    res.statusCode = 404;
    res.end();
  };

  return {
    // Startet mit dem geheimen Schlüssel oder hält an (key null); der Port bleibt möglichst immer derselbe,
    // damit der einmal gescannte Link gültig bleibt
    async set(key) {
      token = key;
      if (!key) {
        server?.close();
        server = null;
        port = null;
        return;
      }
      if (server) return;
      server = http.createServer((req, res) => handle(req, res).catch(() => {
        res.statusCode = 500;
        res.end();
      }));
      port = await new Promise((resolve) => {
        server.once('error', () => server.listen(0, '0.0.0.0', () => resolve(server.address().port)));
        server.listen(PORT, '0.0.0.0', () => resolve(server.address().port));
      });
    },
    link: () => {
      const ip = lanAddress();
      return token && port && ip ? `http://${ip}:${port}/r/${token}` : null;
    },
  };
}

const icon = (path, size = 28) => `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">${path}</svg>`;
const ICONS = {
  previous: icon('<path d="M19 5.5v13a1 1 0 01-1.6.8L9 12.8a1 1 0 010-1.6l8.4-6.5a1 1 0 011.6.8z"/><rect x="4.7" y="4.5" width="2.8" height="15" rx="1"/>'),
  next: icon('<path d="M5 5.5v13a1 1 0 001.6.8l8.4-6.5a1 1 0 000-1.6L6.6 4.7A1 1 0 005 5.5z"/><rect x="16.5" y="4.5" width="2.8" height="15" rx="1"/>'),
  play: icon('<path d="M7 4.5v15a1 1 0 001.5.9l12.5-7.5a1 1 0 000-1.8L8.5 3.6A1 1 0 007 4.5z"/>', 34),
  pause: icon('<rect x="5.5" y="4" width="4.5" height="16" rx="1.2"/><rect x="14" y="4" width="4.5" height="16" rx="1.2"/>', 34),
};

// Die Seite fürs Handy: zeigt, was läuft, und schickt Befehle. Fragt jede Sekunde nach dem Stand.
const PAGE = `<!doctype html>
<html lang="de">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="theme-color" content="#13100e">
<title>MX Audio</title>
<style>
  :root { color-scheme: dark; --bg: #13100e; --panel: #221d19; --ink: #f3ebde; --dim: #a89c8c; --accent: #f2a33a; }
  * { box-sizing: border-box; }
  body { margin: 0; min-height: 100dvh; background: var(--bg); color: var(--ink); font: 16px/1.4 system-ui, sans-serif;
    display: grid; place-items: center; padding: max(1.25rem, env(safe-area-inset-top)) 1.25rem max(1.25rem, env(safe-area-inset-bottom)); }
  main { width: min(100%, 26rem); display: grid; gap: 1.25rem; }
  .cover { width: 100%; aspect-ratio: 1; border-radius: 14px; background: var(--panel); overflow: hidden; }
  .cover img { width: 100%; height: 100%; object-fit: cover; display: block; }
  h1 { margin: 0; font-size: 1.35rem; line-height: 1.25; overflow-wrap: anywhere; }
  p { margin: 0.2rem 0 0; color: var(--dim); }
  .bar { height: 6px; border-radius: 3px; background: var(--panel); overflow: hidden; }
  .bar i { display: block; height: 100%; width: 0; background: var(--accent); }
  .times { display: flex; justify-content: space-between; color: var(--dim); font: 0.8rem ui-monospace, monospace; margin-top: 0.4rem; }
  .buttons { display: flex; justify-content: center; align-items: center; gap: 2rem; }
  button { border: 0; background: none; color: var(--ink); padding: 0.6rem; border-radius: 50%; display: grid; place-items: center; touch-action: manipulation; }
  button:active { background: var(--panel); }
  #play { width: 76px; height: 76px; background: var(--accent); color: var(--bg); }
  label { display: grid; gap: 0.5rem; color: var(--dim); font-size: 0.9rem; }
  input[type=range] { width: 100%; accent-color: var(--accent); }
  .empty { text-align: center; color: var(--dim); }
</style>
</head>
<body>
<main>
  <div class="cover" id="art"></div>
  <div><h1 id="title">Verbinde …</h1><p id="artist"></p></div>
  <div><div class="bar"><i id="fill"></i></div><div class="times"><span id="at">0:00</span><span id="length">0:00</span></div></div>
  <div class="buttons">
    <button id="previous" aria-label="Zurück">${ICONS.previous}</button>
    <button id="play" aria-label="Wiedergabe oder Pause"><span id="show-play">${ICONS.play}</span><span id="show-pause" hidden>${ICONS.pause}</span></button>
    <button id="next" aria-label="Weiter">${ICONS.next}</button>
  </div>
  <label>Lautstärke <input id="volume" type="range" min="0" max="1" step="0.02"></label>
</main>
<script>
  const $ = (id) => document.getElementById(id);
  // Der Link endet ohne Schrägstrich; alle Anfragen gehen an Adressen unterhalb davon
  const base = location.pathname.endsWith('/') ? location.pathname : location.pathname + '/';
  const clock = (s) => { s = Math.max(0, Math.floor(s || 0)); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };
  let sliding = false;
  const send = (name, arg) => fetch(base + 'cmd', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name, arg }) }).then(load).catch(() => {});
  $('previous').onclick = () => send('previous');
  $('next').onclick = () => send('next');
  $('play').onclick = () => send('toggle');
  $('volume').oninput = (e) => { sliding = true; send('setVolume', Number(e.target.value)); };
  $('volume').onchange = () => { sliding = false; };
  async function load() {
    try {
      const state = await fetch(base + 'state').then((r) => r.json());
      const track = state.track;
      $('title').textContent = track ? track.name : 'Gerade läuft nichts';
      $('artist').textContent = track ? track.artist : 'Starte Musik am PC, dann lässt sie sich hier steuern.';
      const art = track?.cover && (track.cover.startsWith('https://') ? track.cover : base + track.cover);
      // Das Bild entsteht erst, wenn es ein Cover gibt; bis dahin bleibt die leere Fläche stehen
      const shown = $('art').querySelector('img');
      if (!art) shown?.remove();
      else if (shown?.dataset.src !== art) {
        const image = new Image();
        image.alt = '';
        image.src = art;
        image.dataset.src = art;
        $('art').replaceChildren(image);
      }
      $('show-play').hidden = Boolean(state.playing);
      $('show-pause').hidden = !state.playing;
      $('fill').style.width = state.duration ? (state.position / state.duration) * 100 + '%' : '0';
      $('at').textContent = clock(state.position);
      $('length').textContent = clock(state.duration);
      if (!sliding) $('volume').value = state.volume ?? 0;
    } catch {
      $('title').textContent = 'Keine Verbindung';
      $('artist').textContent = 'Läuft MX Audio am PC, und ist das Handy im selben WLAN?';
    }
  }
  load();
  setInterval(load, 1000);
</script>
</body>
</html>`;
