import { useSyncExternalStore } from 'react';
import { socialAct, socialQuiet, socialRequest, socialErrorText } from './social.js';
import { clockOffset } from './jamSync.js';
import { notice } from './toast.js';
import { sleep } from './util.js';

// Jam (gemeinsam hören, social/jam.js): Store und Aktionen. Wer in einer Jam ist, hält einen Long-Poll offen;
// JamBridge (Jam.jsx) verbindet den Stand mit dem Player (Gastgeber: Wünsche einreihen und melden, Gäste: mitspielen).
//   useJam()        { available, jam, open, offset, busy }   available: null offen, false = Dienst ohne Jam
//   refreshJam()    eigene Jam und offene Jams der Freunde holen (Connect-Fenster)
//   startJam()  joinJam(id)  leaveJam()  wishTrack(track)  reportJam(now, taken)

let state = { available: null, jam: null, open: [], offset: 0, busy: false };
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

// Gemerkt, solange man in einer Jam ist: Nur dann fragt die App beim Start nach (resumeJam), sonst erst im Connect-Fenster
const KEY = 'musikapp.jam';
function remember(jam) {
  try {
    if (jam) localStorage.setItem(KEY, jam.id);
    else localStorage.removeItem(KEY);
  } catch {
    // ohne Speicher eben ohne Fortsetzen nach dem Neustart
  }
}
export function resumeJam() {
  let id;
  try {
    id = localStorage.getItem(KEY);
  } catch {
    return;
  }
  if (id) refreshJam();
}

// Neuer Stand der eigenen Jam (oder null); startet bzw. beendet den Long-Poll
function take(jam) {
  remember(jam);
  const patch = { jam: jam || null, available: true };
  if (jam?.serverTime) patch.offset = clockOffset(jam.serverTime, Date.now());
  set(patch);
  if (jam) ensureLoop();
}

export async function refreshJam() {
  const data = await socialQuiet('/jam');
  // Ein älterer Dienst kennt /jam nicht: dann bleibt die Funktion verborgen
  if (!data) {
    if (state.available === null) set({ available: false });
    return;
  }
  set({ open: Array.isArray(data.open) ? data.open : [] });
  take(data.jam);
}

async function action(run, fallback) {
  if (state.busy) return null;
  set({ busy: true });
  try {
    const data = await run();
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

// Nur der Gastgeber: was läuft, und welche Wünsche er übernommen hat
export async function reportJam(now, taken = []) {
  const jam = state.jam;
  if (!jam?.isHost) return;
  try {
    const data = await socialAct(`/jams/${jam.id}/now`, { method: 'PUT', body: { now, taken } });
    if (state.jam?.id === jam.id) take(data?.jam);
  } catch (err) {
    if (err?.status === 404) gone(jam);
  }
}

function gone(jam) {
  if (state.jam?.id !== jam.id) return;
  remember(null);
  set({ jam: null });
  notice(jam.isHost ? 'Die Jam ist vorbei.' : `Die Jam von ${jam.host.name} ist vorbei.`, 3000);
}

// Long-Poll: läuft, solange eine Jam besteht, auch bei verstecktem Fenster (die Musik läuft ja weiter)
let loop = null;
function ensureLoop() {
  if (loop) return;
  const me = { stopped: false };
  loop = me;
  (async () => {
    let failures = 0;
    while (!me.stopped && state.jam) {
      const jam = state.jam;
      const started = Date.now();
      try {
        const data = await socialRequest(`/jams/${jam.id}/wait?v=${jam.version}`, { timeout: 40000 });
        failures = 0;
        if (state.jam?.id !== jam.id) continue;
        if (!data?.jam) {
          gone(jam);
          break;
        }
        take(data.jam);
        if (Date.now() - started < 300 && data.jam.version === jam.version) await sleep(1000);
      } catch (err) {
        // Inzwischen in einer anderen Jam: Für sie weiter warten, sonst bekäme sie keine Neuigkeiten mehr
        if (state.jam?.id !== jam.id) continue;
        if (err?.status === 404) {
          gone(jam);
          break;
        }
        failures += 1;
        await sleep(Math.min(30000, 2000 * 2 ** Math.min(failures, 4)));
      }
    }
    if (loop === me) loop = null;
  })();
}

// Beim Abmelden: alles vergessen
export function resetJam() {
  if (loop) loop.stopped = true;
  loop = null;
  set({ available: null, jam: null, open: [], offset: 0, busy: false });
}
