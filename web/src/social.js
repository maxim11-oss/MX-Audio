import { useSyncExternalStore } from 'react';
import { isNative, reachability } from './api.js';
import { createTakt } from './takt.js';
import { sleep } from './util.js';

// Freunde, Chat und Profil: Store und Aktionen für die Oberfläche. Der Dienst (social/) steht hinter der Durchleitung
// /music/social/* (server/friends.js, dort /v1/*). Wo die Funktion fehlt, bleibt alles still: keine Fehlermeldungen.
//
// ── Schnittstelle ────────────────────────────────────────────
// Start (einmal, z. B. in App.jsx):  const stop = startSocial();   (nach der Anmeldung, stop() beim Abmelden)
//   Prüft die Verfügbarkeit, holt den Ungelesen-Zähler alle 45 s und ruft bei sichtbarem Fenster ab. Bei
//   document.hidden ruht alles und laufende Anfragen werden abgebrochen. Fehler und 429 verlängern die Pausen.
// Listen-Fenster (Freunde-Seite, Chat-Liste offen):  const release = watchLists();   Solange mindestens ein Fenster
//   das meldet, werden Freunde, Anfragen, Gesperrte, Threads und Freigaben alle 30 s aufgefrischt.
//
// Hooks (alle geben stabile Objekte zurück, solange sich nichts ändert):
//   useSocialAvailable()  null = noch offen, false = Dienst fehlt/zu alt (Einstiege ausblenden), true = da
//   useMyProfile()        { profile, loaded }   profile = { bio, favoriteTrackId, showNow, showRecent, showTop, pinnedPlaylistIds, ... }
//   useFriends()          { friends, incoming, outgoing, blocked, loaded }
//   useUnread()           { total, byFriend }
//   useThreads()          { threads, loaded }
//   useShares()           { outgoing, incoming, loaded }
//   useUserSearch()       { query, results, loading, error }
//   useProfile(id)        undefined | { profile, recent, top, common, loading, error, gone }   (top: { artists, tracks } oder null,
//                         wenn der Dienst es nicht kennt oder das Konto es nicht zeigt; common: { artists, tracks, tip }, „Was wir
//                         gemeinsam hören“ bei Freunden, sonst null)
//   useChat(friendId)     undefined | { messages, loading, loadingOlder, hasMore, sending, error, gone }   (nach den Daten sortiert;
//                         beim Öffnen kommen die neuesten Nachrichten, hasMore sagt, ob es ältere gibt)
//
// Aktionen (async, werfen SocialError mit deutschem Text und .status/.code/.retryAfter; die Oberfläche zeigt ihn
// bei Nutzeraktionen an; Hintergrund-Abfragen bleiben stumm):
//   refreshLists()  refreshUnread()  loadMe()  saveMe(patch)
//   searchUsers(text)       ab 2 Zeichen (kürzer leert die Treffer), 300 ms entprellt, ältere Anfragen werden abgebrochen
//   clearSearch()
//   sendRequest(userId)  acceptRequest(userId)  declineRequest(userId)  removeFriend(friendId)
//   blockUser(userId)    unblockUser(userId)
//   loadProfile(id)      lädt Profil, Verlauf, Top des Monats und bei Freunden das Gemeinsame (je nur, wenn das Profil es freigibt)
//   showProfile(id)      öffnet das Profil eines Freundes im Bereich Freunde, von jeder Seite aus; showChat(id) den Chat
//   loadOlder(friendId)     lädt die nächste ältere Seite und fügt sie ohne Duplikate oben ein (liefert die Anzahl neuer)
//   openChat(friendId)   -> close()   lädt die Nachrichten, markiert gelesen, hält den Long-Poll (nur ein Chat zugleich)
//   sendText(friendId, text)  sendTrack(friendId, trackId)  sendPlaylist(friendId, shareId)
//   markRead(friendId)
//   createShare(playlistId, friendId)  revokeShare(shareId)   (createShare liefert die Freigabe, sendPlaylist teilt sie im Chat)
//   Hilfen: socialErrorText(err), chatNoticeSeen(konto) / markChatNoticeSeen(konto)  (Klartext-Hinweis, je Konto einmal)
//
// Annahmen über die Dienst-Antworten (social/ ist noch im Bau): Nachrichtenlisten sind ein Array oder { messages },
// jede Nachricht hat eine aufsteigende id (sonst seq); "after" ist die letzte bekannte id. Eine einzelne Nachricht
// kommt als Objekt oder { message }. Freunde, Anfragen und Gesperrte stehen wie im Vertrag in /friends.

export class SocialError extends Error {
  constructor(message, status, code, retryAfter) {
    super(message);
    this.status = status;
    this.code = code;
    this.retryAfter = retryAfter;
  }
}

const BADGE_MS = 45000;
const LISTS_MS = 30000;
const RECHECK_MS = 5 * 60000;
// War der Dienst in dieser Sitzung schon da, ist sein Fehlen eher ein Aussetzer: öfter nachsehen
const RETURN_MS = 30000;
const BASE = '/music/social';

const initial = () => ({
  available: null,
  me: { profile: null, loaded: false },
  friends: { friends: [], incoming: [], outgoing: [], blocked: [], loaded: false },
  unread: { total: 0, byFriend: {} },
  threads: { threads: [], loaded: false },
  shares: { outgoing: [], incoming: [], loaded: false },
  search: { query: '', results: [], loading: false, error: null },
  profiles: {},
  chats: {},
});
let snapshot = initial();
const listeners = new Set();
function set(patch) {
  snapshot = { ...snapshot, ...patch };
  listeners.forEach((listener) => listener());
}
const subscribe = (listener) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};
const use = (select) => useSyncExternalStore(subscribe, () => select(snapshot));

export const useSocialAvailable = () => use((s) => s.available);
export const useMyProfile = () => use((s) => s.me);
export const useFriends = () => use((s) => s.friends);
export const useUnread = () => use((s) => s.unread);
export const useThreads = () => use((s) => s.threads);
export const useShares = () => use((s) => s.shares);
export const useUserSearch = () => use((s) => s.search);
export const useProfile = (id) => use((s) => s.profiles[id]);
export const useChat = (friendId) => use((s) => s.chats[friendId]);

// „Profil“ im Kontomenü: Der Bereich Freunde soll das eigene Profil zeigen. Er wird erst bei Bedarf geladen und
// ist beim Klick vielleicht noch nicht da, deshalb merkt sich dieses Modul den Wunsch, bis er ihn abholt.
let ownProfileWanted = false;
export function wantOwnProfile() {
  ownProfileWanted = true;
  window.dispatchEvent(new Event('app:own-profile'));
}
export function takeOwnProfile() {
  const wanted = ownProfileWanted;
  ownProfileWanted = false;
  return wanted;
}
// Das Profil eines Freundes von einer anderen Seite aus (Vergleich, Menü): gleiche Bauart. Die Musik-Seite wechselt in
// den Bereich Freunde, der den Wunsch beim Start oder beim Ereignis abholt.
let profileWanted = null;
export function showProfile(id) {
  profileWanted = id;
  window.dispatchEvent(new Event('app:friend-profile'));
}
export function takeWantedProfile() {
  const wanted = profileWanted;
  profileWanted = null;
  return wanted;
}
// Ebenso der Chat mit einem Freund (Freunde-Aktivität)
let chatWanted = null;
export function showChat(id) {
  chatWanted = id;
  window.dispatchEvent(new Event('app:friend-profile'));
}
export function takeWantedChat() {
  const wanted = chatWanted;
  chatWanted = null;
  return wanted;
}

// ── Anfragen ─────────────────────────────────────────────────
function describe(status, code) {
  if (code === 'social_unavailable') return 'Freunde und Chat sind auf diesem Server nicht eingerichtet.';
  if (status === 0) return 'Keine Verbindung. Versuch es gleich noch einmal.';
  if (status === 404) return 'Das gibt es nicht (mehr).';
  if (status === 429) return 'Zu viele Anfragen. Warte kurz und versuch es erneut.';
  if (status === 400) return 'Das konnte nicht gesendet werden.';
  if (status >= 500) return 'Der Dienst meldet einen Fehler. Versuch es gleich noch einmal.';
  return `Das hat nicht geklappt (Fehler ${status}).`;
}
export const socialErrorText = (err) => (err instanceof SocialError ? err.message : 'Das hat nicht geklappt.');

let nativeServer = null;
async function transport(method, path, body, signal, timeout) {
  const url = `${BASE}${path}`;
  if (isNative) {
    nativeServer ??= import('./native/server.js');
    const { handle } = await nativeServer;
    // Das Handy ruft den Server-Teil direkt auf; ein Abbruch lässt nur das Ergebnis fallen
    return new Promise((resolve, reject) => {
      const aborted = () => reject(new DOMException('Abgebrochen', 'AbortError'));
      if (signal?.aborted) return aborted();
      signal?.addEventListener('abort', aborted, { once: true });
      const timer = setTimeout(() => reject(Object.assign(new Error('timeout'), { name: 'TimeoutError' })), timeout);
      handle(method, url, body).then(resolve, reject).finally(() => clearTimeout(timer));
    });
  }
  const res = await fetch(`/api${url}`, {
    method,
    headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(timeout)]) : AbortSignal.timeout(timeout),
  });
  return { status: res.status, data: await res.json().catch(() => null), retryAfter: res.headers.get('retry-after') };
}

// Eigener Weg an api.js vorbei: Ein 401 darf hier nie die Abmeldung auslösen, und der Wert von Retry-After soll ankommen
async function request(path, { method = 'GET', body, signal, timeout = 20000 } = {}) {
  if (reachability() === false) throw new SocialError(describe(0), 0, 'offline');
  let res;
  try {
    res = await transport(method, path, body, signal, timeout);
  } catch (err) {
    if (err?.name === 'AbortError') throw err;
    throw new SocialError(describe(0), 0, err?.name === 'TimeoutError' ? 'timeout' : 'network');
  }
  const { status, data } = res;
  if (status >= 200 && status < 300) return data;
  const code = data?.error && /^[a-z_]+$/.test(data.error) ? data.error : undefined;
  const retryAfter = status === 429 ? Number(data?.retryAfter ?? res.retryAfter) || 30 : undefined;
  const text = data?.error && !code ? data.error : describe(status, code);
  throw new SocialError(text, status, code, retryAfter);
}

// ── Pausen und Abbruch ───────────────────────────────────────
let failures = 0;
let pausedUntil = 0;
let limited = false; // die Pause kommt vom Dienst (429) und wird abgewartet
// Verschiebt die nächste Abfrage, wenn sich an den Terminen etwas ändert (startSocial hängt die Funktion ein)
let replan = () => {};
function trouble(err) {
  if (err?.name === 'AbortError') return;
  const tooMany = err?.status === 429;
  // Mehrere Abfragen laufen zugleich: Ein Aussetzer zählt einmal, sonst wurden aus drei Fehlern gleich Minuten Pause
  if (!tooMany && Date.now() < pausedUntil) return;
  failures += 1;
  const wait = tooMany ? Math.min(300, err.retryAfter || 30) * 1000 : Math.min(5 * 60000, 15000 * 2 ** Math.min(failures - 1, 5));
  limited = tooMany;
  pausedUntil = Math.max(pausedUntil, Date.now() + wait);
}
const naps = new Set();
// Pause, die healthy() vorzeitig beendet, sobald wieder etwas ankommt
const nap = (ms) =>
  new Promise((resolve) => {
    const done = () => {
      clearTimeout(timer);
      naps.delete(done);
      resolve();
    };
    const timer = setTimeout(done, ms);
    naps.add(done);
  });
const healthy = () => {
  if (limited && Date.now() < pausedUntil) return;
  const paused = pausedUntil > 0;
  failures = 0;
  pausedUntil = 0;
  limited = false;
  for (const done of [...naps]) done();
  if (paused) replan();
};
const inflight = new Set();
function abortable() {
  const controller = new AbortController();
  inflight.add(controller);
  return { signal: controller.signal, done: () => inflight.delete(controller) };
}
function abortAll() {
  inflight.forEach((controller) => controller.abort());
  inflight.clear();
}

// Hintergrund-Abfrage: stumm, mit Abbruch; liefert undefined bei Fehlern
async function quiet(path, options) {
  const { signal, done } = abortable();
  try {
    const data = await request(path, { ...options, signal });
    healthy();
    return data;
  } catch (err) {
    if (err?.status === 503 && err.code === 'social_unavailable') unavailableSeen();
    else trouble(err);
    return undefined;
  } finally {
    done();
  }
}

// 503 kann auch "Dienst antwortet gerade nicht" heißen: Eine bisher laufende Funktion fällt erst nach drei Fehlern aus
let unavailableCount = 0;
let unavailableAt = 0;
let everAvailable = false;
function unavailableSeen() {
  // Die Freunde-Seite fragt drei Listen zugleich: Zusammen sind sie ein Fehler, nicht drei
  if (Date.now() - unavailableAt >= 5000) {
    unavailableAt = Date.now();
    unavailableCount += 1;
  }
  trouble({ status: 503 });
  if (snapshot.available !== true || unavailableCount >= 3) set({ available: false });
  replan();
}
function availableSeen() {
  unavailableCount = 0;
  unavailableAt = 0;
  everAvailable = true;
  if (snapshot.available === true) return;
  set({ available: true });
  replan();
}

// Aktion des Nutzers: wirft mit Text, und ein 503 blendet die Funktion aus
async function act(path, options) {
  try {
    const data = await request(path, options);
    // Eine Aktion kam durch: Auch der Chat und die Listen müssen nicht länger pausieren
    healthy();
    availableSeen();
    return data;
  } catch (err) {
    if (err?.status === 503 && err.code === 'social_unavailable') unavailableSeen();
    throw err;
  }
}

const hex = /^[0-9a-f]{32}$/;
const ok = (id) => {
  if (typeof id !== 'string' || !hex.test(id)) throw new SocialError('Das gibt es nicht (mehr).', 404, 'bad_id');
  return id;
};
const listOf = (data) => (Array.isArray(data) ? data : Array.isArray(data?.messages) ? data.messages : []);

// ── Ungelesen, Listen, eigenes Profil ────────────────────────
export async function refreshUnread() {
  const data = await quiet('/unread');
  if (!data) return;
  availableSeen();
  const next = { total: Number(data.total) || 0, byFriend: data.byFriend || {} };
  const old = snapshot.unread;
  if (old.total !== next.total || JSON.stringify(old.byFriend) !== JSON.stringify(next.byFriend)) set({ unread: next });
}

let listsTurn = 0;
let listsAt = 0;
export async function refreshLists() {
  const turn = ++listsTurn;
  listsAt = Date.now();
  const [friends, threads, shares] = await Promise.all([quiet('/friends'), quiet('/threads'), quiet('/shares')]);
  if (turn !== listsTurn) return;
  const patch = {};
  if (friends) patch.friends = { friends: friends.friends || [], incoming: friends.incoming || [], outgoing: friends.outgoing || [], blocked: friends.blocked || [], loaded: true };
  if (threads) patch.threads = { threads: Array.isArray(threads) ? threads : threads.threads || [], loaded: true };
  if (shares) patch.shares = { outgoing: shares.outgoing || [], incoming: shares.incoming || [], loaded: true };
  if (friends || threads || shares) {
    availableSeen();
    set(patch);
  }
}

export async function loadMe() {
  const data = await act('/me');
  set({ me: { profile: data, loaded: true } });
  return data;
}
export async function saveMe(patch) {
  const data = await act('/me', { method: 'PUT', body: patch });
  set({ me: { profile: data, loaded: true } });
  return data;
}

// ── Suche ────────────────────────────────────────────────────
let searchTimer = null;
let searchTurn = 0;
let searchAbort = null;
export function clearSearch() {
  clearTimeout(searchTimer);
  searchAbort?.abort();
  searchTurn += 1;
  set({ search: { query: '', results: [], loading: false, error: null } });
}
export function searchUsers(text) {
  const query = String(text || '').trim();
  clearTimeout(searchTimer);
  searchAbort?.abort();
  const turn = ++searchTurn;
  if (query.length < 2) {
    set({ search: { query, results: [], loading: false, error: null } });
    return Promise.resolve([]);
  }
  set({ search: { ...snapshot.search, query, loading: true, error: null } });
  return new Promise((resolve) => {
    searchTimer = setTimeout(async () => {
      searchAbort = new AbortController();
      try {
        const data = await act(`/users?q=${encodeURIComponent(query)}`, { signal: searchAbort.signal });
        if (turn !== searchTurn) return resolve([]);
        const results = (data?.users || (Array.isArray(data) ? data : [])).slice(0, 8);
        set({ search: { query, results, loading: false, error: null } });
        resolve(results);
      } catch (err) {
        if (turn === searchTurn && err?.name !== 'AbortError') set({ search: { query, results: [], loading: false, error: snapshot.available === false ? null : socialErrorText(err) } });
        resolve([]);
      }
    }, 300);
  });
}

// ── Freunde, Anfragen, Blockieren ────────────────────────────
const after = async (call) => {
  const data = await call;
  await refreshLists();
  return data;
};
export const sendRequest = (userId) => after(act('/friends/requests', { method: 'POST', body: { userId: ok(userId) } }));
export const acceptRequest = (userId) => after(act(`/friends/requests/${ok(userId)}/accept`, { method: 'POST', body: {} }));
export const declineRequest = (userId) => after(act(`/friends/requests/${ok(userId)}/decline`, { method: 'POST', body: {} }));
export async function removeFriend(friendId) {
  const data = await after(act(`/friends/${ok(friendId)}`, { method: 'DELETE' }));
  dropChat(friendId);
  return data;
}
export async function blockUser(userId) {
  const data = await after(act(`/blocks/${ok(userId)}`, { method: 'PUT', body: {} }));
  dropChat(userId);
  return data;
}
export const unblockUser = (userId) => after(act(`/blocks/${ok(userId)}`, { method: 'DELETE' }));

function dropChat(friendId) {
  if (openId === friendId) closeChat();
  const chats = { ...snapshot.chats };
  delete chats[friendId];
  const profiles = { ...snapshot.profiles };
  delete profiles[friendId];
  set({ chats, profiles });
}

// ── Profile ──────────────────────────────────────────────────
export async function loadProfile(id) {
  ok(id);
  const old = snapshot.profiles[id];
  set({ profiles: { ...snapshot.profiles, [id]: { ...old, loading: true, error: null } } });
  try {
    const profile = await act(`/profiles/${id}`);
    // Verlauf und Top des Monats sind nur sichtbar, wenn das Profil sie freigibt. Ein älterer Dienst kennt showTop
    // und /top nicht (profile.showTop fehlt): Dann gibt es den Bereich nicht.
    // Dasselbe gilt für „Was wir gemeinsam hören“ (/common, nur bei Freunden): Fehlt die Route (alter Dienst, 404) oder
    // scheitert sie, gibt es den Abschnitt nicht.
    const own = snapshot.me.profile?.id === id;
    // Der Kopf steht sofort; Verlauf, Top und „Gemeinsam“ füllen sich einzeln, sobald sie da sind. Vorher wartete das
    // Profil auf alle drei, und „Gemeinsam“ braucht kalt gut 4 s (alle Wiedergaben aller Konten, gemessen 18.12.).
    // Bis dahin bleibt stehen, was vom letzten Öffnen bekannt ist.
    const patch = (change) => set({ profiles: { ...snapshot.profiles, [id]: { ...snapshot.profiles[id], ...change } } });
    patch({ profile, loading: true, error: null });
    const part = (wanted, path, take) =>
      wanted
        ? act(path)
            .catch(() => null)
            .then((data) => patch(take(data)))
        : (patch(take(null)), null);
    await Promise.all([
      part(profile?.showRecent !== false, `/profiles/${id}/recent`, (recent) => ({
        recent: recent?.items || recent?.tracks || recent?.recent || (Array.isArray(recent) ? recent : []),
      })),
      part(profile?.showTop === true, `/profiles/${id}/top`, (top) => ({ top: top?.visible && Array.isArray(top.artists) && Array.isArray(top.tracks) ? top : null })),
      part(profile?.showTop === true && !own, `/profiles/${id}/common`, (common) => ({
        common: common?.visible && Array.isArray(common.artists) && Array.isArray(common.tracks) ? common : null,
      })),
    ]);
    patch({ loading: false, error: null });
    return profile;
  } catch (err) {
    set({ profiles: { ...snapshot.profiles, [id]: { ...old, loading: false, gone: err?.status === 404, error: socialErrorText(err) } } });
    throw err;
  }
}

// ── Chat ─────────────────────────────────────────────────────
const idOf = (message) => message.id ?? message.seq;
function merge(list, incoming) {
  const seen = new Map(list.map((message) => [idOf(message), message]));
  let changed = false;
  for (const message of incoming) {
    const key = idOf(message);
    if (key === undefined || seen.has(key)) continue;
    seen.set(key, message);
    changed = true;
  }
  if (!changed) return list;
  return [...seen.values()].sort((a, b) => (typeof idOf(a) === 'number' && typeof idOf(b) === 'number' ? idOf(a) - idOf(b) : String(idOf(a)).localeCompare(String(idOf(b)))));
}
const chatOf = (friendId) => snapshot.chats[friendId] || { messages: [], loading: false, sending: false, error: null };
function setChat(friendId, patch) {
  set({ chats: { ...snapshot.chats, [friendId]: { ...chatOf(friendId), ...patch } } });
}
// Erste Seite beim Öffnen: die neuesten Nachrichten. Schließt der zwischengespeicherte Verlauf nicht daran an
// (inzwischen sehr viel Neues), wird er ersetzt, damit keine Lücke in der Mitte entsteht.
function takeFirst(friendId, data) {
  const incoming = listOf(data);
  const chat = chatOf(friendId);
  const cachedFirst = chat.messages[0];
  const cachedLast = chat.messages.at(-1);
  const newest = incoming[0];
  // Höhere Nummern als der Dienst selbst kennt: Die Freundschaft endete zwischendurch, der Verlauf begann von vorn
  const restarted = Number.isInteger(data?.last) && cachedLast && idOf(cachedLast) > Math.max(data.last, idOf(incoming.at(-1) || {}) || 0);
  const gap = restarted || (data?.hasMore === true && cachedLast && newest && idOf(cachedLast) < idOf(newest));
  const messages = gap ? incoming : merge(chat.messages, incoming);
  // Reicht der Zwischenspeicher schon weiter zurück als die Seite, bleibt die frühere Angabe zu hasMore
  const deeper = !gap && cachedFirst && newest && idOf(cachedFirst) < idOf(newest);
  setChat(friendId, { messages, hasMore: deeper ? chat.hasMore !== false : data?.hasMore === true });
  return incoming.length;
}

export async function loadOlder(friendId) {
  ok(friendId);
  const chat = chatOf(friendId);
  const first = chat.messages[0];
  if (!first || chat.loadingOlder || chat.hasMore === false) return 0;
  setChat(friendId, { loadingOlder: true });
  try {
    const data = await act(`/threads/${friendId}/messages?reactions=1&before=${encodeURIComponent(idOf(first))}`);
    const incoming = listOf(data);
    setChat(friendId, { messages: merge(chatOf(friendId).messages, incoming), hasMore: data?.hasMore === true, loadingOlder: false });
    return incoming.length;
  } catch (err) {
    setChat(friendId, { loadingOlder: false, error: socialErrorText(err) });
    throw err;
  }
}

function take(friendId, data) {
  const incoming = listOf(data);
  const chat = chatOf(friendId);
  const messages = merge(chat.messages, incoming);
  if (messages !== chat.messages) setChat(friendId, { messages });
  return incoming.length;
}
// Bis wohin der Dienst geliefert hat. Bewusst nicht die letzte angezeigte Nachricht: Die eigene kommt gleich nach dem
// Senden in den Verlauf, und was der Freund kurz davor schrieb (Abfrage im Funkloch verloren), bliebe sonst für immer aus.
const reached = (data, before) => listOf(data).reduce((top, message) => (typeof idOf(message) === 'number' ? Math.max(top, idOf(message)) : idOf(message)), before);

let readTimer = null;
export async function markRead(friendId) {
  ok(friendId);
  await act(`/threads/${friendId}/read`, { method: 'POST', body: {} });
  const byFriend = { ...snapshot.unread.byFriend };
  const cleared = Number(byFriend[friendId]) || 0;
  delete byFriend[friendId];
  if (cleared) set({ unread: { total: Math.max(0, snapshot.unread.total - cleared), byFriend } });
}
const markReadLater = (friendId) => {
  clearTimeout(readTimer);
  readTimer = setTimeout(() => markRead(friendId).catch(() => {}), 600);
};

// Jede Nachricht trägt eine Kennung (cid). Bleibt offen, ob sie ankam (Zeitüberschreitung, Verbindung weg), behält sie
// der nächste Versuch mit demselben Inhalt: Der Dienst liefert dann die schon gespeicherte, statt sie doppelt anzulegen.
// Ältere Dienste übergehen das Feld.
const RESEND_MS = 10 * 60000;
const unsure = new Map(); // Freund → { same, cid, at }
const newCid = () => Array.from(crypto.getRandomValues(new Uint8Array(12)), (byte) => byte.toString(16).padStart(2, '0')).join('');
async function post(friendId, content, endpoint = 'messages') {
  ok(friendId);
  const same = JSON.stringify([endpoint, content]);
  const old = unsure.get(friendId);
  const cid = old?.same === same && Date.now() - old.at < RESEND_MS ? old.cid : newCid();
  const body = { ...content, cid };
  setChat(friendId, { sending: true, error: null });
  try {
    const data = await act(`/threads/${friendId}/${endpoint}`, { method: 'POST', body });
    if (unsure.get(friendId)?.cid === cid) unsure.delete(friendId);
    const message = data?.message || data;
    // Dieselbe Nachricht kann gleich noch einmal über den Long-Poll kommen: merge() erkennt sie an der id
    take(friendId, message && idOf(message) !== undefined ? [message] : []);
    setChat(friendId, { sending: false });
    return message;
  } catch (err) {
    if (!err?.status || err.status >= 500) unsure.set(friendId, { same, cid, at: Date.now() });
    setChat(friendId, { sending: false, error: socialErrorText(err) });
    throw err;
  }
}
// recap: der ganze Jahresrückblick (recapForFriend), der Freund spielt ihn mit allen Animationen ab. Ein älterer Dienst
// übergeht das Feld, dann kommt nur die Karte an.
export const sendWrapped = (friendId, image, text, recap = null) => post(friendId, { image, text, ...(recap && { recap }) }, 'wrapped');
export const loadWrapped = (friendId, id) => act(`/threads/${ok(friendId)}/wrapped/${Number(id)}`);
export const sendText = (friendId, text) => post(friendId, { type: 'text', text: String(text).replace(/\s+$/, '').slice(0, 1000) });
export const sendTrack = (friendId, trackId) => post(friendId, { type: 'track', trackId });
export const sendPlaylist = (friendId, shareId) => post(friendId, { type: 'playlist', shareId });
// Reaktion auf eine Nachricht (leeres Zeichen nimmt sie zurück). Kommt wie jede Nachricht in den Verlauf, die
// Oberfläche legt sie auf ihr Ziel (reactionsOf in pages/Chat.jsx). Ein älterer Dienst lehnt sie mit 400 ab.
export const sendReaction = (friendId, target, emoji) => post(friendId, { type: 'reaction', target, emoji });

let openId = null;
let openLoop = null; // { friendId, stopped, controller }
function closeChat() {
  if (!openLoop) return;
  openLoop.stopped = true;
  openLoop.controller?.abort();
  openLoop = null;
  openId = null;
  clearTimeout(readTimer);
}
const whenVisible = () =>
  new Promise((resolve) => {
    if (!document.hidden) return resolve();
    const on = () => {
      if (document.hidden) return;
      document.removeEventListener('visibilitychange', on);
      resolve();
    };
    document.addEventListener('visibilitychange', on);
  });

export function openChat(friendId) {
  ok(friendId);
  closeChat();
  const loop = { friendId, stopped: false, controller: null };
  openLoop = loop;
  openId = friendId;
  // Beim Verstecken des Fensters bricht der laufende Long-Poll ab; beim Zurückkommen läuft die Schleife weiter
  const onHide = () => {
    if (document.hidden) loop.controller?.abort();
  };
  document.addEventListener('visibilitychange', onHide);

  (async () => {
    let first = true;
    let cursor = 0;
    setChat(friendId, { loading: !chatOf(friendId).messages.length, error: null, gone: false });
    while (!loop.stopped) {
      if (document.hidden) {
        await whenVisible();
        if (loop.stopped) break;
      }
      if (Date.now() < pausedUntil) {
        await nap(Math.min(pausedUntil - Date.now(), 5000));
        continue;
      }
      loop.controller = new AbortController();
      const started = Date.now();
      try {
        const path = first ? `/threads/${friendId}/messages?reactions=1` : `/threads/${friendId}/wait?reactions=1&after=${encodeURIComponent(cursor)}`;
        const data = await request(path, {
          signal: loop.controller.signal,
          timeout: first ? 20000 : 40000,
        });
        if (loop.stopped) break;
        healthy();
        availableSeen();
        cursor = reached(data, cursor);
        const got = first ? takeFirst(friendId, data) : take(friendId, data);
        if (first || got) markReadLater(friendId);
        if (first) setChat(friendId, { loading: false, error: null });
        first = false;
        // Kehrt der Dienst sofort leer zurück, nicht im Kreis rasen
        if (!got && Date.now() - started < 1000) await sleep(1500);
      } catch (err) {
        if (loop.stopped) break;
        if (err?.name === 'AbortError') continue;
        if (err?.status === 404) {
          // Werden beide wieder Freunde, beginnt der Verlauf von vorn
          setChat(friendId, { messages: [], hasMore: false, loading: false, gone: true });
          break;
        }
        if (err?.status === 503 && err.code === 'social_unavailable') {
          unavailableSeen();
          setChat(friendId, { loading: false });
          await nap(5000);
          continue;
        }
        trouble(err);
        // Schlägt schon das Öffnen fehl, braucht die Oberfläche den Fehler, sonst bleibt der Chat leer
        setChat(friendId, first ? { loading: false, error: socialErrorText(err) } : { loading: false });
        await nap(Math.max(2000, Math.min(pausedUntil - Date.now(), 30000)));
      }
    }
  })();

  return () => {
    document.removeEventListener('visibilitychange', onHide);
    if (openLoop === loop) closeChat();
    else loop.stopped = true;
  };
}

// ── Freigaben ────────────────────────────────────────────────
// canEdit: true = der Freund darf mitbearbeiten (gemeinsame Playlist), false = nur mithören, undefined = wie bisher
export async function createShare(playlistId, friendId, canEdit) {
  const data = await act('/shares', { method: 'POST', body: { playlistId, friendId: ok(friendId), ...(canEdit === undefined ? {} : { canEdit }) } });
  await refreshLists();
  return data?.share || data;
}
// Rolle einer eigenen Freigabe ändern: mitwirkend oder nur mithören
export async function setShareRole(shareId, canEdit) {
  const data = await act(`/shares/${ok(shareId)}`, { method: 'PUT', body: { canEdit: Boolean(canEdit) } });
  await refreshLists();
  return data?.share || data;
}
// Wer an einer Playlist beteiligt ist („Geteilt mit“): { owner: { id, name, me }, members: [{ id, name, canEdit, added, me, shareId? }] }.
// 404 heißt: nicht geteilt und nicht die eigene (oder ein älterer Dienst ohne die Route).
export const playlistMembers = (playlistId) => act(`/playlists/${ok(playlistId)}/members`);
export const PLAYLIST_MEMBERS_CHANGED = 'app:playlist-members';
// Nach dem Hinzufügen zu einer Playlist, die ein Freund mit mir teilt: dem Dienst melden, damit „Geteilt mit“ zählt,
// wer wie viele Titel beigetragen hat. Bei eigenen und ungeteilten Playlists passiert nichts; Fehler bleiben still.
export function noteAdded(playlistId, count) {
  if (!count || !snapshot.shares.incoming.some((share) => share.playlistId === playlistId && share.canEdit)) return;
  act(`/playlists/${ok(playlistId)}/added`, { method: 'POST', body: { count: Math.min(500, count) } })
    .then(() => window.dispatchEvent(new CustomEvent(PLAYLIST_MEMBERS_CHANGED, { detail: playlistId })))
    .catch(() => {});
}
export async function revokeShare(shareId) {
  const data = await act(`/shares/${ok(shareId)}`, { method: 'DELETE' });
  await refreshLists();
  return data;
}

// ── Hinweis zum Klartext beim ersten Öffnen (je Konto) ───────
const NOTICE_KEY = 'musikapp.chatNoticeSeen';
export function chatNoticeSeen(account) {
  try {
    return Boolean(account) && localStorage.getItem(`${NOTICE_KEY}.${account}`) === '1';
  } catch {
    return false;
  }
}
export function markChatNoticeSeen(account) {
  try {
    localStorage.setItem(`${NOTICE_KEY}.${account}`, '1');
  } catch {
    // Ohne Speicher kommt der Hinweis beim nächsten Start wieder
  }
}

// ── Takt ─────────────────────────────────────────────────────
let listWatchers = 0;
export function watchLists() {
  listWatchers += 1;
  refreshLists();
  replan();
  let released = false;
  return () => {
    if (released) return;
    released = true;
    listWatchers -= 1;
  };
}

export function startSocial() {
  let stopped = false;
  let badgeAt = 0;
  let checkAt = 0;

  const tick = (force = false) => {
    if (stopped || document.hidden || Date.now() < pausedUntil) return;
    const now = Date.now();
    if (snapshot.available === false) {
      if (force || now - checkAt >= (everAvailable ? RETURN_MS : RECHECK_MS)) {
        checkAt = now;
        refreshUnread();
      }
      return;
    }
    if (snapshot.available === null && now - checkAt < 10000 && !force) return;
    if (force || now - badgeAt >= BADGE_MS || snapshot.available === null) {
      badgeAt = checkAt = now;
      refreshUnread();
    }
    if (listWatchers > 0 && snapshot.available === true && (force || now - listsAt >= LISTS_MS)) refreshLists();
  };
  // Schläft bis zum nächsten Termin (takt.js) statt alle drei Sekunden nachzusehen; im Hintergrund gibt es keinen
  const nextIn = () => {
    if (document.hidden) return null;
    const now = Date.now();
    const due = snapshot.available === false ? checkAt + (everAvailable ? RETURN_MS : RECHECK_MS) : snapshot.available === null ? checkAt + 10000 : Math.min(badgeAt + BADGE_MS, listWatchers > 0 ? listsAt + LISTS_MS : Infinity);
    return Math.max(due, pausedUntil) - now;
  };
  const takt = createTakt({ nextIn, tick });
  replan = takt.plan;
  // Kommt das Fenster zurück, ist der Stand sofort fällig (außer der Dienst fehlt: dann bleibt es beim Takt)
  const onVisibility = () => {
    if (document.hidden) abortAll();
    else tick(snapshot.available !== false);
    takt.plan();
  };
  document.addEventListener('visibilitychange', onVisibility);
  // Das Netz ist zurück: nicht bis zum Ende einer minutenlangen Pause warten
  const onReturn = (event) => {
    if (event.type === 'app:reachability' && event.detail !== true) return;
    if (!pausedUntil && snapshot.available !== false) return;
    healthy();
    tick(true);
    takt.plan();
  };
  window.addEventListener('online', onReturn);
  window.addEventListener('app:reachability', onReturn);
  tick(true);
  takt.plan();

  return () => {
    stopped = true;
    replan = () => {};
    takt.stop();
    document.removeEventListener('visibilitychange', onVisibility);
    window.removeEventListener('online', onReturn);
    window.removeEventListener('app:reachability', onReturn);
    abortAll();
    closeChat();
    listWatchers = 0;
    limited = false;
    listsAt = 0;
    healthy();
    unsure.clear();
    unavailableCount = 0;
    unavailableAt = 0;
    everAvailable = false;
    snapshot = initial();
    listeners.forEach((listener) => listener());
  };
}

// Für jam.js: derselbe Weg zum Dienst (Aktion mit Fehlertext, stille Abfrage, Long-Poll mit eigenem Abbruch)
export { act as socialAct, quiet as socialQuiet, request as socialRequest };
