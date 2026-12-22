import { useSyncExternalStore } from 'react';
import { socialAct, socialQuiet, socialRequest, socialErrorText } from './social.js';
import { clockOffset, isStale, pace, retryWait } from './jamSync.js';
import { deviceId } from './devices.js';
import { notice } from './toast.js';
import { sleep } from './util.js';

// Jam (gemeinsam hören, social/jam.js): Store und Aktionen. Wer in einer Jam ist, hält einen Long-Poll offen;
// JamBridge (Jam.jsx) verbindet den Stand mit dem Player (Gastgeber: Wünsche einreihen und melden, Gäste: mitspielen).
//   useJam()        { available, jam, open, offset, busy, here }   available: null offen, false = Dienst ohne Jam;
//                   here: auf diesem Gerät gestartet oder beigetreten (andere Geräte des Kontos spielen nicht mit)
//   followHere()    auf diesem Gerät mithören
//   refreshJam()    eigene Jam und offene Jams der Freunde holen (Connect-Fenster)
//   startJam()  joinJam(id)  leaveJam()  wishTrack(track)  reportJam(now, taken)

let state = { available: null, jam: null, open: [], offset: 0, busy: false, here: false };
const listeners = new Set();
function set(patch) {
  state = { ...state, ...patch };
  listeners.forEach((listener) => listener());
}
const subscribe = (listener) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};
export const useJam = () => useSyncExternalStore(subscribe, () => state);
export const jamState = () => state;

// Gemerkt, solange man auf diesem Gerät in einer Jam ist: Nur dann fragt die App beim Start nach (resumeJam), sonst erst im Connect-Fenster
const KEY = 'musikapp.jam';
let hereId = null;
try {
  hereId = localStorage.getItem(KEY);
} catch {
  // ohne Speicher eben ohne Fortsetzen nach dem Neustart
}
function remember(jam) {
  hereId = jam?.id || null;
  try {
    if (jam) localStorage.setItem(KEY, jam.id);
    else localStorage.removeItem(KEY);
  } catch {
    // dann eben nur, solange die App läuft
  }
}
// Beim Start der App: klappt es ohne Netz nicht gleich, noch ein paar Mal
export async function resumeJam() {
  for (const wait of [5000, 15000, 40000]) {
    if (!hereId || state.jam) return;
    if (await refreshJam()) return;
    await sleep(wait);
  }
}

let offsets = []; // Uhrabstand der letzten Antworten
// Neuer Stand der eigenen Jam (oder null); startet bzw. beendet den Long-Poll
function take(jam) {
  if (jam && isStale(state.jam, jam)) return;
  const here = Boolean(jam) && hereId === jam.id;
  if (!jam) remember(null);
  const patch = { jam: jam || null, available: true, here };
  if (jam?.serverTime) {
    // Der kleinste Abstand ist der genaueste: Alles darüber war die Laufzeit der Antwort
    const offset = clockOffset(jam.serverTime, Date.now());
    offsets = [...offsets, offset].slice(-10);
    patch.offset = Math.min(...offsets);
  }
  set(patch);
  if (jam) ensureLoop();
  else stopLoop();
}

export function followHere() {
  if (!state.jam) return;
  remember(state.jam);
  set({ here: true });
}

// Liefert, ob der Dienst geantwortet hat
export async function refreshJam() {
  const data = await socialQuiet('/jam');
  // Ein älterer Dienst kennt /jam nicht: dann bleibt die Funktion verborgen
  if (!data) {
    if (state.available === null) set({ available: false });
    return false;
  }
  set({ open: Array.isArray(data.open) ? data.open : [], available: true });
  // Kennt der Dienst die laufende Jam nicht mehr, entscheidet der Long-Poll (lost), ob sie wieder aufgeht
  if (data.jam || !state.jam) take(data.jam);
  return true;
}

async function action(run, fallback) {
  if (state.busy) return null;
  set({ busy: true });
  try {
    const data = await run();
    // Hier gestartet oder beigetreten: Dieses Gerät spielt mit
    if (data?.jam) remember(data.jam);
    take(data?.jam);
    return data?.jam || null;
  } catch (err) {
    notice(socialErrorText(err) || fallback, 3000);
    return null;
  } finally {
    set({ busy: false });
  }
}

export const startJam = () => action(() => socialAct('/jam', { method: 'POST', body: {} }), 'Die Jam ließ sich nicht starten.');
export const joinJam = (id) => action(() => socialAct(`/jams/${id}/join`, { method: 'POST', body: {} }), 'Beitreten hat nicht geklappt.');
export async function leaveJam() {
  const was = state.jam;
  await action(() => socialAct('/jam', { method: 'DELETE' }), 'Das hat nicht geklappt.');
  if (was && !state.jam) {
    notice(was.isHost ? 'Jam beendet' : 'Jam verlassen', 2000);
    refreshJam();
  }
}

// Einen Titel wünschen (Gastgeber und Gäste); nur Titel aus Jellyfin
export async function wishTrack(track) {
  const jam = state.jam;
  if (!jam || !track || track.spotify || track.local) return;
  try {
    const data = await socialAct(`/jams/${jam.id}/queue`, {
      method: 'POST',
      body: { track: { id: track.id, name: track.name || '', artist: track.artist || '', imageId: track.imageId || null, durationMs: Number.isFinite(track.durationMs) ? Math.round(track.durationMs) : 0 } },
    });
    take(data?.jam);
    notice('Zur Jam hinzugefügt', 1500);
  } catch (err) {
    notice(socialErrorText(err), 3000);
  }
}

// Nur der Gastgeber: was läuft, und welche Wünsche er übernommen hat. claim: Dieses Gerät hat zu spielen begonnen und
// meldet ab jetzt. Liefert false, wenn die Meldung nicht ankam (dann noch einmal).
export async function reportJam(now, taken = [], claim = false) {
  const jam = state.jam;
  if (!jam?.isHost) return true;
  try {
    const data = await socialAct(`/jams/${jam.id}/now`, { method: 'PUT', body: { now, taken, device: deviceId, ...(claim && { claim: true }) } });
    if (state.jam?.id === jam.id) take(data?.jam);
    return true;
  } catch (err) {
    // 404: Der Long-Poll merkt es ebenfalls und öffnet die Jam wieder (lost)
    return err?.status === 404 && state.jam?.id !== jam.id;
  }
}

function gone(jam) {
  if (state.jam?.id !== jam.id) return;
  take(null);
  notice(jam.isHost ? 'Die Jam ist vorbei.' : `Die Jam von ${jam.host.name} ist vorbei.`, 3000);
}

// So lange wartet ein Gast darauf (die App sucht den Dienst nach einem Ausfall erst nach bis zu einer Minute wieder)
const RETURN_MS = 90_000;
// Der Dienst kennt die Jam nicht mehr (404): Er wurde neu gestartet, oder dieses Gerät war lange ohne Netz. Der Gastgeber
// öffnet sie wieder, ein Gast tritt noch einmal bei und wartet dabei nach einer Störung kurz auf den Gastgeber.
async function lost(jam, me, afterTrouble) {
  const until = Date.now() + (afterTrouble && jam.resumable ? RETURN_MS : 0);
  for (;;) {
    try {
      const data = jam.isHost
        ? await socialRequest(`/jams/${jam.id}/now`, { method: 'PUT', body: { resume: true } })
        : await socialRequest(`/jams/${jam.id}/join`, { method: 'POST', body: {} });
      if (me.stopped) return;
      if (data?.jam) return take(data.jam);
    } catch (err) {
      if (me.stopped) return;
      // Kein Netz, Dienst noch nicht da oder zu viele Anfragen: weiter versuchen. Alles andere ist eine Antwort.
      const later = !err?.status || err.status === 429 || err.status >= 500;
      if (!later && (jam.isHost || err.status !== 404 || Date.now() >= until)) return gone(jam);
    }
    await sleep(3000);
    if (me.stopped) return;
  }
}
// Warten, bis die Zeit um ist oder das Netz zurückkommt
const pause = (ms) =>
  new Promise((resolve) => {
    const done = () => {
      clearTimeout(timer);
      window.removeEventListener('online', done);
      window.removeEventListener('app:reachability', done);
      resolve();
    };
    const timer = setTimeout(done, ms);
    window.addEventListener('online', done);
    window.addEventListener('app:reachability', done);
  });

// Long-Poll: läuft, solange eine Jam besteht, auch bei verstecktem Fenster (die Musik läuft ja weiter)
let loop = null;
function stopLoop() {
  if (!loop) return;
  loop.stopped = true;
  loop.abort.abort();
  loop = null;
}
function ensureLoop() {
  if (loop?.id === state.jam.id) return;
  stopLoop();
  const me = { id: state.jam.id, stopped: false, abort: new AbortController() };
  loop = me;
  (async () => {
    let failures = 0;
    let times = [];
    while (!me.stopped && state.jam?.id === me.id) {
      const jam = state.jam;
      // Viele Änderungen kurz nacheinander: nicht für jede sofort wieder anfragen
      const wait = pace(times, Date.now());
      if (wait) {
        await sleep(wait);
        if (me.stopped) return;
      }
      times = [...times, Date.now()].slice(-10);
      const known = state.jam.version;
      try {
        const data = await socialRequest(`/jams/${jam.id}/wait?v=${known}`, { timeout: 40000, signal: me.abort.signal });
        if (me.stopped) return;
        failures = 0;
        if (!data?.jam) return gone(jam);
        take(data.jam);
      } catch (err) {
        if (me.stopped) return;
        if (err?.status === 404) {
          await lost(jam, me, failures > 0);
          failures = 0;
          continue;
        }
        failures += 1;
        await pause(retryWait(failures, err));
      }
    }
  })();
}

// Beim Abmelden: alles vergessen
export function resetJam() {
  stopLoop();
  offsets = [];
  set({ available: null, jam: null, open: [], offset: 0, busy: false, here: false });
}
