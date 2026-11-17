import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { RANGES, createStats } from './stats.js';
import { createSweep } from './sweep.js';
import { createDevices } from './devices.js';

// Der Vergleichsdienst der Musikapp. Jellyfin gibt die Hördaten nur an Admin-Konten heraus; dieser Dienst
// fragt deshalb mit einem API-Schlüssel und reicht nur fertige Auswertungen weiter. Wer fragt, weist sich
// mit seinem eigenen Jellyfin-Zugang aus – ohne gültiges Konto auf diesem Server gibt es keine Antwort.
// Einrichtung: siehe README.md in diesem Ordner.

const JELLYFIN = String(process.env.JELLYFIN_URL || '').replace(/\/+$/, '');
const API_KEY = process.env.JELLYFIN_API_KEY || '';
const PORT = Number(process.env.PORT) || 4320;
const DATA_DIR = path.resolve(process.env.DATA_DIR || 'data');
const PREFIX = '/musikapp-social';
// Freiwillig: Lidarr für alle Konten. Dann fragt jede App hierüber an, ohne Adresse und Schlüssel zu kennen.
const LIDARR = String(process.env.LIDARR_URL || '').replace(/\/+$/, '');
const LIDARR_KEY = process.env.LIDARR_API_KEY || '';
const lidarrOn = URL.canParse(LIDARR) && /^[0-9a-f]{32}$/i.test(LIDARR_KEY);

if (!URL.canParse(JELLYFIN) || !/^[0-9a-f]{32}$/i.test(API_KEY)) {
  console.error('JELLYFIN_URL und JELLYFIN_API_KEY müssen gesetzt sein (siehe README.md).');
  process.exit(1);
}

const stats = createStats((pathname, init = {}) =>
  fetch(JELLYFIN + pathname, { ...init, headers: { ...init.headers, Authorization: `MediaBrowser Token="${API_KEY}"` }, signal: AbortSignal.timeout(20000) })
);

async function lidarr(pathAndQuery, { method = 'GET', body, timeout = 30000 } = {}) {
  const response = await fetch(`${LIDARR}/api/v1/${pathAndQuery}`, {
    method,
    headers: { 'X-Api-Key': LIDARR_KEY, ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(timeout),
  });
  const text = await response.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    // Lidarr antwortet bei manchen Fehlern mit Text statt JSON
  }
  if (!response.ok) {
    // Lidarr erklärt Ablehnungen selbst – diese Erklärung geht bis zur App durch
    const reason = Array.isArray(data) ? data.map((e) => e.errorMessage).filter(Boolean).join(' ') : data?.message;
    throw Object.assign(new Error(reason || `Lidarr meldet Fehler ${response.status}.`), { status: response.status });
  }
  return data;
}

// Nur was die App zum Suchen und Anfragen braucht; Löschen und Einstellungen bleiben beim Dienst
const LIDARR_ROUTES = [
  ['GET', /^(search|rootfolder|qualityprofile|metadataprofile|artist|album|album\/lookup|artist\/lookup|queue)$/],
  ['PUT', /^album\/monitor$/],
  ['POST', /^(album|artist|command)$/],
];

if (lidarrOn) {
  const sweep = createSweep(lidarr);
  setInterval(sweep, 10 * 60 * 1000);
}

// Was auf welchem Gerät eines Kontos läuft, und Befehle dorthin (siehe devices.js)
const devices = createDevices();

// Wer seine Hördaten nicht teilt, steht hier
const file = path.join(DATA_DIR, 'sharing.json');
let hidden = new Set();
try {
  hidden = new Set(JSON.parse(fs.readFileSync(file, 'utf8')).hidden);
} catch (err) {
  if (err.code !== 'ENOENT') throw new Error(`${file} ist beschädigt: ${err.message}`);
}
function saveHidden() {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.writeFileSync(`${file}.tmp`, JSON.stringify({ hidden: [...hidden] }));
  fs.renameSync(`${file}.tmp`, file);
}

// Last.fm je Jellyfin-Konto (Benutzername und API-Schlüssel), damit jedes Gerät mit demselben Konto die
// Hörstatistik von Last.fm hat. Jedes Konto sieht nur seinen eigenen Eintrag.
const lastfmFile = path.join(DATA_DIR, 'lastfm.json');
let lastfmAccounts = {};
try {
  lastfmAccounts = JSON.parse(fs.readFileSync(lastfmFile, 'utf8'));
} catch (err) {
  if (err.code !== 'ENOENT') throw new Error(`${lastfmFile} ist beschädigt: ${err.message}`);
}
function saveLastfm() {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.writeFileSync(`${lastfmFile}.tmp`, JSON.stringify(lastfmAccounts), { mode: 0o600 });
  fs.renameSync(`${lastfmFile}.tmp`, lastfmFile);
}

// Jellyfin sagt, wem ein Zugang gehört. Die Antwort gilt ein paar Minuten, eine Ablehnung kurz.
const sessions = new Map();
async function whoIs(token) {
  if (!/^[0-9a-f]{32}$/i.test(token)) return null;
  const key = crypto.createHash('sha256').update(token).digest('hex');
  const hit = sessions.get(key);
  if (hit && Date.now() < hit.until) return hit.userId;
  if (sessions.size > 2000) sessions.clear();
  const upstream = await fetch(`${JELLYFIN}/Users/Me`, { headers: { Authorization: `MediaBrowser Token="${token}"` }, signal: AbortSignal.timeout(10000) });
  if (upstream.status >= 500) throw new Error(`Jellyfin meldet Fehler ${upstream.status}.`);
  const userId = upstream.ok ? (await upstream.json()).Id : null;
  sessions.set(key, { userId, until: Date.now() + (userId ? 5 * 60 * 1000 : 30 * 1000) });
  return userId;
}

function readJson(req, limit = 10000) {
  return new Promise((resolve) => {
    let text = '';
    req.on('data', (chunk) => {
      text += chunk;
      if (text.length > limit) req.destroy();
    });
    req.on('end', () => {
      try {
        resolve(JSON.parse(text));
      } catch {
        resolve(null);
      }
    });
    req.on('error', () => resolve(null));
  });
}

const server = http.createServer(async (req, res) => {
  const send = (status, body) => {
    res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
    res.end(JSON.stringify(body));
  };
  try {
    const url = new URL(req.url, 'http://localhost');
    // Hinter einem Reverse Proxy kommt der Pfad mit oder ohne Vorsilbe an
    const route = `${req.method} ${url.pathname.startsWith(PREFIX) ? url.pathname.slice(PREFIX.length) : url.pathname}`;
    if (route === 'GET /health') return send(200, { service: 'musikapp-social', version: 5, lidarr: lidarrOn, lastfm: true, devices: true, handoff: true });

    const userId = await whoIs((req.headers.authorization || '').replace(/^Bearer /, ''));
    if (!userId) return send(401, { error: 'Jellyfin kennt diesen Zugang nicht.' });
    const range = Object.hasOwn(RANGES, url.searchParams.get('range')) ? url.searchParams.get('range') : '30';

    if (route === 'GET /stats') return send(200, await stats.own(userId, range));
    if (route === 'GET /compare') return send(200, { ...(await stats.compare(userId, range, hidden)), sharing: !hidden.has(userId) });
    if (route === 'GET /lidarr') return lidarrOn ? send(200, { configured: true }) : send(404, { error: 'Lidarr ist am Server nicht eingetragen.' });
    if (route.startsWith(`${req.method} /lidarr/`)) {
      if (!lidarrOn) return send(404, { error: 'Lidarr ist am Server nicht eingetragen.' });
      const target = route.slice(`${req.method} /lidarr/`.length);
      if (!LIDARR_ROUTES.some(([method, pattern]) => method === req.method && pattern.test(target))) return send(403, { error: 'Das darf die App bei Lidarr nicht.' });
      const body = req.method === 'GET' ? undefined : await readJson(req, 2_000_000);
      if (req.method !== 'GET' && !body) return send(400, { error: 'Ungültige Anfrage.' });
      if (target === 'command' && body.name !== 'AlbumSearch') return send(403, { error: 'Das darf die App bei Lidarr nicht.' });
      try {
        return send(200, await lidarr(target + url.search, { method: req.method, body, timeout: 120000 }));
      } catch (err) {
        if (err.status) return send(err.status >= 500 ? 502 : err.status, { error: err.message });
        return send(502, { error: err.name === 'TimeoutError' || err.cause ? 'Lidarr antwortet nicht.' : err.message });
      }
    }
    if (route === 'GET /lastfm-account') return lastfmAccounts[userId] ? send(200, lastfmAccounts[userId]) : send(404, { error: 'Für dieses Konto ist kein Last.fm eingetragen.' });
    if (route === 'PUT /lastfm-account') {
      const body = await readJson(req);
      const username = String(body?.username || '').trim();
      const apiKey = String(body?.apiKey || '').trim();
      if (!/^[A-Za-z0-9_-]{2,32}$/.test(username) || !/^[0-9a-f]{32}$/i.test(apiKey)) return send(400, { error: 'Ungültige Anfrage.' });
      lastfmAccounts[userId] = { username, apiKey };
      saveLastfm();
      return send(200, { ok: true });
    }
    if (route === 'DELETE /lastfm-account') {
      delete lastfmAccounts[userId];
      saveLastfm();
      return send(200, { ok: true });
    }
    // Geräte des eigenen Kontos: Stand melden, auf Befehle warten, auflisten, steuern
    const device = /^(GET|PUT|POST) \/devices\/([^/]+)(\/wait|\/cmd)?$/.exec(route);
    if (route === 'GET /devices') return send(200, { devices: devices.list(userId, url.searchParams.get('self')) });
    if (device) {
      const [, method, id, action] = device;
      if (!devices.validId(id)) return send(400, { error: 'Ungültige Anfrage.' });
      if (method === 'PUT' && !action) {
        return devices.report(userId, id, await readJson(req)) ? send(200, { ok: true }) : send(409, { error: 'Zu viele Geräte für dieses Konto.' });
      }
      if (method === 'GET' && action === '/wait') {
        const commands = await devices.wait(userId, id, (stop) => res.on('close', stop));
        return commands ? send(200, { commands }) : send(404, { error: 'Dieses Gerät ist nicht gemeldet.' });
      }
      if (method === 'POST' && action === '/cmd') {
        // Eine mitziehende Warteschlange mit 100 Titeln ist bis zu etwa 60 kB groß
        const sent = devices.push(userId, id, await readJson(req, 100_000));
        if (sent === null) return send(400, { error: 'Ungültige Anfrage.' });
        return sent ? send(200, { ok: true }) : send(404, { error: 'Dieses Gerät ist nicht mehr erreichbar.' });
      }
    }
    if (route === 'PUT /sharing') {
      const body = await readJson(req);
      if (typeof body?.share !== 'boolean') return send(400, { error: 'Ungültige Anfrage.' });
      if (body.share) hidden.delete(userId);
      else hidden.add(userId);
      saveHidden();
      return send(200, { sharing: body.share });
    }
    send(404, { error: 'Unbekannte Anfrage.' });
  } catch (err) {
    console.error(err.message);
    send(502, { error: err.name === 'TimeoutError' || err.cause ? 'Jellyfin ist nicht erreichbar.' : err.message });
  }
});

server.listen(PORT, () => console.log(`Vergleichsdienst läuft auf Port ${PORT} für ${JELLYFIN}${lidarrOn ? `, Lidarr für alle: ${LIDARR}` : ''}`));
