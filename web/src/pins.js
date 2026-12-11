import { useEffect, useState } from 'react';
import { api } from './api.js';
import { startLibrarySync, syncLibrary, librarySyncAt } from './library.js';
import { afterFirstScreenIn } from './startGate.js';

// Angeheftete Alben, Playlists und Künstler (wie bei Spotify): Sie stehen oben in der Bibliothek. Neu Angeheftetes
// kommt unten an, hinter die anderen Angehefteten; die Reihenfolge lässt sich ziehen. Die Liste liegt im Gerät und wird mit dem Jellyfin-Konto
// abgeglichen (syncPins): Wer sich auf einem anderen Gerät mit demselben Konto anmeldet, hat dieselbe Bibliothek.
// Ein Eintrag: { type: 'album' | 'playlist' | 'artist', id, name, imageId, sub }
const KEY = 'musikapp.pins';
const SYNC = 'musikapp.pins.sync'; // { user, at, dirty }: Konto, Stand des Servers, noch nicht hochgeladene Änderung
const CHANGED = 'app:pins-changed';
const LOCAL_CHANGE = 'app:pins-local-change';

function read() {
  try {
    const list = JSON.parse(localStorage.getItem(KEY) || '[]');
    // Alte Einträge tragen im Untertitel ein kaputtes Zeichen statt des Punktes („Playlist � 65 Titel“)
    return Array.isArray(list) ? list.filter((e) => e && e.id && e.type).map((e) => (/\uFFFD/.test(e.sub) ? { ...e, sub: e.sub.replace(/\s*\uFFFD+\s*/g, ' · ') } : e)) : [];
  } catch {
    return [];
  }
}

function store(list) {
  try {
    localStorage.setItem(KEY, JSON.stringify(list));
  } catch {
    // Ohne Speicher gilt die Wahl bis zum Neuladen
  }
  window.dispatchEvent(new CustomEvent(CHANGED, { detail: list }));
}

function readSync() {
  try {
    const state = JSON.parse(localStorage.getItem(SYNC) || '{}');
    return state && typeof state === 'object' ? state : {};
  } catch {
    return {};
  }
}

function writeSync(state) {
  try {
    localStorage.setItem(SYNC, JSON.stringify(state));
  } catch {
    // Dann gleicht der nächste Start eben noch einmal ab
  }
}

// Eine Änderung des Nutzers: merken, dass sie noch zum Konto muss
function write(list) {
  store(list);
  writeSync({ ...readSync(), dirty: true });
  window.dispatchEvent(new Event(LOCAL_CHANGE));
}

export const isPinned = (list, id) => list.some((e) => e.id === id);
// Die Liste ohne React (für offline.js)
export const readPins = read;

export function togglePin(entry) {
  const list = read();
  if (isPinned(list, entry.id)) write(list.filter((e) => e.id !== entry.id));
  else write([...list, { type: entry.type, id: entry.id, name: entry.name, imageId: entry.imageId || null, sub: entry.sub || '' }]);
}

// Die aktuelle Liste; folgt Änderungen aus jeder Ansicht
export function usePins() {
  const [pins, setPins] = useState(read);
  useEffect(() => {
    const changed = (e) => setPins(e.detail);
    window.addEventListener(CHANGED, changed);
    return () => window.removeEventListener(CHANGED, changed);
  }, []);
  return pins;
}

// Favoriten und Heruntergeladen sind immer angeheftet; als Eintrag in der Liste stehen sie erst, wenn man sie
// verschoben hat (sonst ganz oben)
export const SPECIAL_PINS = ['favorites', 'downloads'];
export const isSpecialPin = (id) => SPECIAL_PINS.includes(id);

// Alle Angehefteten in eigener Reihenfolge, Favoriten und Heruntergeladen eingeschlossen (ohne eigenen Platz ganz oben).
// Die Sortierung der übrigen Bibliothek ändert daran nichts.
export function pinOrder(list) {
  const ids = list.map((e) => e.id);
  for (const special of ['downloads', 'favorites']) if (!ids.includes(special)) ids.unshift(special);
  return ids;
}

// Eigene Reihenfolge (Ziehen in der Bibliothek): ids in der gewünschten Reihenfolge
export function setPinOrder(ids) {
  const list = read();
  const byId = new Map(list.map((e) => [e.id, e]));
  const ordered = ids.map((id) => byId.get(id) || (isSpecialPin(id) ? { type: id, id } : null)).filter(Boolean);
  write([...ordered, ...list.filter((e) => !ids.includes(e.id))]);
}

// Einen Platz nach vorn (-1) oder hinten (1), wie Ziehen, aber über das Menü. Favoriten und Heruntergeladen
// zählen mit, auch wenn sie noch keinen eigenen Platz in der Liste haben.
export function movePin(id, delta) {
  const ids = pinOrder(read());
  const at = ids.indexOf(id);
  const to = at + delta;
  if (at === -1 || to < 0 || to >= ids.length) return;
  [ids[at], ids[to]] = [ids[to], ids[at]];
  setPinOrder(ids);
}

// ── Abgleich mit dem Jellyfin-Konto ─────────
// Der Vergleichsdienst am Server hält je Konto eine Liste samt Zeitstempel (Serverzeit). Wer zuletzt etwas
// ändert, gilt, wie bei Spotify: Eine Änderung von diesem Gerät, die noch nicht oben ist, geht vor; sonst
// übernimmt das Gerät die neuere Liste vom Server. Gibt es den Dienst nicht, bleibt alles auf diesem Gerät.

const sameList = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// Die Liste des Servers, danach die Einträge, die nur dieses Gerät kennt (beim ersten Abgleich geht nichts verloren)
export function mergePins(remote, local) {
  const known = new Set(remote.map((e) => e.id));
  return [...remote, ...local.filter((e) => !known.has(e.id))];
}

let syncing = null;
let again = false;

async function push(list, user) {
  const sent = await api('/pins', { method: 'PUT', body: { pins: list } });
  if (!sent?.available) return false;
  // Hat sich die Liste währenddessen weiter geändert, bleibt die Änderung offen und der nächste Lauf holt sie nach
  const unchanged = sameList(read(), list);
  writeSync({ user: sent.user || user, at: sent.updatedAt, dirty: !unchanged });
  if (!unchanged) again = true;
  return true;
}

async function runSync() {
  const remote = await api('/pins');
  if (!remote?.available) return;
  let state = readSync();
  const local = read();

  // Anderes Konto als zuletzt auf diesem Gerät: Die Liste von dort gehört nicht hierher
  if (state.user && state.user !== remote.user) {
    state = { user: remote.user, at: remote.updatedAt, dirty: false };
    writeSync(state);
    store(remote.pins || []);
    return;
  }

  // Erster Abgleich auf diesem Gerät: Server und Gerät zusammenführen
  if (!state.user) {
    const merged = remote.pins ? mergePins(remote.pins, local) : local;
    if (!sameList(merged, local)) store(merged);
    if (remote.pins === null && merged.length === 0) return writeSync({ user: remote.user, at: remote.updatedAt, dirty: false });
    if (remote.pins && sameList(merged, remote.pins)) return writeSync({ user: remote.user, at: remote.updatedAt, dirty: false });
    await push(merged, remote.user);
    return;
  }

  // Eine Änderung von diesem Gerät, die noch fehlt, oder ein Server ohne Liste: hochladen
  if (state.dirty || (remote.pins === null && local.length > 0)) {
    await push(local, remote.user);
    return;
  }
  // Sonst die neuere Liste vom Server übernehmen
  if (remote.pins && remote.updatedAt > (state.at || 0)) {
    writeSync({ user: remote.user, at: remote.updatedAt, dirty: false });
    if (!sameList(remote.pins, local)) store(remote.pins);
  }
}

// Gleicht ab; läuft schon einer, folgt genau ein weiterer danach. Fehler (kein Netz, Dienst weg) bleiben still,
// der nächste Lauf versucht es wieder.
export function syncPins() {
  if (syncing) {
    again = true;
    return syncing;
  }
  syncing = runSync()
    .catch(() => {})
    .finally(() => {
      syncing = null;
      if (again) {
        again = false;
        setTimeout(syncPins, 500);
      }
    });
  return syncing;
}

// Live-Abgleich, solange die App sichtbar ist: Eine Anfrage wartet beim Dienst (/sync/wait), bis ein anderes Gerät
// mit demselben Konto Pins oder Bibliothek ändert, dann gleichen beide sofort ab. Im Hintergrund ruht die Schleife
// (Akku); beim Zurückkehren gleicht visible() ohnehin ab und die Schleife läuft wieder an.
const LIVE_RETRY_MS = 15000; // Dienst oder Netz gerade weg
const LIVE_OLD_SERVICE_MS = 2 * 60 * 1000; // Dienst ohne Live-Route oder gar kein Dienst: alter Zwei-Minuten-Takt
const LIVE_IDLE_MS = 30000; // gemeldete Änderung, aber der Abgleich brachte keinen neuen Stand: nicht im Kreis drehen

function startLiveSync() {
  let stopped = false;
  let running = false;
  let wake = null;
  const pause = (ms) =>
    new Promise((resolve) => {
      const timer = setTimeout(done, ms);
      function done() {
        clearTimeout(timer);
        wake = null;
        resolve();
      }
      wake = done;
    });
  const stamps = () => ({ pins: Number(readSync().at) || 0, library: librarySyncAt() });

  async function loop() {
    if (running || stopped) return;
    running = true;
    try {
      while (!stopped && document.visibilityState === 'visible') {
        const before = stamps();
        let res;
        try {
          res = await api(`/pins/wait?pins=${before.pins}&library=${before.library}`);
        } catch {
          res = null;
        }
        if (stopped) break;
        if (!res) {
          await pause(LIVE_RETRY_MS);
          continue;
        }
        if (!res.available) {
          await pause(LIVE_OLD_SERVICE_MS);
          continue;
        }
        if (!res.changed) continue;
        await Promise.all([syncPins(), syncLibrary()]);
        const after = stamps();
        if (after.pins === before.pins && after.library === before.library) await pause(LIVE_IDLE_MS);
      }
    } finally {
      running = false;
    }
  }

  const onVisible = () => {
    if (document.visibilityState !== 'visible') return;
    // Wartet die Schleife gerade nur ab (Fehler, alter Dienst), sofort neu versuchen
    if (wake) wake();
    loop();
  };
  document.addEventListener('visibilitychange', onVisible);
  window.addEventListener('focus', onVisible);
  // Erst nach dem ersten Bildschirm: Die Dauer-Anfrage hält eine der wenigen Verbindungen zum Server besetzt
  const stopFirst = afterFirstScreenIn(1500, loop);
  return () => {
    stopped = true;
    stopFirst();
    if (wake) wake();
    document.removeEventListener('visibilitychange', onVisible);
    window.removeEventListener('focus', onVisible);
  };
}

// Beim Start, beim Zurückkehren zur App, alle zwei Minuten und kurz nach jeder eigenen Änderung, dazu live (oben)
export function startPinSync() {
  let timer = null;
  const soon = () => {
    clearTimeout(timer);
    timer = setTimeout(syncPins, 800);
  };
  const visible = () => {
    if (document.visibilityState === 'visible') syncPins();
  };
  const stopFirst = afterFirstScreenIn(300, syncPins);
  const every = setInterval(visible, 2 * 60 * 1000);
  window.addEventListener(LOCAL_CHANGE, soon);
  window.addEventListener('focus', visible);
  document.addEventListener('visibilitychange', visible);
  // Die Bibliothek (library.js) hängt am Anheften und gleicht sich im selben Takt ab
  const stopLibrary = startLibrarySync();
  const stopLive = startLiveSync();
  return () => {
    stopLive();
    stopLibrary();
    stopFirst();
    clearTimeout(timer);
    clearInterval(every);
    window.removeEventListener(LOCAL_CHANGE, soon);
    window.removeEventListener('focus', visible);
    document.removeEventListener('visibilitychange', visible);
  };
}
