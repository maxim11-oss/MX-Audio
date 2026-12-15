// Gleicht im Hintergrund die Wunschlisten der eigenen Playlists mit der Bibliothek ab (Logik: jetztDa.js) und sagt
// einmal Bescheid, wenn Titel ergänzt wurden. Läuft nur, solange die App offen ist; am Handy nur, wenn sie vorne ist.
import { api, isNative, reachability } from './api.js';
import { loadPlaylist } from './offline.js';
import { rankedLists } from './warmPlaylists.js';
import { idleLater } from './saveLater.js';
import { openInMusic } from './musicNav.js';
import { noticeAction } from './toast.js';
import { INTERVAL, due, run, summary, target } from './jetztDa.js';

const KEY = 'musikapp.jetztDa';
// Nach dem Start erst später: Der Start, das Vorladen der Playlists und der Dienst am Server haben Vorrang
const START_DELAY = 2 * 60 * 1000;
// Wie oft nachgesehen wird, ob ein Lauf fällig ist (gelaufen wird höchstens alle INTERVAL)
const CHECK_EVERY = 30 * 60 * 1000;
const BREATHER = 400;
const NOTE_MS = 10000;

const readLast = () => {
  try {
    return Number(localStorage.getItem(KEY)) || 0;
  } catch {
    return 0;
  }
};
const writeLast = (at) => {
  try {
    localStorage.setItem(KEY, String(at));
  } catch {
    // Ohne Speicher gilt der Abstand nur bis zum nächsten Start
  }
};

// Am Handy läuft nichts im Hintergrund; am PC darf das Fenster auch verborgen sein
const allowed = () => (!isNative || document.visibilityState === 'visible') && navigator.onLine !== false && reachability() !== false;

const deps = {
  lists: () => rankedLists({ fresh: true }),
  wanted: (id) => api(`/import/lists/${id}`),
  // Der Server hält die Liste vor und fragt Jellyfin nur nach Änderungen (versions.js): kein Komplettabruf
  library: async () => (await api('/music/library')).tracks,
  present: async (id) => new Set(((await loadPlaylist(id))?.Items || []).filter((item) => item.Type === 'Audio').map((item) => item.Id)),
  api,
  stop: () => !allowed(),
  pause: () => new Promise((resolve) => setTimeout(() => idleLater(resolve, 3000, 0), BREATHER)),
};

let running = false;
let held = null; // Hinweis, der wartet, bis die App sichtbar ist (verborgenes Fenster am PC)

function tell(results) {
  const text = summary(results);
  if (!text) return;
  const best = target(results);
  noticeAction(text, 'Öffnen', () => openInMusic({ type: 'playlist', id: best.id, name: best.name }), NOTE_MS);
}

async function tick() {
  if (running || !due(readLast(), Date.now()) || !allowed()) return;
  running = true;
  try {
    const { results, complete } = await run(deps);
    if (complete) writeLast(Date.now());
    for (const entry of results) window.dispatchEvent(new CustomEvent('app:playlists-changed', { detail: { id: entry.id, wanted: true } }));
    if (results.length) {
      if (document.visibilityState === 'visible') tell(results);
      else held = [...(held || []), ...results];
    }
  } catch {
    // Beim nächsten Mal neu
  } finally {
    running = false;
  }
}

let started = false;
// Einmal pro App-Start aufrufen (weitere Aufrufe tun nichts)
export function scheduleJetztDa() {
  if (started || typeof window === 'undefined') return;
  started = true;
  setTimeout(() => {
    idleLater(tick, 10000, 0);
    setInterval(tick, CHECK_EVERY);
  }, START_DELAY);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible') return;
    if (held) {
      const results = held;
      held = null;
      tell(results);
    }
    // Zurück in der App (Handy, Rechner aus dem Ruhezustand): fällig? Dann nicht erst bis zur nächsten Prüfung warten
    if (due(readLast(), Date.now(), INTERVAL)) setTimeout(tick, 5000);
  });
}
