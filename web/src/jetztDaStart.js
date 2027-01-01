// Gleicht im Hintergrund die Wunschlisten der eigenen Playlists mit der Bibliothek ab (Logik: jetztDa.js) und sagt
// einmal Bescheid, wenn Titel ergänzt wurden. Ebenso, wenn etwas da ist, das dieses Konto bei Lidarr angefragt hat
// (requests/mine.js). Läuft nur, solange die App offen ist; am Handy nur, wenn sie vorne ist.
import { api, isNative, reachability } from './api.js';
import { loadPlaylist } from './offline.js';
import { rankedLists } from './warmPlaylists.js';
import { breather, idleLater } from './saveLater.js';
import { storedText, storeText } from './player/storage.js';
import { openInMusic } from './musicNav.js';
import { noticeAction } from './toast.js';
import { loadRequests, markSeen, myRequests } from './requests/mine.js';
import { arrivalNotice, arrived } from './requests/states.js';
import { createNotices } from './requests/notices.js';
import { INTERVAL, due, run, summary, target } from './jetztDa.js';

const KEY = 'musikapp.jetztDa';
// Nach dem Start erst später: Der Start, das Vorladen der Playlists und der Dienst am Server haben Vorrang
const START_DELAY = 2 * 60 * 1000;
// Wie oft nachgesehen wird, ob ein Lauf fällig ist (gelaufen wird höchstens alle INTERVAL)
const CHECK_EVERY = 30 * 60 * 1000;
const NOTE_MS = 10000;
// Eigene Anfragen: kurz nach dem Start, dann alle zehn Minuten. Ohne offene Anfrage kostet das nur einen kurzen Abruf
const REQUESTS_DELAY = 15 * 1000;
const REQUESTS_EVERY = 10 * 60 * 1000;

const readLast = () => Number(storedText(KEY)) || 0;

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
  pause: breather,
};

let running = false;
// Die Hinweise nacheinander, und erst, wenn die App sichtbar ist (am PC kann das Fenster verborgen sein)
const notices = createNotices({ visible: () => document.visibilityState === 'visible', show: (one) => noticeAction(one.text, 'Öffnen', one.open, NOTE_MS), ms: NOTE_MS });

function tell(results) {
  const text = summary(results);
  if (!text) return;
  const best = target(results);
  notices.add({ text, open: () => openInMusic({ type: 'playlist', id: best.id, name: best.name }) });
}

// Was angefragt war und jetzt da ist. Gesehen ist es erst, wenn der Hinweis wirklich stand
const told = new Set();
function tellArrived() {
  const fresh = arrived(myRequests.get()).filter((entry) => !told.has(entry.id));
  const note = arrivalNotice(fresh);
  if (!note) return;
  const ids = fresh.map((entry) => entry.id);
  ids.forEach((id) => told.add(id));
  notices.add({
    text: note.text,
    open: () => (note.view ? openInMusic(note.view) : window.dispatchEvent(new CustomEvent('app:command', { detail: { name: 'go', arg: 'requests' } }))),
    shown: () => markSeen(ids).catch(() => {}),
  });
}
const checkRequests = () => allowed() && loadRequests();

async function tick() {
  if (running || !due(readLast(), Date.now()) || !allowed()) return;
  running = true;
  try {
    const { results, complete } = await run(deps);
    if (complete) storeText(KEY, String(Date.now()));
    for (const entry of results) window.dispatchEvent(new CustomEvent('app:playlists-changed', { detail: { id: entry.id, wanted: true } }));
    tell(results);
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
  myRequests.subscribe(tellArrived);
  setTimeout(() => {
    checkRequests();
    setInterval(checkRequests, REQUESTS_EVERY);
  }, REQUESTS_DELAY);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible') return;
    notices.wake();
    setTimeout(checkRequests, 3000);
    // Zurück in der App (Handy, Rechner aus dem Ruhezustand): fällig? Dann nicht erst bis zur nächsten Prüfung warten
    if (due(readLast(), Date.now(), INTERVAL)) setTimeout(tick, 5000);
  });
}
