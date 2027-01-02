import { api } from './api.js';
import { createAccountList } from './accountList.js';
import { addToLibrary, drainInbox, libraryList, startLibrary, syncLibrary } from './library.js';
import { onReturn } from './onReturn.js';
import { afterFirstScreenIn } from './startGate.js';
import { createPause } from './takt.js';

// Angeheftete Alben, Playlists und Künstler (wie bei Spotify): Sie stehen oben in der Bibliothek. Neu Angeheftetes
// kommt unten an, hinter die anderen Angehefteten; die Reihenfolge lässt sich ziehen. Die Liste liegt im Gerät und wird mit
// dem Jellyfin-Konto abgeglichen (accountList.js): Wer sich auf einem anderen Gerät mit demselben Konto anmeldet, hat
// dieselbe Bibliothek.
// Ein Eintrag: { type: 'album' | 'playlist' | 'artist', id, name, imageId, sub }
const pins = createAccountList({
  key: 'musikapp.pins',
  load: async () => {
    const answer = await api('/pins');
    return { ...answer, list: answer?.pins };
  },
  save: (list) => api('/pins', { method: 'PUT', body: { pins: list } }),
  // Alte Einträge tragen im Untertitel ein kaputtes Zeichen statt des Punktes („Playlist � 65 Titel“)
  clean: (list) => list.filter((e) => e && e.id && e.type).map((e) => (/\uFFFD/.test(e.sub) ? { ...e, sub: e.sub.replace(/\s*\uFFFD+\s*/g, ' · ') } : e)),
});
const { read, write } = pins;
pins.subscribe((list) => window.dispatchEvent(new CustomEvent('app:pins-changed', { detail: list })));

export const isPinned = (list, id) => list.some((e) => e.id === id);
// Die Liste ohne React (für offline.js)
export const readPins = read;

export function togglePin(entry) {
  const list = read();
  if (isPinned(list, entry.id)) write(list.filter((e) => e.id !== entry.id));
  else {
    write([...list, { type: entry.type, id: entry.id, name: entry.name, imageId: entry.imageId || null, sub: entry.sub || '' }]);
    addToLibrary(entry);
  }
}

// Die aktuelle Liste; folgt Änderungen aus jeder Ansicht
export const usePins = pins.use;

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
export const syncPins = pins.sync;
const syncBoth = () => Promise.all([syncPins(), syncLibrary()]);

// Live-Abgleich, solange die App sichtbar ist: Eine Anfrage wartet beim Dienst (/sync/wait), bis ein anderes Gerät
// mit demselben Konto Pins oder Bibliothek ändert, dann gleichen beide sofort ab. Im Hintergrund ruht die Schleife
// (Akku); beim Zurückkehren läuft sie nach dem Abgleich wieder an.
const LIVE_RETRY_MS = 15000; // Dienst oder Netz gerade weg
const LIVE_OLD_SERVICE_MS = 2 * 60 * 1000; // Dienst ohne Live-Route oder gar kein Dienst: Dort gleicht der Takt ab
const LIVE_IDLE_MS = 30000; // gemeldete Änderung, aber der Abgleich brachte keinen neuen Stand: nicht im Kreis drehen

function startLive() {
  let stopped = false;
  let running = false;
  let live = false; // die letzte Warteanfrage kam an
  const nap = createPause();

  async function loop() {
    if (running || stopped) return;
    running = true;
    try {
      while (!stopped && document.visibilityState === 'visible') {
        const [pinsAt, libraryAt] = [pins.at(), libraryList.at()];
        const res = await api(`/pins/wait?pins=${pinsAt}&library=${libraryAt}`).catch(() => null);
        live = Boolean(res?.available);
        if (stopped) break;
        if (!live) {
          await nap.wait(res ? LIVE_OLD_SERVICE_MS : LIVE_RETRY_MS);
          continue;
        }
        if (!res.changed) continue;
        await syncBoth();
        if (pins.at() === pinsAt && libraryList.at() === libraryAt) await nap.wait(LIVE_IDLE_MS);
      }
    } finally {
      running = false;
      live = false;
    }
  }

  // Erst nach dem ersten Bildschirm: Die Dauer-Anfrage hält eine der wenigen Verbindungen zum Server besetzt
  const stopFirst = afterFirstScreenIn(1500, loop);
  return {
    on: () => live,
    // Wartet die Schleife gerade nur ab (Fehler, alter Dienst), sofort neu versuchen
    resume() {
      nap.wake();
      loop();
    },
    stop() {
      stopped = true;
      stopFirst();
      nap.wake();
    },
  };
}

// Angeheftetes und Bibliothek gleichen sich zusammen ab: beim Start, beim Zurückkehren zur App, kurz nach jeder eigenen
// Änderung und live (oben). Alle zwei Minuten nur, was live nicht ankommt: ohne Live-Verbindung alles, sonst eine eigene
// Änderung, die noch nicht oben ist, und die Playlists, die der Server angelegt hat (lokale Abfrage).
export function startPinSync() {
  const live = startLive();
  const tick = () => {
    if (document.visibilityState !== 'visible') return;
    if (!live.on() || pins.state().dirty) syncPins();
    if (!live.on() || libraryList.state().dirty) syncLibrary();
    else drainInbox();
  };
  const every = setInterval(tick, 2 * 60 * 1000);
  const stops = [pins.start(300), startLibrary(), onReturn(() => syncBoth().then(live.resume)), live.stop];
  return () => {
    clearInterval(every);
    for (const stop of stops) stop();
  };
}
