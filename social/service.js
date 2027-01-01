import crypto from 'node:crypto';
import http from 'node:http';
import path from 'node:path';
import { RANGES, createStats } from './stats.js';
import { createSweep } from './sweep.js';
import { createLidarrRule } from './lidarrRule.js';
import { createDevices } from './devices.js';
import { createJam } from './jam.js';
import { createStore, fail, notFound, norm } from './store.js';
import { LIMITS, MAX_BODY, SERVER_TIMEOUTS, clientIp, createLimits, dropBody, hardenServer, limitConnections, watchRequest } from './limits.js';
import { createDirectory, createFriends } from './friends.js';
import { createChat } from './chat.js';
import { createShares } from './shares.js';
import { createTaste } from './taste.js';
import { createUploads } from './upload.js';
import { MAX_WISHLIST_BODY, createWishlists } from './wishlists.js';
import { createRequestRoutes } from './requestBook.js';
import { createLinks } from './links.js';
import { createLinkPages, isLinkPath } from './linkPage.js';

// Der Vergleichsdienst von MX Audio. Jellyfin gibt die Hördaten nur an Admin-Konten heraus; dieser Dienst
// fragt deshalb mit einem API-Schlüssel und reicht nur fertige Auswertungen weiter. Wer fragt, weist sich
// mit seinem eigenen Jellyfin-Zugang aus – ohne gültiges Konto auf diesem Server gibt es keine Antwort.
// Seit Version 6 kommen Freunde, Chat, Profil und Playlist-Freigaben dazu (alles unter /v1).
// Einrichtung: siehe README.md in diesem Ordner.

const JELLYFIN = String(process.env.JELLYFIN_URL || '').replace(/\/+$/, '');
const API_KEY = process.env.JELLYFIN_API_KEY || '';
const PORT = Number(process.env.PORT) || 4320;
const DATA_DIR = path.resolve(process.env.DATA_DIR || 'data');
const PREFIX = '/musikapp-social';
// Herkünfte der App-WebView (Capacitor auf Android und iOS), denen der Dienst Antworten per CORS freigibt
const APP_ORIGINS = new Set(['http://localhost', 'https://localhost', 'capacitor://localhost']);
// Freiwillig: Lidarr für alle Konten. Dann fragt jede App hierüber an, ohne Adresse und Schlüssel zu kennen.
const LIDARR = String(process.env.LIDARR_URL || '').replace(/\/+$/, '');
const LIDARR_KEY = process.env.LIDARR_API_KEY || '';
const lidarrOn = URL.canParse(LIDARR) && /^[0-9a-f]{32}$/i.test(LIDARR_KEY);
// Hinter dem Reverse Proxy: nur dessen Adresse darf X-Forwarded-For setzen, sonst zählt die direkte Gegenstelle
const TRUSTED_PROXY = String(process.env.TRUSTED_PROXY || '').trim().replace(/^::ffff:/, '');
// Wie lange eine wartende Chat-Anfrage offen bleibt, wie oft nicht entzogene Freigaben neu versucht werden und
// wie viele falsche Anmeldungen eine Adresse hat (die Standardwerte sind die richtigen, die Einstellungen gibt es für Tests)
const WAIT_MS = Number(process.env.WAIT_MS) || 25000;
const REVOKE_RETRY_MS = Number(process.env.REVOKE_RETRY_MS) || 60 * 60 * 1000;
const LOGIN_FAIL_MAX = Number(process.env.LOGIN_FAIL_MAX) || 20;
// Abgelehnte Zugänge je Adresse und 10 Minuten, bevor weitere unbestätigte Zugänge dieser Adresse warten müssen
const UNKNOWN_TOKEN_MAX = Number(process.env.UNKNOWN_TOKEN_MAX) || 60;
// Zeitlimits (Millisekunden): ganze Anfrage bei allen Routen außer dem Upload, ganzer Upload, Stillstand beim Upload,
// Frist zum Lesen des Rests nach einer frühen Antwort. Verbindungen je Adresse (Wartende zählen mit).
const REQUEST_MS = Number(process.env.REQUEST_TIMEOUT_MS) || SERVER_TIMEOUTS.quickRequest;
const UPLOAD_MS = Number(process.env.UPLOAD_TIMEOUT_MS) || SERVER_TIMEOUTS.requestTimeout;
const IDLE_MS = Number(process.env.UPLOAD_IDLE_MS) || SERVER_TIMEOUTS.idle;
const REJECT_GRACE_MS = Number(process.env.REJECT_GRACE_MS) || 2000;
const MAX_CONN_PER_IP = Number(process.env.MAX_CONN_PER_IP) || SERVER_TIMEOUTS.perIp;
let warnedProxy = false;

if (!URL.canParse(JELLYFIN) || !/^[0-9a-f]{32}$/i.test(API_KEY)) {
  console.error('JELLYFIN_URL und JELLYFIN_API_KEY müssen gesetzt sein (siehe README.md).');
  process.exit(1);
}

// Abbruch nach ms Millisekunden, mit einem gewöhnlichen Zeitgeber (AbortSignal.timeout hat unter Windows mit Node 24 den
// Dienstprozess gelegentlich nativ abstürzen lassen). Der Name des Fehlers bleibt TimeoutError.
function timeoutSignal(ms) {
  const controller = new AbortController();
  setTimeout(() => controller.abort(new DOMException('Zeitüberschreitung', 'TimeoutError')), ms).unref();
  return controller.signal;
}

// Jellyfin fragen: admin mit dem API-Schlüssel des Dienstes, user mit dem Zugang des fragenden Kontos
const jellyfin = {
  admin: (pathname, init = {}) =>
    fetch(JELLYFIN + pathname, { ...init, headers: { ...init.headers, Authorization: `MediaBrowser Token="${API_KEY}"` }, signal: timeoutSignal(20000) }),
  user: (token, pathname, init = {}) =>
    fetch(JELLYFIN + pathname, { ...init, headers: { ...init.headers, Authorization: `MediaBrowser Token="${token}"` }, signal: timeoutSignal(15000) }),
};
// Die Titellängen liegen auf der Platte: Nach einem Neustart müssen nicht alle je gehörten Titel neu geholt werden
const stats = createStats(jellyfin.admin, { lengthsFile: path.join(DATA_DIR, 'lengths.json'), namesFor: (viewer) => friends.namesFor(viewer) });

async function lidarr(pathAndQuery, { method = 'GET', body, timeout = 30000 } = {}) {
  const response = await fetch(`${LIDARR}/api/v1/${pathAndQuery}`, {
    method,
    headers: { 'X-Api-Key': LIDARR_KEY, ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
    signal: timeoutSignal(timeout),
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
const lidarrRule = createLidarrRule(lidarr);

if (lidarrOn) {
  const sweep = createSweep(lidarr);
  setInterval(sweep, 10 * 60 * 1000);
}

// Was auf welchem Gerät eines Kontos läuft, und Befehle dorthin (siehe devices.js)
const devices = createDevices();

// Alle Dateien des Dienstes: atomar geschrieben, mit täglicher Kopie. Eine beschädigte Datei hält den Dienst nicht mehr
// vom Starten ab (siehe store.js).
const store = createStore(DATA_DIR, { refresh: Number(process.env.BACKUP_REFRESH_MS) || undefined, saveDelay: process.env.SAVE_DELAY_MS === undefined ? undefined : Number(process.env.SAVE_DELAY_MS) });

// Wer seine Hördaten nicht teilt, steht hier. Ohne lesbaren Stand startet der Dienst nicht: Leer anzufangen hieße,
// die Hördaten aller wieder zu zeigen.
const sharing = store.open('sharing', { strict: true });
const hidden = new Set(sharing.data.hidden);
function saveHidden() {
  sharing.data.hidden = [...hidden];
  sharing.save();
}

// Last.fm je Jellyfin-Konto (Benutzername und API-Schlüssel), damit jedes Gerät mit demselben Konto die
// Hörstatistik von Last.fm hat. Jedes Konto sieht nur seinen eigenen Eintrag.
const { data: lastfmAccounts, save: saveLastfm } = store.open('lastfm', { copies: false });

// Angeheftete Alben, Playlists und Künstler je Jellyfin-Konto (wie bei Spotify), damit die Bibliothek auf jedem
// Gerät mit demselben Konto gleich aussieht. Der Dienst hält nur die fertige Liste samt Zeitstempel; wer zuletzt
// schreibt, gilt. Jedes Konto sieht nur seine eigene.
const PIN_TYPES = new Set(['album', 'playlist', 'artist', 'favorites', 'downloads']);
const PIN_LIMIT = 500;
const { data: pinAccounts, save: savePins } = store.open('pins');
// Bringt die Liste eines Geräts in Form; null, wenn sie keine Liste ist
function cleanPins(list) {
  if (!Array.isArray(list) || list.length > PIN_LIMIT) return null;
  const text = (value, max) => String(value ?? '').slice(0, max);
  const seen = new Set();
  const clean = [];
  for (const entry of list) {
    // Ein unbrauchbarer Eintrag fällt weg, damit er nicht den Abgleich der ganzen Liste sperrt
    if (!entry || typeof entry !== 'object' || !PIN_TYPES.has(entry.type) || typeof entry.id !== 'string' || !/^[\w-]{1,64}$/.test(entry.id) || seen.has(entry.id)) continue;
    seen.add(entry.id);
    clean.push({ type: entry.type, id: entry.id, name: text(entry.name, 200), imageId: typeof entry.imageId === 'string' && /^[\w-]{1,64}$/.test(entry.imageId) ? entry.imageId : null, sub: text(entry.sub, 200) });
  }
  return clean;
}

// Die Bibliothek je Jellyfin-Konto (nur, was man selbst hinzugefügt hat): { items: [{ type, id, addedAt }] }.
// Gleiche Bauart wie die Pins: fertige Liste samt Zeitstempel, wer zuletzt schreibt, gilt, jedes Konto sieht nur seine.
const LIB_TYPES = new Set(['album', 'playlist', 'artist', 'folder']);
// Playlist-Ordner (web/src/libraryFolders.js): Ordner tragen einen Namen, Playlists die Kennung ihres Ordners
const FOLDER_ID = /^folder-[0-9a-z]{6,24}$/;
const LIB_LIMIT = 5000;
const { data: libraryAccounts, save: saveLibrary } = store.open('library');
// Live-Abgleich: Jedes Gerät hält GET /sync/wait offen und nennt die Stände von Pins und Bibliothek, die es kennt.
// Weicht ein Stand ab oder schreibt ein anderes Gerät, antwortet der Dienst sofort, sonst nach SYNC_WAIT_MS.
const SYNC_WAIT_MS = 25000;
const SYNC_WAITERS_PER_USER = 20;
const syncWaiters = new Map(); // userId -> Set(fertig)
const syncStamps = (userId) => ({ pins: pinAccounts[userId]?.updatedAt ?? 0, library: libraryAccounts[userId]?.updatedAt ?? 0 });
function notifySync(userId) {
  for (const done of [...(syncWaiters.get(userId) || [])]) done();
}
function waitSync(userId, known, onClose) {
  const differs = () => {
    const now = syncStamps(userId);
    return now.pins !== known.pins || now.library !== known.library;
  };
  if (differs()) return Promise.resolve(true);
  const waiters = syncWaiters.get(userId) ?? new Set();
  // Zu viele offene Wartende eines Kontos: den ältesten freigeben statt unbegrenzt zu sammeln
  if (waiters.size >= SYNC_WAITERS_PER_USER) waiters.values().next().value();
  syncWaiters.set(userId, waiters);
  return new Promise((resolve) => {
    const done = () => {
      clearTimeout(timer);
      waiters.delete(done);
      if (!waiters.size && syncWaiters.get(userId) === waiters) syncWaiters.delete(userId);
      resolve(differs());
    };
    const timer = setTimeout(done, SYNC_WAIT_MS);
    waiters.add(done);
    onClose(done);
  });
}

function cleanLibrary(items) {
  if (!Array.isArray(items) || items.length > LIB_LIMIT) return null;
  const seen = new Set();
  const clean = [];
  for (const entry of items) {
    if (!entry || typeof entry !== 'object' || !LIB_TYPES.has(entry.type) || typeof entry.id !== 'string' || !/^[\w-]{1,64}$/.test(entry.id) || seen.has(entry.id)) continue;
    const name = entry.type === 'folder' && typeof entry.name === 'string' ? entry.name.replace(/\s+/g, ' ').trim().slice(0, 100) : '';
    if (entry.type === 'folder' && (!FOLDER_ID.test(entry.id) || !name)) continue;
    seen.add(entry.id);
    const out = { type: entry.type, id: entry.id, addedAt: Number.isFinite(entry.addedAt) ? Math.max(0, Math.floor(entry.addedAt)) : 0 };
    if (name) out.name = name;
    if (entry.type === 'playlist' && typeof entry.folder === 'string' && FOLDER_ID.test(entry.folder)) out.folder = entry.folder;
    clean.push(out);
  }
  return clean;
}

// Jellyfin sagt, wem ein Zugang gehört. Die Antwort gilt ein paar Minuten, eine Ablehnung kurz.
// Ergebnis: { id, name } oder null (unbekannt oder Konto deaktiviert)
const sessions = new Map();
// Abgelehnte Zugänge für sich, damit viele erfundene Tokens die gültigen Sitzungen nicht aus dem Zwischenspeicher drängen
const rejected = new Map();
const TOKEN = /^[0-9a-f]{32}$/i;
const tokenKeyOf = (token) => crypto.createHash('sha256').update(token).digest('hex');
// Zugänge, die Jellyfin schon einmal bestätigt hat (24 Stunden): Sie werden nie gesperrt
const knownGood = new Map(); // Hash → Zeitpunkt
const KNOWN_GOOD_MS = 24 * 60 * 60 * 1000;
// Ob Jellyfin diesen Zugang gerade frisch bestätigt im Zwischenspeicher hat (dann kostet er keine Jellyfin-Anfrage)
const isCached = (key) => {
  const hit = sessions.get(key);
  return Boolean(hit && Date.now() < hit.until);
};
const isKnownGood = (key) => {
  const at = knownGood.get(key);
  if (at === undefined) return false;
  if (Date.now() - at < KNOWN_GOOD_MS) return true;
  knownGood.delete(key);
  return false;
};
// Eine volle Map nicht ganz leeren (das würde auch gültige Einträge treffen): erst Abgelaufenes, dann die ältesten
function evict(map, max, expired) {
  if (map.size <= max) return;
  for (const [key, entry] of map) if (expired(entry)) map.delete(key);
  for (const key of map.keys()) {
    if (map.size <= max * 0.75) break;
    map.delete(key);
  }
}
// Antwortet Jellyfin gerade nicht oder mit 5xx, gilt eine bestätigte Sitzung noch so lange weiter: Chat, Pins und
// Connect brauchen Jellyfin sonst nicht und fielen mit aus. Eine Ablehnung (401) beendet sie sofort.
const SESSION_MS = Number(process.env.SESSION_MS) || 5 * 60 * 1000;
const SESSION_GRACE_MS = 15 * 60 * 1000;
const SESSION_RETRY_MS = 15 * 1000; // so lange fragt danach niemand erneut, sonst hinge jede Anfrage im Zeitlimit
const asking = new Map(); // Hash → laufende Nachfrage (mehrere Anfragen eines Geräts teilen sie sich)
function whoIs(token) {
  if (!TOKEN.test(token)) return null;
  const key = tokenKeyOf(token);
  const hit = sessions.get(key);
  if (hit && Date.now() < hit.until) return hit.me;
  const no = rejected.get(key);
  if (no && Date.now() < no) return null;
  if (!asking.has(key)) {
    asking.set(
      key,
      confirm(token, key)
        .catch((err) => {
          if (!hit || Date.now() - hit.at >= SESSION_MS + SESSION_GRACE_MS) throw err;
          hit.until = Date.now() + SESSION_RETRY_MS;
          return hit.me;
        })
        .finally(() => asking.delete(key))
    );
  }
  return asking.get(key);
}
async function confirm(token, key) {
  evict(sessions, 2000, (entry) => Date.now() - entry.at >= SESSION_MS + SESSION_GRACE_MS);
  const upstream = await jellyfin.user(token, '/Users/Me');
  if (upstream.status >= 500) throw new Error(`Jellyfin meldet Fehler ${upstream.status}.`);
  let me = null;
  if (upstream.ok) {
    const user = await upstream.json();
    if (user.Id && !user.Policy?.IsDisabled) me = { id: norm(user.Id), name: String(user.Name || '') };
  }
  if (me) sessions.set(key, { me, at: Date.now(), until: Date.now() + SESSION_MS });
  else {
    sessions.delete(key);
    rejected.set(key, Date.now() + 30 * 1000);
    evict(rejected, 2000, (until) => Date.now() >= until);
  }
  if (me) {
    knownGood.set(key, Date.now());
    evict(knownGood, 5000, (at) => Date.now() - at >= KNOWN_GOOD_MS);
  } else knownGood.delete(key);
  return me;
}

// Body lesen (JSON). Zu groß: Der Rest wird verworfen und der Aufruf scheitert mit 413 (statt die Verbindung zu kappen).
function readJson(req, limit = 10000) {
  return new Promise((resolve, reject) => {
    if (Number(req.headers['content-length']) > limit) {
      req.resume();
      return reject(fail(413, 'Die Anfrage ist zu groß.'));
    }
    // Erst am Ende in Text wandeln: Ein Umlaut kann auf zwei Pakete verteilt ankommen
    let chunks = [];
    let size = 0;
    let tooLarge = false;
    req.on('data', (chunk) => {
      if (tooLarge) return;
      chunks.push(chunk);
      size += chunk.length;
      if (size > limit) {
        tooLarge = true;
        chunks = [];
      }
    });
    req.on('end', () => {
      if (tooLarge) return reject(fail(413, 'Die Anfrage ist zu groß.'));
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      } catch {
        resolve(null);
      }
    });
    req.on('error', () => resolve(null));
  });
}

// Body für /v1: standardmäßig höchstens 10 kB. Ergebnis { body } (leer = {}), { invalid } oder { tooLarge }.
function readBody(req, max = MAX_BODY) {
  return new Promise((resolve) => {
    if (Number(req.headers['content-length']) > max) {
      req.resume();
      return resolve({ tooLarge: true });
    }
    const chunks = [];
    let size = 0;
    let done = false;
    req.on('data', (chunk) => {
      if (done) return;
      size += chunk.length;
      if (size > max) {
        done = true;
        resolve({ tooLarge: true });
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (done) return;
      done = true;
      const text = Buffer.concat(chunks).toString('utf8');
      try {
        const body = text.trim() ? JSON.parse(text) : {};
        resolve(body && typeof body === 'object' && !Array.isArray(body) ? { body } : { invalid: true });
      } catch {
        resolve({ invalid: true });
      }
    });
    req.on('error', () => {
      if (!done) resolve({ invalid: true });
      done = true;
    });
  });
}

// ── Freunde, Chat, Profil, Freigaben ──
const limits = createLimits({ loginMax: LOGIN_FAIL_MAX, unknownMax: UNKNOWN_TOKEN_MAX });
const directory = createDirectory(jellyfin.admin);
const hooks = { onEnd: async () => {}, onFriend: async () => {}, onPins: async () => {} };

// Ein Titel muss mit dem Zugang des fragenden Kontos in der Bibliothek stehen
async function lookupTrack(me, id) {
  const res = await jellyfin.user(me.token, `/Items?${new URLSearchParams({ ids: id, userId: me.id })}`);
  if (res.status >= 500) throw new Error(`Jellyfin meldet Fehler ${res.status}.`);
  if (!res.ok) return null;
  const item = (await res.json()).Items?.find((entry) => entry.Id && norm(entry.Id) === id);
  if (item?.Type !== 'Audio') return null;
  return { id, name: String(item.Name || '').slice(0, 150), artist: String(item.Artists?.[0] || item.AlbumArtist || '').slice(0, 150), albumId: item.AlbumId || null };
}

const friends = createFriends({ store, directory, hooks, enforce: limits.enforce, lookupTrack, stats, isHidden: (id) => hidden.has(id) });
const chat = createChat({ store, friends, enforce: limits.enforce, lookupTrack, holdMs: WAIT_MS });
const shares = createShares({ store, jf: jellyfin, directory, friends, enforce: limits.enforce, sweepEvery: Number(process.env.SWEEP_MS) || undefined });
// Gemeinsam hören (jam.js): nur unter Freunden, nur im Arbeitsspeicher
const jam = createJam({ friends, holdMs: WAIT_MS });
setInterval(() => jam.sweep(), 60_000).unref();
hooks.onEnd = async (me, other) => {
  chat.deleteThread(me.id, other);
  jam.unfriended(me.id, other);
  await shares.revokeBetween(me.id, other, me);
  await shares.pinsEnded(me, other).catch((err) => console.error(`Angeheftete Playlists: ${err.message}`));
};
// Angeheftete Playlists öffnen sich für Freunde (Lesezugriff, siehe shares.js); Jellyfin-Fehler bremsen nichts
hooks.onFriend = (me, other) => shares.pinsBefriended(me, other).catch((err) => console.error(`Angeheftete Playlists: ${err.message}`));
hooks.onPins = (me) => shares.syncPins(me).catch((err) => console.error(`Angeheftete Playlists: ${err.message}`));
// Freigaben, die sich nicht entziehen ließen, beim Start und dann stündlich erneut versuchen
shares.retryPending();
setInterval(() => shares.retryPending(), REVOKE_RETRY_MS).unref();

// Songs hochladen (upload.js): nur die in UPLOAD_USERS genannten Konten, nur in den Ordner UPLOAD_DIR
const uploads = createUploads({
  dir: process.env.UPLOAD_DIR,
  users: process.env.UPLOAD_USERS,
  ffprobePath: process.env.FFPROBE || undefined,
  ffmpegPath: process.env.FFMPEG || undefined,
  jellyfin: jellyfin.admin,
});

// Gedächtnis der Empfehlungen je Konto (taste.js)
const taste = createTaste({ store });

// Wunschlisten importierter Playlists (wishlists.js)
const wishlists = createWishlists({ store, jf: jellyfin });
// Wer was bei Lidarr angefragt hat und wie weit es ist (requestBook.js)
const requests = createRequestRoutes({ store, jellyfin: jellyfin.admin, lidarr: lidarrOn ? lidarr : null });

// Öffentliche Links (links.js) und ihre Seiten ohne Anmeldung (linkPage.js)
const links = createLinks({ store, jf: jellyfin, enforce: limits.enforce, prefix: PREFIX, publicUrl: process.env.PUBLIC_URL });
const serveLink = createLinkPages({ links, enforce: limits.enforce });

// Die Routen unter /v1. Jede bekommt das Konto aus whoIs() (me) und den Body; Wegen nach Muster.
const STATUS = Symbol('status');
const V1 = [
  ['GET', /^\/me$/, ({ me }) => friends.ownView(me)],
  ['PUT', /^\/me$/, ({ me, body }) => friends.updateMe(me, body)],
  ['GET', /^\/users$/, async ({ me, url }) => ({ users: await friends.search(me, url.searchParams.get('q')) })],
  ['GET', /^\/friends$/, ({ me }) => friends.list(me)],
  ['POST', /^\/friends\/requests$/, ({ me, body }) => friends.request(me, body)],
  ['POST', /^\/friends\/requests\/([^/]+)\/accept$/, ({ me }, id) => friends.accept(me, id)],
  ['POST', /^\/friends\/requests\/([^/]+)\/decline$/, ({ me }, id) => friends.decline(me, id)],
  ['DELETE', /^\/friends\/([^/]+)$/, ({ me }, id) => friends.remove(me, id)],
  ['PUT', /^\/blocks\/([^/]+)$/, ({ me }, id) => friends.block(me, id)],
  ['DELETE', /^\/blocks\/([^/]+)$/, ({ me }, id) => friends.unblock(me, id)],
  ['GET', /^\/profiles\/([^/]+)$/, ({ me }, id) => friends.profile(me, id)],
  ['GET', /^\/profiles\/([^/]+)\/recent$/, ({ me }, id) => friends.recent(me, id)],
  ['GET', /^\/profiles\/([^/]+)\/top$/, ({ me }, id) => friends.top(me, id)],
  ['GET', /^\/profiles\/([^/]+)\/common$/, ({ me }, id) => friends.common(me, id)],
  ['GET', /^\/threads$/, async ({ me }) => ({ threads: await chat.threads(me) })],
  ['GET', /^\/threads\/([^/]+)\/messages$/, ({ me, url }, id) => chat.messages(me, id, url.searchParams.get('after'), url.searchParams.get('before'), url.searchParams.get('reactions') === '1')],
  ['GET', /^\/threads\/([^/]+)\/wait$/, ({ me, url, cancelled }, id) => chat.wait(me, id, url.searchParams.get('after'), cancelled, url.searchParams.get('reactions') === '1')],
  ['POST', /^\/threads\/([^/]+)\/wrapped$/, async ({ me, body }, id) => ({ message: await chat.post(me, id, body, true) })],
  ['GET', /^\/threads\/([^/]+)\/wrapped\/(\d+)$/, ({ me }, id, message) => chat.wrapped(me, id, message)],
  ['POST', /^\/threads\/([^/]+)\/messages$/, async ({ me, body }, id) => ({ message: await chat.post(me, id, body) })],
  ['POST', /^\/threads\/([^/]+)\/read$/, ({ me }, id) => chat.read(me, id)],
  [
    'POST',
    /^\/shares$/,
    async ({ me, body }) => {
      const { share, created } = await shares.create(me, body);
      return { [STATUS]: created ? 201 : 200, share };
    },
  ],
  ['GET', /^\/shares$/, ({ me }) => shares.list(me)],
  ['DELETE', /^\/shares\/([^/]+)$/, ({ me }, id) => shares.remove(me, id)],
  ['PUT', /^\/shares\/([^/]+)$/, ({ me, body }, id) => shares.role(me, id, body)],
  ['GET', /^\/playlists\/([^/]+)\/members$/, ({ me }, id) => shares.members(me, id)],
  ['POST', /^\/playlists\/([^/]+)\/added$/, ({ me, body }, id) => shares.added(me, id, body)],
  ['GET', /^\/playlists\/([^/]+)\/entries$/, ({ me }, id) => shares.entries(me, id)],
  ['POST', /^\/playlists\/([^/]+)\/entries$/, ({ me, body }, id) => shares.noteEntries(me, id, body)],
  ['GET', /^\/links$/, ({ me }) => links.list(me)],
  [
    'POST',
    /^\/links$/,
    async ({ me, body }) => {
      const { link, created } = await links.create(me, body);
      return { [STATUS]: created ? 201 : 200, link };
    },
  ],
  ['DELETE', /^\/links\/([^/]+)$/, ({ me }, id) => links.remove(me, id)],
  ['GET', /^\/unread$/, ({ me }) => chat.unread(me)],
  // Jam: eigene und offene Jams der Freunde, starten, beitreten, verlassen (Gastgeber: beenden), wünschen, melden, warten
  ['GET', /^\/jam$/, ({ me }) => jam.overview(me)],
  ['POST', /^\/jam$/, ({ me }) => jam.start(me)],
  ['DELETE', /^\/jam$/, ({ me }) => jam.leave(me)],
  ['POST', /^\/jams\/([^/]+)\/join$/, ({ me }, id) => jam.join(me, id)],
  ['POST', /^\/jams\/([^/]+)\/queue$/, ({ me, body }, id) => jam.add(me, id, body)],
  ['PUT', /^\/jams\/([^/]+)\/now$/, ({ me, body }, id) => jam.report(me, id, body)],
  ['GET', /^\/jams\/([^/]+)\/wait$/, ({ me, url, cancelled }, id) => jam.wait(me, id, url.searchParams.get('v'), cancelled)],
];

const server = http.createServer(async (req, res) => {
  // Zeitgeber für den Rumpf; ein angemeldeter Upload bekommt weiter unten mehr Zeit
  const watch = watchRequest(req, REQUEST_MS);
  let authed = false;
  const send = (status, body, headers = {}) => {
    // Antwort vor dem ganzen Rumpf (401, 403, 413, 429 …): den Rest nur kurz weiterlesen, dann trennen. Ohne
    // Anmeldung gibt es dafür kaum Zeit, sonst hielte ein tröpfelnder Rumpf die Verbindung beliebig lange besetzt.
    dropBody(req, res, authed ? 30_000 : REJECT_GRACE_MS);
    res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', ...headers });
    res.end(JSON.stringify(body));
  };
  // Die Android-App fragt aus ihrer WebView (Herkunft http://localhost) an, nicht immer über das native HTTP von
  // Capacitor. Ohne diese Freigabe darf sie die Antworten nicht lesen und hält den Dienst für nicht vorhanden.
  // Angemeldet wird nur per Bearer-Kopfzeile, nie per Cookie; die Freigabe gilt nur für die App-Herkünfte.
  if (APP_ORIGINS.has(req.headers.origin)) {
    res.setHeader('Access-Control-Allow-Origin', req.headers.origin);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Expose-Headers', 'Retry-After');
  }
  if (req.method === 'OPTIONS') {
    if (APP_ORIGINS.has(req.headers.origin)) {
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE');
      res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type');
      res.setHeader('Access-Control-Max-Age', '86400');
    }
    res.writeHead(204);
    return res.end();
  }
  try {
    const url = new URL(req.url, 'http://localhost');
    // Hinter einem Reverse Proxy kommt der Pfad mit oder ohne Vorsilbe an
    const pathname = url.pathname.startsWith(PREFIX) ? url.pathname.slice(PREFIX.length) : url.pathname;
    const route = `${req.method} ${pathname}`;
    if (route === 'GET /health') return send(200, { service: 'musikapp-social', version: 6, lidarr: lidarrOn, lastfm: true, devices: true, handoff: true, social: true, pins: true, library: true, folders: true, jam: true, recap: true, live: true, names: true });

    // Der einzige Inhalt ohne Anmeldung. Alles darunter verlangt einen gültigen Zugang (test/social/links.test.js)
    if (isLinkPath(pathname)) return serveLink(req, res, pathname, clientIp(req, TRUSTED_PROXY));

    // Falsche Anmeldungen zählen je Adresse und Zugang (nur Zugänge in gültiger Form, die Jellyfin ablehnt). Wer
    // einen Zugang zu oft falsch benutzt, wartet; ein von Jellyfin schon bestätigter Zugang wird nie gesperrt, auch
    // nicht, wenn jemand hinter derselben Adresse (Proxy, gemeinsames Netz) viel ausprobiert.
    const ip = clientIp(req, TRUSTED_PROXY);
    if (!TRUSTED_PROXY && req.headers['x-forwarded-for'] && !warnedProxy) {
      warnedProxy = true;
      console.warn('Anfragen mit X-Forwarded-For, aber TRUSTED_PROXY ist nicht gesetzt: Alle Konten hinter dem Proxy teilen sich eine Adresse (siehe README).');
    }
    const token = (req.headers.authorization || '').replace(/^Bearer /, '');
    const tokenKey = TOKEN.test(token) ? tokenKeyOf(token) : null;
    let blocked = tokenKey && !isKnownGood(tokenKey) ? limits.loginBlocked(ip, tokenKey) : 0;
    // Immer neue Zugänge von einer Adresse: nur was Jellyfin erst fragen müsste, ein bestätigter oder frisch
    // zwischengespeicherter Zugang wartet nie
    if (!blocked && tokenKey && !isKnownGood(tokenKey) && !isCached(tokenKey)) blocked = limits.unknownBlocked(ip);
    if (blocked) return send(429, { error: 'Zu viele fehlgeschlagene Anmeldungen, bitte später erneut versuchen.' }, { 'Retry-After': String(blocked) });
    const who = await whoIs(token);
    if (!who) {
      if (tokenKey) limits.loginFailed(ip, tokenKey);
      return send(401, { error: 'Jellyfin kennt diesen Zugang nicht.' });
    }
    authed = true;
    const userId = who.id;
    // Alle Routen außer /v1 (zählt dort selbst) und den Wunschlisten haben eine Obergrenze je Konto; die Wartenden
    // (Long-Poll) nicht, sie sind dauerhaft offen und werden von ihren eigenen Grenzen gehalten.
    const waiting = route === 'GET /sync/wait' || /^GET \/devices\/[^/]+\/wait$/.test(route);
    if (!waiting && !pathname.startsWith('/v1/') && !pathname.startsWith('/wishlists/')) limits.enforce(userId, LIMITS.api);
    // Ausstehende Entzüge dieses Kontos mit seinem Zugang nachholen, im Hintergrund
    shares.sweepOwner({ id: who.id, token: (req.headers.authorization || '').replace(/^Bearer /, '') });

    if (pathname === '/upload') {
      if (req.method === 'GET') return send(200, uploads.status(who));
      if (req.method === 'POST') {
        limits.enforce(who.id, LIMITS.uploads);
        watch.extend(UPLOAD_MS, IDLE_MS);
        return send(201, await uploads.receive(who, url.searchParams.get('name'), req, { review: url.searchParams.get('review') === '1' }));
      }
    }
    const wishlist = /^\/wishlists\/([^/]+)$/.exec(pathname);
    if (wishlist && (req.method === 'GET' || req.method === 'PUT')) {
      const me = { ...who, token: (req.headers.authorization || '').replace(/^Bearer /, '') };
      limits.enforce(me.id, LIMITS.requests);
      if (req.method === 'GET') return send(200, await wishlists.read(me, wishlist[1]));
      return send(200, await wishlists.write(me, wishlist[1], await readJson(req, MAX_WISHLIST_BODY)));
    }
    // Eine wartende Datei bestätigen (mit Künstler, Album, Titel) oder verwerfen
    if (route === 'POST /upload/finish') return send(201, await uploads.finish(who, url.searchParams.get('id'), await readJson(req)));
    if (route === 'DELETE /upload/pending') return send(200, await uploads.discard(who, url.searchParams.get('id')));

    if (pathname.startsWith('/v1/')) {
      const me = { ...who, token: (req.headers.authorization || '').replace(/^Bearer /, '') };
      limits.enforce(me.id, LIMITS.requests);
      const sub = pathname.slice(3);
      const hit = V1.map(([method, pattern, handler]) => ({ method, match: pattern.exec(sub), handler })).find((entry) => entry.match && entry.method === req.method);
      if (!hit) throw notFound();
      let body = {};
      if (req.method === 'POST' || req.method === 'PUT') {
        // Karte (höchstens 180 000 Zeichen) plus der ganze Rückblick (höchstens 32 000, recap.js)
        const read = await readBody(req, sub.endsWith('/wrapped') ? 240_000 : MAX_BODY);
        if (read.tooLarge) return send(413, { error: 'Die Anfrage ist zu groß.' }, { Connection: 'close' });
        if (read.invalid) return send(400, { error: 'Ungültige Anfrage.' });
        body = read.body;
      }
      const result = await hit.handler({ me, url, body, cancelled: (stop) => res.on('close', stop) }, ...hit.match.slice(1));
      return send(result[STATUS] || 200, result);
    }

    const range = Object.hasOwn(RANGES, url.searchParams.get('range')) ? url.searchParams.get('range') : '30';
    // Wer seinen laufenden Titel nicht zeigt, hat im Vergleich kein now-Feld
    const hideNow = new Set(Object.entries(store.social.profiles).filter(([, p]) => p.showNow === false).map(([id]) => id));
    // Wer seine Top-Listen nicht zeigt, zeigt sie auch im Vergleich nicht
    const hideTop = new Set(Object.entries(store.social.profiles).filter(([, p]) => p.showTop === false).map(([id]) => id));
    // Wer nicht teilt, fehlt bei allen; wer blockiert hat oder blockiert wurde, nur bei dem anderen
    const skip = new Set([...hidden, ...friends.blockedWith(userId)]);

    if (route === 'GET /stats') return send(200, await stats.own(userId, range));
    // Wiedergaben je Titel für Album- und Playlistseiten der App (ids durch Komma getrennt). scope=all: alle Konten
    // zusammen, ohne die, die sich aus dem Vergleich herausgenommen haben
    if (route === 'GET /plays') {
      const everyone = url.searchParams.get('scope') === 'all';
      let fresh = url.searchParams.get('fresh') === '1';
      // fresh=1 umgeht den Zwischenspeicher: über der Grenze gibt es stattdessen die gespeicherte Antwort
      if (fresh) {
        try {
          limits.enforce(userId, LIMITS.fresh);
        } catch {
          fresh = false;
        }
      }
      return send(200, await stats.plays(userId, String(url.searchParams.get('ids') || '').split(','), { everyone, skip, fresh }));
    }
    if (route === 'GET /plays/who') return send(200, await stats.playsBy(userId, String(url.searchParams.get('ids') || '').split(','), { skip }));
    // Künstler oder Album im Zeitraum (range wie /stats)
    if (route === 'GET /plays/in') return send(200, await stats.playsIn(userId, range, { artistId: url.searchParams.get('artist'), albumId: url.searchParams.get('album') }, skip));
    if (route === 'GET /special') return send(200, await stats.special(userId, range, skip));
    if (route === 'GET /compare') return send(200, { ...(await stats.compare(userId, range, skip, hideNow, hideTop)), sharing: !hidden.has(userId) });
    if (pathname === '/requests' || pathname.startsWith('/requests/')) {
      const answer = await requests(userId, req.method, pathname, () => readJson(req, 300_000));
      if (answer) return send(200, answer);
    }
    if (route === 'GET /lidarr') return lidarrOn ? send(200, { configured: true }) : send(404, { error: 'Lidarr ist am Server nicht eingetragen.' });
    if (route.startsWith(`${req.method} /lidarr/`)) {
      if (!lidarrOn) return send(404, { error: 'Lidarr ist am Server nicht eingetragen.' });
      const target = route.slice(`${req.method} /lidarr/`.length);
      if (!LIDARR_ROUTES.some(([method, pattern]) => method === req.method && pattern.test(target))) return send(403, { error: 'Das darf die App bei Lidarr nicht.' });
      const wish = req.method === 'GET' ? undefined : await readJson(req, 2_000_000);
      try {
        const body = req.method === 'GET' ? undefined : await lidarrRule(target, wish);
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
    // Angeheftetes des eigenen Kontos: GET liefert { user, pins, updatedAt } (pins null, solange nichts abgelegt
    // ist), PUT ersetzt die Liste und vergibt den neuen Zeitstempel (Serverzeit, damit Geräteuhren nicht zählen)
    if (route === 'GET /pins') return send(200, { user: userId, pins: pinAccounts[userId]?.pins ?? null, updatedAt: pinAccounts[userId]?.updatedAt ?? 0 });
    if (route === 'PUT /pins') {
      const body = await readJson(req, 300_000);
      const pins = cleanPins(body?.pins);
      if (!pins) return send(400, { error: 'Ungültige Anfrage.' });
      // Zwei Schreiber in derselben Millisekunde bekommen trotzdem verschiedene Stände
      const updatedAt = Math.max(Date.now(), (pinAccounts[userId]?.updatedAt ?? 0) + 1);
      pinAccounts[userId] = { pins, updatedAt };
      savePins();
      notifySync(userId);
      return send(200, { user: userId, pins, updatedAt });
    }
    // Bibliothek des eigenen Kontos, gleiche Form wie /pins: GET liefert { user, library, updatedAt } (library null,
    // solange nichts abgelegt ist), PUT ersetzt { items } als Ganzes
    // folders: true sagt der App, dass Ordner hier mitgespeichert werden (ältere Dienste verwarfen sie)
    if (route === 'GET /library') return send(200, { user: userId, library: libraryAccounts[userId]?.items ?? null, updatedAt: libraryAccounts[userId]?.updatedAt ?? 0, folders: true });
    if (route === 'PUT /library') {
      const body = await readJson(req, 1_000_000);
      const items = cleanLibrary(body?.items);
      if (!items) return send(400, { error: 'Ungültige Anfrage.' });
      const updatedAt = Math.max(Date.now(), (libraryAccounts[userId]?.updatedAt ?? 0) + 1);
      libraryAccounts[userId] = { items, updatedAt };
      saveLibrary();
      notifySync(userId);
      return send(200, { user: userId, library: items, updatedAt, folders: true });
    }
    if (route === 'GET /taste') return send(200, taste.read(userId));
    if (route === 'POST /taste') return send(200, taste.add(userId, await readJson(req, 100_000)));
    // Live-Abgleich: wartet, bis Pins oder Bibliothek einen anderen Stand haben als ?pins= und ?library=
    if (route === 'GET /sync/wait') {
      const known = { pins: Number(url.searchParams.get('pins')) || 0, library: Number(url.searchParams.get('library')) || 0 };
      const changed = await waitSync(userId, known, (stop) => res.on('close', stop));
      if (res.writableEnded || res.destroyed) return;
      return send(200, { user: userId, ...syncStamps(userId), changed });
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
        // ack: höchste schon ausgeführte Befehlsnummer (neuere Apps); fehlt sie, gilt das alte Verhalten
        const ack = /^\d{1,16}$/.test(url.searchParams.get('ack') || '') ? Number(url.searchParams.get('ack')) : null;
        const commands = await devices.wait(userId, id, (stop) => res.on('close', stop), ack);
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
    // Eine abgelehnte Datei trotzdem zu Ende lesen, sonst kommt die Begründung beim Absender nicht an
    if (!req.complete) req.resume();
    // Eigene Fehler (404, 400, 429 …) gehen mit ihrem Status durch, alles andere ist ein Problem mit Jellyfin
    if (err.expose) return send(err.status, { error: err.message }, err.retryAfter ? { 'Retry-After': String(err.retryAfter) } : {});
    console.error(err.message);
    // Fehler der Festplatte tragen Pfade des Servers im Text, die gehen niemanden etwas an
    if (err.syscall && !err.cause) return send(500, { error: 'Der Dienst konnte die Daten gerade nicht lesen oder speichern.' });
    send(502, { error: err.name === 'TimeoutError' || err.cause ? 'Jellyfin ist nicht erreichbar.' : err.message });
  }
});

hardenServer(server, { requestTimeout: UPLOAD_MS, headersTimeout: Number(process.env.HEADERS_TIMEOUT_MS) || undefined });
limitConnections(server, MAX_CONN_PER_IP, TRUSTED_PROXY, Number(process.env.HEADERS_TIMEOUT_MS) || undefined);

// Ein vergessenes catch in einem Hintergrundvorgang soll den Dienst (und alle Long-Polls) nicht beenden
process.on('unhandledRejection', (reason) => console.error(`Unbehandelter Fehler: ${reason?.stack || reason}`));
// Beim Beenden Ausstehendes wegschreiben (social.json wird gebündelt gespeichert)
for (const signal of ['SIGTERM', 'SIGINT']) {
  process.on(signal, () => {
    try {
      store.flush();
    } catch (err) {
      console.error(`Beim Beenden konnte nicht gespeichert werden: ${err.message}`);
    }
    process.exit(0);
  });
}

server.listen(PORT, () => console.log(`Vergleichsdienst läuft auf Port ${PORT} für ${JELLYFIN}${lidarrOn ? `, Lidarr für alle: ${LIDARR}` : ''}`));
