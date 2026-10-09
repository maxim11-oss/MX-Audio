import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { RANGES, createStats } from './stats.js';

// Der Vergleichsdienst der Musikapp. Jellyfin gibt die Hördaten nur an Admin-Konten heraus; dieser Dienst
// fragt deshalb mit einem API-Schlüssel und reicht nur fertige Auswertungen weiter. Wer fragt, weist sich
// mit seinem eigenen Jellyfin-Zugang aus – ohne gültiges Konto auf diesem Server gibt es keine Antwort.
// Einrichtung: siehe README.md in diesem Ordner.

const JELLYFIN = String(process.env.JELLYFIN_URL || '').replace(/\/+$/, '');
const API_KEY = process.env.JELLYFIN_API_KEY || '';
const PORT = Number(process.env.PORT) || 4320;
const DATA_DIR = path.resolve(process.env.DATA_DIR || 'data');
const PREFIX = '/musikapp-social';

if (!URL.canParse(JELLYFIN) || !/^[0-9a-f]{32}$/i.test(API_KEY)) {
  console.error('JELLYFIN_URL und JELLYFIN_API_KEY müssen gesetzt sein (siehe README.md).');
  process.exit(1);
}

const stats = createStats((pathname, init = {}) =>
  fetch(JELLYFIN + pathname, { ...init, headers: { ...init.headers, Authorization: `MediaBrowser Token="${API_KEY}"` }, signal: AbortSignal.timeout(20000) })
);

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

function readJson(req) {
  return new Promise((resolve) => {
    let text = '';
    req.on('data', (chunk) => {
      text += chunk;
      if (text.length > 10000) req.destroy();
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
    if (route === 'GET /health') return send(200, { service: 'musikapp-social', version: 1 });

    const userId = await whoIs((req.headers.authorization || '').replace(/^Bearer /, ''));
    if (!userId) return send(401, { error: 'Jellyfin kennt diesen Zugang nicht.' });
    const range = Object.hasOwn(RANGES, url.searchParams.get('range')) ? url.searchParams.get('range') : '30';

    if (route === 'GET /stats') return send(200, await stats.own(userId, range));
    if (route === 'GET /compare') return send(200, { ...(await stats.compare(userId, range, hidden)), sharing: !hidden.has(userId) });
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

server.listen(PORT, () => console.log(`Vergleichsdienst läuft auf Port ${PORT} für ${JELLYFIN}`));
