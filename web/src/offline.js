import { useEffect, useState } from 'react';
import { cover, isNative, jf, jfRemembered, pingJellyfin, pixels, reachability, setReachable, whenTroubled } from './api.js';
import { store, stored } from './player/storage.js';
import { jellyfinSession } from './native/files.js';
import { toTrack } from './player.jsx';
import { readPins } from './pins.js';
import { afterFirstScreenIn } from './startGate.js';
import { IMAGE_TAG_CHANGED, imageTag, offlineCoverOutdated } from './imageTags.js';
import { audioType, copyState, entryState, reconcileIds } from './downloadCheck.js';
import { backoffDelay, classifyDownloadError, estimateBytes, freeBytes, hasSpace } from './downloadSpace.js';
import { oneVersion } from './sameSong.js';
import { storeAvailable, storeGet, storeGetText, storeList, storePut, storePutText, storeRemove, storeRequestAccess, storeStatus, storeWipe } from './native/store.js';

// ── Offline hören (vor allem am Handy) ───────────────────────
// Heruntergeladen wird über einen Knopf auf Alben und Playlists und von selbst für Favoriten und Angeheftetes
// (im WLAN). Musik und Cover liegen im Cache Storage der Oberfläche, die Liste dazu in localStorage:
//   tracks: { [Id]: { track, bytes, quality } }   – jeder Titel einmal, egal wie oft er vorkommt
//   sets:   { [Schlüssel]: { type, id, name, imageId, sub, ids, manual, auto } }
// Ein Titel bleibt, solange ihn noch eine Sammlung braucht. Abgespielt wird immer die lokale Kopie, wenn es
// eine gibt (schneller, spart Daten); ist Jellyfin nicht erreichbar, antworten Listen aus dem Zwischenspeicher
// (siehe api.js), und nur Heruntergeladenes spielt.

// Am Handy immer da, beim Entwickeln im Browser zum Testen auch. Am PC erst, wenn man es in den Einstellungen
// einschaltet (Offline und Speicher → Herunterladen am PC); vorher gibt es dort keine Pfeile und kein
// „Heruntergeladen“. Bewusst eine veränderliche Bindung (export let): Wer offlineAvailable importiert, sieht nach
// dem Umschalten sofort den neuen Wert, ohne Neuladen. Neu gezeichnet wird über das Ereignis app:offline.
export const offlineOnPcAvailable = !isNative;
const alwaysOffline = isNative || import.meta.env.DEV;
export let offlineAvailable = alwaysOffline || readPcSwitch();
function readPcSwitch() {
  return Boolean(stored('musikapp.offlineSettings', {})?.pc);
}

const AUDIO = 'mx-audio-v1';
const IMAGES = 'mx-images-v1';
const INDEX = 'musikapp.offline';
const SETTINGS = 'musikapp.offlineSettings';
const CHANGED = 'app:offline';
const TRACK_SORT = 'ParentIndexNumber,IndexNumber,SortName';
const hasCaches = typeof caches !== 'undefined';
const key = (kind, id) => `https://offline.mx-audio.local/${kind}/${id}`;

// ── Dieselben Abfragen wie die Ansichten in Music.jsx: So liegen deren Antworten offline im Zwischenspeicher ──
// load… lädt, peek… liefert sofort den zuletzt gespeicherten Stand (oder undefined), damit eine Seite schon steht,
// während der frische Stand noch kommt
const ALBUM = (id) => [[`Items/${id}`], ['Items', { parentId: id, includeItemTypes: 'Audio', sortBy: TRACK_SORT, fields: 'MediaSources' }]];
const PLAYLIST = (id) => [`Playlists/${id}/Items`, { limit: 5000 }];
const FAVORITES = ['Items', { includeItemTypes: 'Audio', recursive: true, isFavorite: true, sortBy: 'SortName', limit: 2000 }];
export const loadAlbum = (id) => Promise.all(ALBUM(id).map(([path, params]) => jf(path, params)));
export const loadPlaylist = (id) => jf(...PLAYLIST(id));
// Derselbe Song auf Single und Album zählt einmal (sameSong.js); die erste Version nach Name steht für ihn
const oneEach = (data) => data && { ...data, Items: oneVersion(data.Items), TotalRecordCount: oneVersion(data.Items).length };
export const loadFavorites = () => jf(...FAVORITES).then(oneEach);
// Alle Favoriten mit jeder Version, für das Herz in player.jsx
export const loadFavoriteVersions = () => jf(...FAVORITES);
export async function peekAlbum(id) {
  const parts = await Promise.all(ALBUM(id).map(([path, params]) => jfRemembered(path, params)));
  return parts.every((part) => part !== undefined) ? parts : undefined;
}
export const peekPlaylist = (id) => jfRemembered(...PLAYLIST(id));
export const peekFavorites = () => Promise.resolve(jfRemembered(...FAVORITES)).then(oneEach);

// ── Einstellungen ──
// Am PC lädt nichts von selbst, solange man es nicht will: Die Favoriten können viele Gigabyte sein
const DEFAULTS = { quality: 'small', auto: isNative, wifiOnly: true, pc: false };
export function offlineSettings() {
  return { ...DEFAULTS, ...stored(SETTINGS, {}) };
}
export function setOfflineSetting(name, value) {
  const next = { ...offlineSettings(), [name]: value };
  // Ohne Speicher gilt die Wahl bis zum Neuladen nicht
  store(SETTINGS, next);
  if (name === 'pc') {
    offlineAvailable = alwaysOffline || Boolean(value);
    if (offlineAvailable) startAuto();
    // Ausgeschaltet: Was schon da ist, bleibt (und spielt weiter lokal), Neues lädt nicht mehr
    else queue = queue.filter((job) => job.busy);
  }
  changed();
  if (name === 'auto' || name === 'wifiOnly' || name === 'pc') scheduleSync(500);
}

// ── Liste der Downloads ──
// Offene Adressen der lokalen Kopien (localAudio)
const urls = new Map();
let index = null;
function load() {
  if (index) return index;
  index = stored(INDEX, null);
  index ??= { tracks: {}, sets: {} };
  dropEmpty();
  return index;
}
// Leere Kopien (downloadCheck.js) gehören nicht in die Liste: Sie stehen als heruntergeladen da und spielen nie. Die
// Titel bleiben in ihren Sammlungen und laden beim nächsten Abgleich neu; bis dahin kommen sie vom Server.
function dropEmpty() {
  for (const [id, entry] of Object.entries(index.tracks)) if (entryState(entry) === 'empty') forget(id);
}
function forget(id) {
  const file = index.tracks[id]?.file;
  delete index.tracks[id];
  const url = urls.get(id);
  if (url) URL.revokeObjectURL(url);
  urls.delete(id);
  if (file) storeRemove(`Audio/${file}`);
  if (hasCaches) caches.open(AUDIO).then((cache) => cache.delete(key('audio', id))).catch(() => {});
}
// Die lokale Kopie spielt nicht (player.jsx): verwerfen und neu laden lassen. true, wenn es eine gab.
export function dropBroken(id) {
  if (!load().tracks[id]) return false;
  forget(id);
  save();
  changed();
  scheduleSync(5000);
  return true;
}
// true, wenn die Liste wirklich gespeichert ist. Ohne Platz für die Liste gälte ein Download nur bis zum nächsten
// Start; deshalb meldet pump() einen Titel erst nach bestätigtem Speichern als fertig (Audit 6).
function save() {
  let ok = true;
  try {
    localStorage.setItem(INDEX, JSON.stringify(index));
  } catch {
    ok = false;
  }
  mirrorIndex();
  return ok;
}
// Was die Ansichten neu zeichnen lässt: Fortschritt, fertige Titel, Einstellungen
let progress = { active: null, done: 0, total: 0 };
let version = 0;
function changed() {
  version += 1;
  window.dispatchEvent(new CustomEvent(CHANGED, { detail: version }));
}

export const isDownloaded = (id) => Boolean(load().tracks[id]);
export const setKey = (type, id) => (type === 'favorites' ? 'favorites' : `${type}:${id}`);

// Stand einer Sammlung: 'none' | 'waiting' | 'loading' | 'done', dazu wie viele Titel schon da sind
export function setState(type, id) {
  const set = load().sets[setKey(type, id)];
  if (!set) return { state: 'none', have: 0, total: 0 };
  const have = set.ids.filter((t) => index.tracks[t]).length;
  const total = set.ids.length;
  if (have >= total && !queue.some((job) => job.sets.has(set.key))) return { state: 'done', have, total, manual: set.manual };
  return { state: progress.active && queue.some((job) => job.sets.has(set.key)) ? 'loading' : 'waiting', have, total, manual: set.manual };
}

// Für Ansichten: zeichnet neu, sobald sich an Downloads oder Erreichbarkeit etwas ändert
export function useOffline() {
  const [, tick] = useState(0);
  useEffect(() => {
    const update = () => tick((n) => n + 1);
    window.addEventListener(CHANGED, update);
    window.addEventListener('app:reachability', update);
    return () => {
      window.removeEventListener(CHANGED, update);
      window.removeEventListener('app:reachability', update);
    };
  }, []);
  return { index: load(), progress, reachable: reachability(), settings: offlineSettings(), noSpace: spaceStop };
}

// ── Lokale Kopien abspielen und zeigen ──
// Adresse der lokalen Kopie eines Titels (oder null). Die letzten paar bleiben offen, ältere gibt die App frei.
export async function localAudio(id) {
  if (!isDownloaded(id)) return null;
  if (urls.has(id)) {
    // Wer zuletzt gebraucht wurde, wird als Letzter freigegeben: Sonst verlöre ein gerade geladener Titel seine Adresse
    const url = urls.get(id);
    urls.delete(id);
    urls.set(id, url);
    return url;
  }
  try {
    const hit = hasCaches ? await (await caches.open(AUDIO)).match(key('audio', id)) : null;
    // Nicht im Speicher der App (nach dem Neuinstallieren): die Kopie im Ordner MX Audio
    const entry = load().tracks[id];
    const blob = hit ? await hit.blob() : entry?.file ? await storeGet(`Audio/${entry.file}`, entry.type || 'audio/mpeg') : null;
    // Nicht (mehr) da oder leer: vom Server spielen und neu laden
    if (!blob || copyState({ bytes: blob.size }) === 'empty') {
      dropBroken(id);
      return null;
    }
    const url = URL.createObjectURL(blob);
    urls.set(id, url);
    while (urls.size > 6) {
      const [old, oldUrl] = urls.entries().next().value;
      URL.revokeObjectURL(oldUrl);
      urls.delete(old);
    }
    return url;
  } catch {
    return null;
  }
}

// Cover: Jedes heruntergeladene Bild liegt zweimal da. Klein (SMALL Pixel) für Listen, damit beim Scrollen keine
// großen Bilder entpackt werden, und scharf (HD Pixel) für Albumköpfe und den großen Player. Ist ein Bild
// heruntergeladen, zeigt die App immer die lokale Kopie (sie kommt ohne Wartezeit).
// Nur das Cover, das auf sein Bild wartet, zeichnet neu (nicht jede Liste): localImage sofort, sonst
// imageReady als Versprechen. Kommt ein schärferes Bild nach, meldet IMAGE_CHANGED das den Covern.
const SMALL = 320;
const HD = 1280;
export const IMAGE_CHANGED = 'app:offline-image';
const imageUrls = new Map();
const imageJobs = new Map();
// images: { [Id]: true (nur klein, aus älteren Versionen) | 2 (klein und scharf) }
// imageTags: { [Id]: ImageTag beim Herunterladen } (nur Playlists)
const staleImage = (data, id) => offlineCoverOutdated(data.imageTags?.[id], imageTag(id));
const variantFor = (id, size) => {
  if (!id || !offlineAvailable) return null;
  const have = load().images?.[id];
  if (!have) return null;
  // Veraltete Kopie: mit Netz das neue Bild von Jellyfin zeigen, ohne Netz lieber das alte als keines
  if (staleImage(load(), id) && reachability() !== false) return null;
  if (pixels(size) <= SMALL) return 'image';
  if (have === 2) return 'image-hd';
  // Noch kein scharfes Bild: das kleine nur, wenn es sonst gar keins gibt
  return reachability() === false ? 'image' : null;
};
export function localImage(id, size) {
  const variant = variantFor(id, size);
  return variant ? imageUrls.get(`${variant}:${id}`) || null : null;
}
export function imageReady(id, size) {
  const variant = variantFor(id, size);
  if (!variant || !hasCaches) return null;
  const k = `${variant}:${id}`;
  if (!imageJobs.has(k)) {
    imageJobs.set(
      k,
      caches
        .open(IMAGES)
        .then((cache) => cache.match(key(variant, id)))
        .then((hit) => hit?.blob())
        .then((blob) => {
          if (!blob) return null;
          const url = URL.createObjectURL(blob);
          imageUrls.set(k, url);
          return url;
        })
        .catch(() => null)
    );
  }
  return imageJobs.get(k);
}

// ── Herunterladen ──
// Die Musik kommt direkt von Jellyfin am Netz der Oberfläche vorbei (am Handy nicht über Capacitors
// eigenes HTTP, das große Dateien als Text durchreichen würde)
const webFetch = (...args) => (window.CapacitorWebFetch || window.fetch)(...args);
function audioUrl(id, quality) {
  const small = 'stream.mp3?audioCodec=mp3&audioBitRate=256000&audioChannels=2&static=false';
  const original = 'stream?static=true';
  const tail = quality === 'original' ? original : small;
  if (!isNative) return `/api/music/jf/Audio/${id}/${tail}`;
  const session = jellyfinSession();
  if (!session) return null;
  return `${session.server}/Audio/${id}/${tail}&api_key=${encodeURIComponent(session.token)}`;
}

// Warteschlange: je Titel ein Auftrag; sets merkt sich, für welche Sammlungen er geladen wird
let queue = [];
let running = 0;
const PARALLEL = 2;
const MAX_FAILS = 6;
let failsInRow = 0;
// Fehlversuche am Stück ohne Erfolg, für die wachsende Wartezeit bis zum nächsten Abgleich (downloadSpace.js)
let retryAttempt = 0;
// Kein Platz mehr: Die Warteschlange hält an (die Titel bleiben darin), bis Platz frei ist oder man es erneut anstößt
let spaceStop = false;
const stopForSpace = () => {
  if (spaceStop) return;
  spaceStop = true;
  changed();
};
// Nach dem Löschen, auf Knopfdruck oder beim nächsten Abgleich: weitermachen; pump() prüft den Platz erneut
function resumeDownloads() {
  if (!spaceStop) return;
  spaceStop = false;
  changed();
  pump();
}
async function freeSpace() {
  try {
    return freeBytes(await navigator.storage?.estimate?.());
  } catch {
    return null;
  }
}

function cellular() {
  const type = navigator.connection?.type;
  return type === 'cellular';
}

const short = new Map(); // Id → Größe des letzten zu kurzen Downloads
async function fetchTrack(job) {
  const { track } = job;
  const quality = offlineSettings().quality;
  const url = audioUrl(track.id, quality);
  if (!url) throw new Error('Nicht bei Jellyfin angemeldet.');
  const res = await webFetch(url, { signal: AbortSignal.timeout(10 * 60 * 1000) });
  if (!res.ok) throw new Error(`Jellyfin meldet ${res.status}`);
  const type = res.headers.get('content-type') || (quality === 'original' ? 'audio/flac' : 'audio/mpeg');
  const blob = await res.blob();
  // Jellyfin meldet auch dann 200, wenn es nichts oder nur den Anfang schickt; ein WLAN mit Anmeldeseite schickt HTML
  if (!audioType(type)) throw new Error('Das ist keine Musik.');
  const state = copyState({ bytes: blob.size, durationMs: track.durationMs, quality });
  if (state === 'empty') throw new Error('Jellyfin hat eine leere Datei geschickt.');
  // Zu kurz: einmal neu versuchen. Kommt genau dieselbe Größe wieder, ist die Datei wirklich so (falsche Längenangabe).
  const seen = short.get(track.id) ?? index.tracks[track.id]?.bytes;
  if (state === 'short' && seen !== blob.size) {
    short.set(track.id, blob.size);
    throw new Error('Der Download ist abgerissen.');
  }
  short.delete(track.id);
  const cache = await caches.open(AUDIO);
  await cache.put(key('audio', track.id), new Response(blob, { headers: { 'Content-Type': type } }));
  return { bytes: blob.size, blob, type, checked: state === 'short' };
}

async function storeImage(id, variant, size) {
  const url = cover(id, size, true);
  if (!url) return false;
  const res = await webFetch(url, { signal: AbortSignal.timeout(60000) });
  if (!res.ok) return false;
  const blob = await res.blob();
  if (!blob.size) return false;
  await (await caches.open(IMAGES)).put(key(variant, id), new Response(blob, { headers: { 'Content-Type': res.headers.get('content-type') || 'image/jpeg' } }));
  return true;
}

// Lädt beide Fassungen; bei einem Bild aus einer älteren Version nur die scharfe nach
async function fetchImage(id) {
  const data = load();
  data.images ??= {};
  if (!id || id.startsWith('https://')) return;
  const stale = staleImage(data, id);
  if (data.images[id] === 2 && !stale) return;
  const tag = imageTag(id);
  try {
    if ((!data.images[id] || stale) && !(await storeImage(id, 'image', SMALL))) return;
    data.images[id] = true;
    if (!(await storeImage(id, 'image-hd', HD))) return;
    data.images[id] = 2;
    if (tag) (data.imageTags ??= {})[id] = tag;
    // Wer das Bild schon zeigt, holt sich die neue Fassung
    for (const variant of ['image', 'image-hd']) {
      const k = `${variant}:${id}`;
      if (imageUrls.has(k)) URL.revokeObjectURL(imageUrls.get(k));
      imageUrls.delete(k);
      imageJobs.delete(k);
    }
    window.dispatchEvent(new CustomEvent(IMAGE_CHANGED, { detail: id }));
  } catch {
    // Ohne Cover spielt die Musik trotzdem
  }
}

// Neue Kennung: ein heruntergeladenes, jetzt veraltetes Cover gleich nachladen
if (typeof window !== 'undefined') {
  window.addEventListener(IMAGE_TAG_CHANGED, (e) => {
    const data = load();
    if (!offlineAvailable || !data.images?.[e.detail] || !staleImage(data, e.detail)) return;
    if (reachability() === false || (offlineSettings().wifiOnly && cellular())) return;
    fetchImage(e.detail).then(save);
  });
}

// Cover aus älteren Versionen (nur 300 Pixel) scharf nachladen, ebenso fehlende Cover geladener Titel und Sammlungen
async function upgradeImages() {
  const data = load();
  data.images ??= {};
  const ids = new Set([
    ...Object.keys(data.images),
    ...Object.values(data.tracks).map((t) => t.track.imageId),
    ...Object.values(data.sets).map((s) => s.imageId),
  ]);
  for (const id of ids) {
    if (!id || (data.images[id] === 2 && !staleImage(data, id))) continue;
    if (reachability() === false || (offlineSettings().wifiOnly && cellular())) return;
    await fetchImage(id);
    save();
  }
}

function pump() {
  while (running < PARALLEL && queue.length) {
    if (reachability() === false || spaceStop) return;
    const job = queue.find((j) => !j.busy);
    if (!job) return;
    // Von selbst geladen wird im Mobilfunk nur, wenn es erlaubt ist; Knopfdruck lädt immer
    if (!job.manual && offlineSettings().wifiOnly && cellular()) return;
    job.busy = true;
    running += 1;
    progress = { ...progress, active: job.track.name };
    changed();
    // Vor dem Laden den Platz prüfen (geschätzte Größe plus Reserve); reicht er nicht, hält alles an
    freeSpace()
      .then((free) => {
        if (!hasSpace({ free, needed: estimateBytes(job.track, offlineSettings().quality) })) {
          job.spaceStop = true;
          throw Object.assign(new Error('Zu wenig Platz'), { name: 'QuotaExceededError' });
        }
        return fetchTrack(job);
      })
      .then(async ({ bytes, blob, type, checked }) => {
        const data = load();
        data.tracks[job.track.id] = { track: job.track, bytes, quality: offlineSettings().quality, type, ...(checked && { checked }) };
        // Eine offene Adresse zeigt noch auf die alte, kaputte Kopie
        urls.delete(job.track.id);
        // Zusätzlich in den Ordner MX Audio, falls erlaubt
        await mirrorTrack(job.track.id, blob, type);
        await fetchImage(job.track.imageId);
        if (!save()) {
          // Liste voll: Der Titel gälte nur bis zum nächsten Start und die Datei läge verwaist da. Zurücknehmen und
          // wie bei fehlendem Platz anhalten.
          forget(job.track.id);
          save();
          throw Object.assign(new Error('Kein Platz für die Download-Liste'), { name: 'QuotaExceededError' });
        }
        progress = { ...progress, done: progress.done + 1 };
        failsInRow = 0;
        retryAttempt = 0;
      })
      .catch((error) => {
        // Kein Platz: nicht jeden weiteren Titel scheitern lassen, sondern anhalten; der Titel bleibt in der Schlange
        if (classifyDownloadError(error) === 'space') {
          job.spaceStop = true;
          stopForSpace();
          return;
        }
        // Nicht geklappt (Server weg): beim nächsten Abgleich neu versuchen
        job.failed = true;
        failsInRow += 1;
        checkServer();
        // Geht gerade gar nichts (Server kann nicht umrechnen), nicht noch hunderte Titel anfragen: Pause bis zum
        // nächsten Abgleich. Laufende Aufträge melden sich noch selbst ab.
        if (failsInRow >= MAX_FAILS) {
          queue = queue.filter((j) => j.busy);
          failsInRow = 0;
          // Von selbst wieder anlaufen, mit wachsender Wartezeit und Zufallsanteil (statt bis zum Abgleich in 30 Minuten)
          scheduleSync(backoffDelay(retryAttempt++));
        }
      })
      .finally(() => {
        job.busy = false;
        // Wegen fehlendem Platz bleibt der Auftrag in der Warteschlange
        if (!job.spaceStop) queue = queue.filter((j) => j !== job);
        else {
          job.spaceStop = false;
          if (running === 1) progress = { ...progress, active: null };
        }
        running -= 1;
        if (!queue.length) progress = { active: null, done: 0, total: 0 };
        changed();
        pump();
      });
  }
}

function enqueue(set, tracks, manual) {
  for (const track of tracks) {
    // Abgerissene Kopien laden neu; bis dahin spielt der vorhandene Anfang
    if (index.tracks[track.id] && entryState(index.tracks[track.id]) === 'ok') continue;
    const existing = queue.find((j) => j.track.id === track.id);
    if (existing) {
      existing.sets.add(set.key);
      existing.manual ||= manual;
    } else {
      queue.push({ track, sets: new Set([set.key]), manual });
      progress = { ...progress, total: progress.total + 1 };
    }
  }
}

// Eine Sammlung festhalten und ihre Titel laden. desc: { type: 'album' | 'playlist' | 'favorites', id, name, imageId, sub }
// refresh: nur auffrischen, was es noch gibt
async function keepSet(desc, { manual = false, auto = false, refresh = false } = {}) {
  const k = setKey(desc.type, desc.id);
  let items;
  if (desc.type === 'album') items = (await loadAlbum(desc.id))[1].Items;
  else if (desc.type === 'playlist') items = (await loadPlaylist(desc.id)).Items;
  else items = (await loadFavorites()).Items;
  const tracks = items.filter((item) => item.MediaType === 'Audio' || item.Type === 'Audio').map(toTrack);
  // Erst jetzt lesen: Während des Ladens kann die Sammlung (oder alles) entfernt worden sein, der Abgleich holte sie sonst zurück
  const data = load();
  const before = data.sets[k];
  if (refresh && !before?.manual) return;
  data.sets[k] = {
    key: k,
    type: desc.type,
    id: desc.id || null,
    name: desc.name || before?.name || '',
    imageId: desc.imageId ?? before?.imageId ?? null,
    sub: desc.sub || before?.sub || '',
    ids: tracks.map((t) => t.id),
    manual: manual || Boolean(before?.manual),
    auto: auto || Boolean(before?.auto),
  };
  save();
  fetchImage(data.sets[k].imageId).then(save);
  enqueue(data.sets[k], tracks, manual);
  // Neu sortiert oder Titel entfernt: was keine Sammlung mehr braucht, fliegt raus
  prune();
  changed();
  pump();
}

// Titel löschen, die keine Sammlung mehr braucht
async function prune() {
  const data = load();
  const used = new Set(Object.values(data.sets).flatMap((s) => s.ids));
  const gone = Object.keys(data.tracks).filter((id) => !used.has(id));
  if (!gone.length) return;
  for (const id of gone) {
    if (data.tracks[id]?.file) storeRemove(`Audio/${data.tracks[id].file}`);
    delete data.tracks[id];
  }
  save();
  queue = queue.filter((j) => used.has(j.track.id));
  if (!hasCaches) return;
  const cache = await caches.open(AUDIO);
  await Promise.all(gone.map((id) => cache.delete(key('audio', id))));
}

// ── Für die Knöpfe ──
export async function downloadSet(desc) {
  try {
    await navigator.storage?.persist?.();
  } catch {
    // Ohne dauerhafte Ablage darf das Handy bei Platzmangel aufräumen
  }
  resumeDownloads();
  return keepSet(desc, { manual: true });
}

export async function removeSet(type, id) {
  const data = load();
  const k = setKey(type, id);
  const set = data.sets[k];
  if (!set) return;
  if (set.auto) set.manual = false;
  else delete data.sets[k];
  save();
  await prune();
  changed();
  // Es ist wieder Platz da: angehaltene Downloads dürfen weiter (pump prüft den Platz erneut)
  resumeDownloads();
}

export async function clearAll() {
  index = { tracks: {}, sets: {} };
  queue = [];
  spaceStop = false;
  progress = { active: null, done: 0, total: 0 };
  save();
  for (const url of urls.values()) URL.revokeObjectURL(url);
  urls.clear();
  if (hasCaches) await Promise.all([caches.delete(AUDIO), caches.delete(IMAGES)]);
  await storeWipe();
  changed();
}

export function usage() {
  const data = load();
  const tracks = Object.values(data.tracks);
  return { count: tracks.length, bytes: tracks.reduce((sum, t) => sum + (t.bytes || 0), 0) };
}

// ── Kopie im Ordner MX Audio (nur Android, mit Zugriff auf alle Dateien) ──
// Die Musik liegt zusätzlich als Datei im Gerätespeicher, dazu index.json mit Titeln und Sammlungen. Löscht man die
// App und installiert sie neu, liest die App den Ordner wieder ein; die Titel spielen ohne neuen Download.
//   mirror: { available, granted, path, busy } für die Einstellungen
let mirror = { available: storeAvailable, granted: false, path: '', busy: false };
// Erst nach dem Einlesen darf die Liste in den Ordner geschrieben werden, sonst überschriebe eine leere Liste
// nach dem Neuinstallieren die gesicherte
let mirrorReady = false;
let mirrorTimer = null;
const extOf = (type) => (/flac/.test(type || '') ? 'flac' : /ogg|opus/.test(type || '') ? 'ogg' : /mp4|aac|m4a/.test(type || '') ? 'm4a' : 'mp3');

export function useFolder() {
  const [, tick] = useState(0);
  useEffect(() => {
    const update = () => tick((n) => n + 1);
    window.addEventListener(CHANGED, update);
    return () => window.removeEventListener(CHANGED, update);
  }, []);
  return mirror;
}

function mirrorIndex() {
  if (!mirror.granted || !mirrorReady) return;
  clearTimeout(mirrorTimer);
  mirrorTimer = setTimeout(() => {
    const data = load();
    storePutText('index.json', JSON.stringify({ v: 1, tracks: data.tracks, sets: data.sets }));
  }, 2000);
}

async function mirrorTrack(id, blob, type) {
  if (!mirror.granted || !mirrorReady || !blob) return;
  const file = `${id}.${extOf(type)}`;
  if (await storePut(`Audio/${file}`, blob)) {
    const entry = load().tracks[id];
    if (entry) entry.file = file;
  }
}

// Zugriff prüfen; bei neuem Zugriff die gesicherte Liste einlesen und vorhandene Downloads nachsichern
async function refreshMirror() {
  if (!storeAvailable) return;
  const status = await storeStatus();
  const wasGranted = mirror.granted;
  mirror = { ...mirror, granted: Boolean(status.granted), path: status.path || '' };
  if (!mirror.granted) {
    changed();
    return;
  }
  if (wasGranted && mirrorReady) return;
  mirror = { ...mirror, busy: true };
  changed();
  try {
    await restoreMirror();
    mirrorReady = true;
    await backfillMirror();
  } finally {
    mirror = { ...mirror, busy: false };
    save();
    changed();
  }
}

// Titel aus dem Ordner übernehmen, die diese Installation noch nicht kennt
async function restoreMirror() {
  const data = load();
  const text = await storeGetText('index.json');
  if (!text) return;
  let saved;
  try {
    saved = JSON.parse(text);
  } catch {
    return;
  }
  const files = new Map((await storeList('Audio')).map((f) => [f.name, f.size]));
  for (const [id, entry] of Object.entries(saved.tracks || {})) {
    if (data.tracks[id] || !entry?.track || !entry.file || !files.has(entry.file)) continue;
    // Auch im Ordner können leere Dateien liegen: nicht zurückholen
    if (copyState({ bytes: files.get(entry.file) ?? 0 }) === 'empty') continue;
    data.tracks[id] = { track: entry.track, bytes: files.get(entry.file), quality: entry.quality, type: entry.type, file: entry.file, ...(entry.checked && { checked: true }) };
  }
  for (const [k, set] of Object.entries(saved.sets || {})) {
    if (!data.sets[k] && Array.isArray(set?.ids)) data.sets[k] = set;
  }
  save();
}

// Was schon im Speicher der App liegt, aber noch nicht im Ordner: Stück für Stück nachsichern
async function backfillMirror() {
  if (!hasCaches) return;
  const data = load();
  const cache = await caches.open(AUDIO);
  for (const [id, entry] of Object.entries(data.tracks)) {
    if (entry.file || !mirror.granted) continue;
    const hit = await cache.match(key('audio', id));
    if (!hit) continue;
    const type = entry.type || hit.headers.get('content-type') || undefined;
    entry.type ||= type;
    await mirrorTrack(id, await hit.blob(), type);
  }
}

// Für die Einstellungen: Android-Seite zum Erlauben öffnen; beim Zurückkehren in die App wird neu geprüft
export const allowFolder = () => storeRequestAccess();

// ── Von selbst: Favoriten und Angeheftetes ──
let syncTimer = null;
function scheduleSync(ms = 15000) {
  clearTimeout(syncTimer);
  syncTimer = setTimeout(syncAuto, ms);
}
async function syncAuto() {
  clearTimeout(syncTimer);
  syncTimer = setTimeout(syncAuto, 30 * 60 * 1000);
  if (!offlineAvailable || reachability() === false) return;
  resumeDownloads();
  const data = load();
  const settings = offlineSettings();
  const wanted = settings.auto ? [{ type: 'favorites', id: null, name: 'Favoriten', sub: 'Automatisch' }, ...readPins().filter((pin) => pin.type === 'album' || pin.type === 'playlist').map((pin) => ({ type: pin.type, id: pin.id, name: pin.name, imageId: pin.imageId, sub: pin.sub }))] : [];
  const wantedKeys = new Set(wanted.map((w) => setKey(w.type, w.id)));
  // Nicht mehr Gewolltes: automatisch geladene Sammlungen ohne Knopfdruck verschwinden
  for (const set of Object.values(data.sets)) {
    if (!set.auto || wantedKeys.has(set.key)) continue;
    if (set.manual) set.auto = false;
    else delete data.sets[set.key];
  }
  save();
  await prune();
  // Auch Sammlungen per Knopf werden aufgefrischt (neue Titel in der Playlist)
  const manual = Object.values(data.sets).filter((s) => s.manual && !wantedKeys.has(s.key));
  for (const desc of wanted) await keepSet(desc, { auto: true }).catch(() => {});
  for (const set of manual) await keepSet(set, { manual: true, refresh: true }).catch(() => {});
  changed();
  await upgradeImages();
}

// ── Ist Jellyfin erreichbar? ──
let checking = null;
export function checkServer() {
  checking ??= pingJellyfin()
    .then((ok) => {
      const was = reachability();
      setReachable(ok);
      if (ok && was === false) {
        pump();
        scheduleSync(3000);
      }
      return ok;
    })
    .finally(() => {
      checking = null;
    });
  return checking;
}

// Abgleich von Liste und Cache Storage (downloadCheck.js reconcileIds). Kopien im Ordner MX Audio (entry.file) gelten
// als vorhanden; localAudio holt sie von dort.
async function reconcile() {
  if (!hasCaches) return;
  const data = load();
  const cache = await caches.open(AUDIO);
  const prefix = key('audio', '');
  const cached = (await cache.keys()).map((request) => request.url).filter((url) => url.startsWith(prefix)).map((url) => url.slice(prefix.length));
  // Was gerade lädt, steht schon im Cache, aber noch nicht in der Liste
  const loading = new Set(queue.filter((job) => job.busy).map((job) => job.track.id));
  const mirrored = Object.entries(data.tracks).filter(([, entry]) => entry?.file).map(([id]) => id);
  const { orphans, missing } = reconcileIds(Object.keys(data.tracks), cached, mirrored);
  const drop = orphans.filter((id) => !loading.has(id));
  await Promise.all(drop.map((id) => cache.delete(key('audio', id))));
  if (!missing.length) return;
  for (const id of missing) forget(id);
  save();
  changed();
  // Die Sammlungen kennen die Titel noch: Der nächste Abgleich lädt sie neu
  scheduleSync(5000);
}

let started = false;
export function startOffline() {
  if (started) return;
  started = true;
  whenTroubled(() => checkServer());
  checkServer();
  // Netz zurück: Haben Downloads zuletzt dauerhaft versagt, läuft der Abgleich nach kurzer, zufälliger Pause wieder an
  window.addEventListener('online', () => {
    checkServer().then((ok) => {
      if (ok && retryAttempt > 0) scheduleSync(backoffDelay(0, { base: 2000 }));
    });
  });
  window.addEventListener('offline', () => setReachable(false));
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible') return;
    checkServer();
    refreshMirror();
  });
  // Der Zugriff auf den Sicherungsordner hat Zeit, bis der erste Bildschirm steht
  afterFirstScreenIn(500, refreshMirror);
  // Liste und Dateien abgleichen (verwaiste löschen, fehlende neu laden), ebenfalls nach dem ersten Bildschirm
  afterFirstScreenIn(4000, () => reconcile().catch(() => {}));
  // Solange Jellyfin fehlt, alle 30 Sekunden nachsehen, sonst alle 5 Minuten
  // Im Hintergrund nur nachsehen, wenn Downloads warten: Jeder Ping weckt das Funkmodul (Akku)
  const quiet = () => document.hidden && !queue.length;
  // Der kurze Takt läuft nur, solange Jellyfin wirklich fehlt
  let missing = null;
  const watch = () => {
    const gone = reachability() === false;
    if (gone && !missing) missing = setInterval(() => !quiet() && checkServer(), 30000);
    else if (!gone && missing) {
      clearInterval(missing);
      missing = null;
    }
  };
  window.addEventListener('app:reachability', watch);
  watch();
  setInterval(() => !quiet() && reachability() !== false && checkServer(), 5 * 60 * 1000);
  if (offlineAvailable) startAuto();
}

// Abgleich von Favoriten, Angeheftetem und Sammlungen per Knopf; am PC erst nach dem Einschalten
let autoStarted = false;
function startAuto() {
  if (autoStarted) return;
  autoStarted = true;
  scheduleSync(10000);
  window.addEventListener('app:pins-changed', () => scheduleSync(2000));
  navigator.connection?.addEventListener?.('change', () => {
    checkServer();
    pump();
  });
}

// Bytes lesbar: "7,1 MB", "1,2 GB"
export function sizeText(bytes) {
  if (bytes >= 1e9) return `${(bytes / 1e9).toLocaleString('de', { maximumFractionDigits: 1 })} GB`;
  return `${Math.round(bytes / 1e6).toLocaleString('de')} MB`;
}
