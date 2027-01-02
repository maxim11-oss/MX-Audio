import { jellyfinSession } from './native/files.js';
import { idleLater } from './saveLater.js';
import { noteAccount, store, stored } from './player/storage.js';
import { IMAGE_TAG_CHANGED, imageTag, noteImageTags } from './imageTags.js';

export { friendly } from './friendly.js';

export class ApiError extends Error {
  constructor(message, status) {
    super(message);
    this.status = status;
  }
}

// In der Android-App (Capacitor) gibt es keinen eingebauten Server: Der Server-Teil läuft dort in der
// Oberfläche mit, und Bilder und Musik kommen direkt von Jellyfin
export const isNative = Boolean(window.Capacitor?.isNativePlatform?.());
let nativeServer = null;
const localServer = () => (nativeServer ??= import('./native/server.js'));

async function request(path, method, body, limit) {
  if (isNative) {
    const { handle } = await localServer();
    // Das native HTTP von Capacitor kennt keine Zeitgrenze (auch kein AbortSignal bei POST und PUT): Nach einem Funkwechsel
    // käme sonst nie eine Antwort. Ohne eigene Angabe bleibt es beim Warten, der erste Abgleich darf dauern.
    return limit ? withTimeout(handle(method, path, body), limit) : handle(method, path, body);
  }
  // Ohne Zeitgrenze bliebe eine Ansicht bei einem hängenden Server für immer auf "Lädt …" stehen
  const res = await fetch(`/api${path}`, {
    method,
    headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(limit || TIMEOUT),
  });
  return { status: res.status, data: await res.json().catch(() => (res.ok ? GARBLED : null)) };
}
// Antwort ohne lesbares JSON: Dann hat nicht der Server geantwortet, sondern etwas davor (Anmeldeseite eines WLANs,
// Wartungsseite). Ungeprüft weitergereicht risse sie die Ansichten mit und landete im Zwischenspeicher.
const GARBLED = Symbol('unlesbar');
const FOREIGN = 'Statt Jellyfin hat etwas anderes geantwortet. Bist du in einem WLAN mit Anmeldeseite?';
// Diese Abfragen liefern immer eine Liste unter Items (Items/Latest ein bloßes Feld)
const LISTS = /^\/music\/jf\/(Items|Artists\/AlbumArtists|MusicGenres|UserItems\/Resume|(Artists|Playlists|Items)\/[0-9a-f]{32}\/(Similar|Items|InstantMix))(\?|$)/;
const usable = (path, data) => Boolean(data) && typeof data === 'object' && (!LISTS.test(path) || Array.isArray(data.Items));

const TIMEOUT = 45000;
// Was los ist und was hilft, wenn der Server selbst keinen Text mitliefert
function describe(status) {
  if (status === 404) return 'Das gibt es auf dem Server nicht (mehr).';
  if (status === 429) return 'Zu viele Anfragen auf einmal. Warte kurz und versuch es erneut.';
  if (status === 502 || status === 503 || status === 504) return 'Jellyfin ist gerade nicht erreichbar. Läuft der Server?';
  if (status >= 500) return `Der Server meldet einen Fehler (${status}). Versuch es gleich noch einmal.`;
  return `Das hat nicht geklappt (Fehler ${status}).`;
}

// ── Erreichbarkeit von Jellyfin und Zwischenspeicher ─────────
// Jellyfin steht im Heimnetz; unterwegs ist der Server oft gar nicht zu erreichen. Dann soll die App nicht bei
// jeder Ansicht bis zu einer Minute warten: Ein kurzer Blick (pingJellyfin, offline.js) setzt reachable, und
// solange Jellyfin weg ist, antworten Abfragen sofort aus dem Zwischenspeicher, mit dem Stand vom letzten Laden.
// Jede erfolgreiche Jellyfin-Abfrage landet dort (Cache Storage der Oberfläche), höchstens API_LIMIT Stück;
// was offline heruntergeladen ist, frischt offline.js beim Abgleich auf.
// Letzter bekannter Stand (vom vorigen Start): War Jellyfin zuletzt da, wartet der Start am PC nicht auf die erste
// Prüfung, sondern fragt gleich. Am Handy bleibt es beim Warten (siehe api): Offline hängt dort sonst jede Abfrage.
const REACHABLE_KEY = 'musikapp.reachable';
const lastReachable = stored(REACHABLE_KEY, null);
let reachable = null;
let onTrouble = () => {};
export const reachability = () => reachable;
export function setReachable(value) {
  if (value === reachable) return;
  reachable = value;
  store(REACHABLE_KEY, value);
  window.dispatchEvent(new CustomEvent('app:reachability', { detail: value }));
}
// offline.js meldet sich hier an: Scheitert eine Abfrage, prüft es gleich, ob Jellyfin noch da ist
export const whenTroubled = (check) => {
  onTrouble = check;
};

const API_CACHE = 'mx-api-v1';
const API_KEYS = 'musikapp.apiCache';
const API_LIMIT = 800;
const hasCaches = typeof caches !== 'undefined';
const cacheKey = (path) => `https://cache.mx-audio.local${path}`;
let recent = null;
function touch(path) {
  if (!recent) {
    recent = stored(API_KEYS, []);
  }
  // Steht der Pfad schon vorn, ändert sich an der Liste nichts: kein neuer Schreibvorgang
  if (recent[0] === path) return [];
  recent = [path, ...recent.filter((p) => p !== path)];
  const dropped = recent.splice(API_LIMIT);
  // Gesammelt und im Leerlauf schreiben: viele Abfragen kurz hintereinander kosten so nur einen Schreibvorgang
  clearTimeout(touch.timer);
  touch.timer = setTimeout(() => {
    idleLater(() => {
      // Ohne Speicher wächst nur die Liste nicht mit
      store(API_KEYS, recent);
    }, 3000);
  }, 1500);
  return dropped;
}
// Kurzer Fingerabdruck eines Textes (Länge und 32-Bit-Summe), um unveränderte Antworten zu erkennen
function fingerprint(text) {
  let h = 0;
  for (let i = 0; i < text.length; i++) h = (Math.imul(h, 31) + text.charCodeAt(i)) | 0;
  return `${text.length}:${h}`;
}
// Pfad → { sig, at } der zuletzt gespeicherten Antwort, at: wann sie angefragt wurde (jfRecent). Dieselbe Antwort wird
// höchstens einmal pro Minute neu abgelegt.
const savedAt = new Map();
const waiting = new Map();
const SAME_AGAIN = 60 * 1000;
// Die Antwort kommt in eine Leerlaufphase (große Listen wie alle Alben sind mehrere MB Text); pro Pfad zählt die
// neueste. Der Text entsteht erst dort und nur einmal.
function remember(path, data, at) {
  if (!hasCaches) return;
  const queued = waiting.has(path);
  waiting.set(path, { data, at });
  if (queued) return;
  idleLater(async () => {
    const { data: latest, at: asked } = waiting.get(path);
    waiting.delete(path);
    try {
      const text = JSON.stringify(latest);
      const sig = fingerprint(text);
      const before = savedAt.get(path);
      if (before && before.sig === sig && asked - before.at < SAME_AGAIN) return;
      const cache = await caches.open(API_CACHE);
      await cache.put(cacheKey(path), new Response(text, { headers: { 'Content-Type': 'application/json' } }));
      savedAt.delete(path);
      savedAt.set(path, { sig, at: asked });
      if (savedAt.size > API_LIMIT) savedAt.delete(savedAt.keys().next().value);
      for (const old of touch(path)) {
        cache.delete(cacheKey(old));
        savedAt.delete(old);
      }
    } catch {
      // Kein Platz: dann eben ohne Zwischenstand
      savedAt.delete(path);
    }
  }, 2000, 300);
}
// ── Arbeitsspeicher-Zwischenspeicher ─────────────────────────
// Playlist-Einträge und -Infos liegen zusätzlich im Arbeitsspeicher (LRU): Eine lange Playlist (900 Titel und mehr)
// steht so beim Öffnen sofort, ohne das gespeicherte JSON erst aus dem Cache Storage zu lesen und zu parsen. Die
// Antwort kommt sofort hinein; Text bauen und ablegen (remember) wartet auf eine Leerlaufphase.
const MEMORY_LIMIT = 40;
const memory = new Map();
const memoryKeep = (path) => /^\/music\/jf\/(Playlists\/[^/?]+\/Items|Items\/[^/?]+)\?/.test(path);
function memoryPut(path, data) {
  memory.delete(path);
  memory.set(path, data);
  if (memory.size > MEMORY_LIMIT) memory.delete(memory.keys().next().value);
}
// Cover-Kennungen aus einer Antwort merken und Bescheid sagen (erst nach dem laufenden Zeichnen)
function announceImageTags(data, options) {
  const changed = noteImageTags(data, options);
  if (changed.length) queueMicrotask(() => changed.forEach((id) => window.dispatchEvent(new CustomEvent(IMAGE_TAG_CHANGED, { detail: id }))));
}
// Sofort, ohne zu warten (undefined, wenn der Stand nicht im Arbeitsspeicher liegt)
export function rememberedSync(path) {
  if (!memory.has(path)) return undefined;
  const data = memory.get(path);
  // Wer zuletzt benutzt wurde, fliegt als Letzter raus
  memory.delete(path);
  memory.set(path, data);
  announceImageTags(data, { old: true });
  return data;
}
export async function remembered(path) {
  const quick = rememberedSync(path);
  if (quick !== undefined) return quick;
  if (!hasCaches) return undefined;
  try {
    const hit = await (await caches.open(API_CACHE)).match(cacheKey(path));
    const data = hit ? await hit.json() : undefined;
    if (data !== undefined && !usable(path, data)) return undefined;
    if (data !== undefined && memoryKeep(path) && !memory.has(path)) memoryPut(path, data);
    announceImageTags(data, { old: true });
    return data;
  } catch {
    return undefined;
  }
}
// Jellyfin-Listen und -Einträge (keine Bilder, keine Musik, keine Meldungen)
const cacheable = (path, method) => method === 'GET' && path.startsWith('/music/jf/') && !/^\/music\/jf\/(Audio|System)\//.test(path) && !path.includes('/Images/');
// Was ohne Jellyfin nicht geht: lieber gleich absagen, als eine Minute zu warten
// Anmelden, Server suchen und Abmelden gehen immer durch: Auf einem frischen Gerät ist noch kein Server
// gespeichert, die Startprüfung schlägt dann zwangsläufig fehl und würde die Anmeldung sonst mit "Offline" absagen
const alwaysAllowed = /^\/music\/(status|connect|discover|disconnect)(\?|$)/;
const needsJellyfin = (path) => ((path.startsWith('/music/') && !alwaysAllowed.test(path)) || path.startsWith('/videos/'));
// Am PC gibt es nichts Heruntergeladenes
const OFFLINE = isNative ? 'Offline: Jellyfin ist gerade nicht erreichbar. Heruntergeladenes spielt trotzdem.' : 'Jellyfin ist gerade nicht erreichbar. Läuft der Server, und bist du im richtigen Netz?';
function withTimeout(promise, ms) {
  let timer;
  const late = new Promise((_, reject) => (timer = setTimeout(() => reject(Object.assign(new Error('timeout'), { name: 'TimeoutError' })), ms)));
  return Promise.race([promise, late]).finally(() => clearTimeout(timer));
}

// Ein kurzer Blick, ob Jellyfin antwortet (für offline.js); true oder false
export async function pingJellyfin(ms = 2500) {
  try {
    const res = await withTimeout(request('/music/jf/System/Info/Public?userId=me', 'GET'), ms);
    // Auch eine Anmeldeseite antwortet mit 200: Es zählt nur, was nach Jellyfin aussieht
    return res.status >= 200 && res.status < 300 && Boolean(res.data?.ServerName || res.data?.Version || res.data?.Id);
  } catch {
    return false;
  }
}

// Beim Start ist noch offen, ob Jellyfin da ist: kurz auf die erste Prüfung warten, statt jede Ansicht in eine
// lange Wartezeit laufen zu lassen
function firstCheck(ms) {
  if (reachable !== null) return Promise.resolve();
  return new Promise((resolve) => {
    const done = () => {
      clearTimeout(timer);
      window.removeEventListener('app:reachability', done);
      resolve();
    };
    const timer = setTimeout(done, ms);
    window.addEventListener('app:reachability', done);
  });
}

// Gleiche GETs, die gleichzeitig laufen, teilen sich eine Anfrage (der Start fragt dieselben Listen aus mehreren
// Stellen). Nach dem Ende wird nichts gemerkt: Die nächste Abfrage geht wieder zum Server. Wer sich anhängt,
// bekommt eine Kopie, damit niemand dem anderen die Daten unter den Händen ändert.
const flying = new Map();
const copyOf = (data) => (data !== null && typeof data === 'object' ? (typeof structuredClone === 'function' ? structuredClone(data) : JSON.parse(JSON.stringify(data))) : data);
// timeout nur für Anfragen, die auf einen Menschen warten (Spotify-Login im Browser)
export function api(path, options = {}) {
  const { method = 'GET', timeout } = options;
  if (method !== 'GET' || timeout !== undefined) return send(path, options);
  const running = flying.get(path);
  if (running) return running.then(copyOf);
  const shared = send(path, options).finally(() => flying.delete(path));
  flying.set(path, shared);
  // Der erste behält das Original; sein then() liegt vor dem der Nachzügler und gibt es erst danach frei
  return shared.then((data) => data);
}
const trustLast = !isNative && lastReachable === true;

async function send(path, { method = 'GET', body, timeout } = {}) {
  const keep = cacheable(path, method);
  if (keep && reachable === null && !trustLast) await firstCheck(4000);
  if (reachable === false && needsJellyfin(path)) {
    const hit = keep ? await remembered(path) : undefined;
    if (hit !== undefined) return hit;
    throw new ApiError(OFFLINE, 0);
  }
  const asked = Date.now();
  let res;
  try {
    // Jellyfin-Listen warten höchstens 12 Sekunden; danach zählt der letzte bekannte Stand
    res = await (keep ? withTimeout(request(path, method, body), 12000) : request(path, method, body, timeout));
  } catch (err) {
    if (keep) {
      onTrouble();
      const hit = await remembered(path);
      if (hit !== undefined) return hit;
    }
    if (err?.name === 'TimeoutError') throw new ApiError('Der Server braucht zu lange für eine Antwort.', 0);
    throw new ApiError(navigator.onLine === false ? 'Keine Verbindung zum Netzwerk.' : 'Die App antwortet nicht.', 0);
  }
  const { status, data: raw } = res;
  const garbled = raw === GARBLED || (keep && status >= 200 && status < 300 && !usable(path, raw));
  const data = raw === GARBLED ? null : raw;
  if (garbled) {
    if (keep) {
      onTrouble();
      const hit = await remembered(path);
      if (hit !== undefined) return hit;
    }
    throw new ApiError(FOREIGN, 502);
  }
  if (status < 200 || status > 299) {
    if (status === 401) window.dispatchEvent(new Event(path.startsWith('/music') ? 'app:jellyfin-rejected' : 'app:signed-out'));
    // Jellyfin nicht erreichbar (502) oder startet gerade (503, 504): letzter bekannter Stand
    if (keep && (status === 502 || status === 503 || status === 504)) {
      onTrouble();
      const hit = await remembered(path);
      if (hit !== undefined) return hit;
    }
    throw new ApiError(data?.error || describe(status), status);
  }
  if (keep) {
    announceImageTags(data);
    // Zuerst in den Arbeitsspeicher (sofort lesbar), die dauerhafte Ablage folgt im Leerlauf
    if (memoryKeep(path)) memoryPut(path, data);
    remember(path, data, asked);
  }
  // Vor setReachable: Das schickt gleich die offline gehörten Titel hinaus, aber nur die dieses Kontos
  if (path === '/music/status' || path === '/music/connect') noteAccount(data?.account, path === '/music/connect');
  // Nach erfolgreicher Anmeldung antwortet Jellyfin sicher; die Sperre vom Start sofort aufheben
  if (path === '/music/connect') {
    // Vielleicht ein anderes Konto: Keine gemerkte Antwort gilt mehr als frisch
    savedAt.clear();
    setReachable(true);
  }
  return data;
}

// Jellyfin-Abfragen laufen über den eingebauten Server; userId=me setzt der Server ein
export const jfPath = (path, params = {}) => `/music/jf/${path}?${new URLSearchParams({ userId: 'me', ...params })}`;
export const jf = (path, params = {}) => api(jfPath(path, params));
// Wie jf, nimmt aber die gespeicherte Antwort, wenn sie nach since (Millisekunden) angefragt wurde: für Hintergrundläufe,
// die dieselben Listen brauchen wie die Ansichten kurz davor
export async function jfRecent(path, params, since) {
  const full = jfPath(path, params);
  const hit = savedAt.get(full)?.at > since ? await remembered(full) : undefined;
  return hit !== undefined ? hit : api(full);
}
// Der zuletzt gespeicherte Stand einer Jellyfin-Abfrage, ohne zu laden (undefined, wenn keiner da ist)
export const jfRemembered = (path, params = {}) => remembered(jfPath(path, params));
// Dasselbe ohne Warten, nur aus dem Arbeitsspeicher (damit eine Ansicht schon im ersten Zeichnen steht)
export const jfRememberedSync = (path, params = {}) => rememberedSync(jfPath(path, params));

// Spotify liefert Albumcover in drei Größen (64, 300 und 640 Pixel); die Kennung in der Adresse wählt sie aus
const spotifyCover = (url, size) => url.replace(/(\/image\/ab67616d0000)(?:b273|1e02|4851)/, (all, head) => head + (size <= 64 ? '4851' : size <= 300 ? '1e02' : 'b273'));

// size ist schon für doppelte Pixeldichte gedacht (ein Listen-Cover von 48 Punkten fragt 96 an). Dichtere
// Bildschirme (Handys oft dreifach) bekommen anteilig mehr echte Pixel, sonst wirkt das Cover verwaschen.
// Feste Stufen, damit Jellyfin und der Browser dieselben Bilder wiederverwenden statt jede Größe neu zu rechnen.
const STEPS = [96, 160, 240, 320, 480, 640, 960, 1280];
export const pixels = (size) => {
  const want = size * Math.max(1, Math.min(window.devicePixelRatio || 1, 3) / 2);
  return STEPS.find((step) => step >= want) || STEPS.at(-1);
};

// Kleine Vorschaubilder dürfen stärker komprimiert sein (kaum zu sehen, deutlich weniger Bytes), große Cover und
// Hintergründe bleiben fein. Heruntergeladene Cover sucht offline.js nach Titel und Variante, nicht nach der
// Adresse: Die Qualität spielt dort keine Rolle.
export const coverQuality = (px) => (px <= 300 ? 80 : px <= 640 ? 85 : 90);

export const cover = (id, size = 300, exact = false) => {
  if (!id) return null;
  // Bei Spotify-Titeln ist die Kennung des Bildes schon seine Adresse
  if (id.startsWith('https://')) return spotifyCover(id, size);
  // Lokale Musik (server/localMusic.js): Cover aus der Datei oder ihrem Ordner, in Originalgröße
  if (id.startsWith('local:')) return `/api/local/cover/${id.slice(6)}`;
  const px = exact ? size : pixels(size);
  const tag = imageTag(id);
  const query = `fillWidth=${px}&fillHeight=${px}&quality=${coverQuality(px)}${tag ? `&tag=${encodeURIComponent(tag)}` : ''}`;
  if (!isNative) return `/api/music/jf/Items/${id}/Images/Primary?${query}`;
  const session = jellyfinSession();
  return session ? `${session.server}/Items/${id}/Images/Primary?${query}` : null;
};

export const streamUrl = (id) => {
  if (id?.startsWith('local:')) return `/api/local/file/${id.slice(6)}`;
  if (!isNative) return `/api/music/jf/Audio/${id}/stream?static=true`;
  const session = jellyfinSession();
  return session ? `${session.server}/Audio/${id}/stream?static=true&api_key=${encodeURIComponent(session.token)}` : '';
};
// Dieselbe Quelle unter neuer Adresse: Chromium nimmt dann nicht seinen Zwischenspeicher (Neuladen nach einem Hänger,
// useTransport.js). Der eigene Server wirft fresh weg, Jellyfin kennt es nicht und übergeht es.
let freshTurn = 0;
export const freshStreamUrl = (id) => {
  const url = streamUrl(id);
  if (!url || id?.startsWith('local:')) return url;
  freshTurn += 1;
  return `${url}${url.includes('?') ? '&' : '?'}fresh=${Date.now().toString(36)}${freshTurn}`;
};
