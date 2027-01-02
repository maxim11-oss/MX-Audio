// Private Sitzung (wie bei Spotify): Für eine Weile sehen Freunde nicht, was man hört, und Discord zeigt nichts.
// Die App schaltet dafür im Profil „Hört gerade zeigen“ und „Zuletzt gehört zeigen“ aus, merkt sich die Werte von
// vorher und stellt sie nach SESSION_HOURS Stunden oder beim Beenden der Sitzung wieder her. Der Vergleichsdienst
// muss dafür nichts Neues können. Die eigene Statistik zählt weiter (Jellyfin bekommt alles gemeldet), nur die
// Empfehlungen lassen die Zeit aus (taste.js). Damit ist sie auch der Schalter für Gäste am eigenen Gerät.
//
// Gespeichert in localStorage: { until, showNow, showRecent } (Ende in Millisekunden, die Werte von vorher).
// Läuft die Zeit ab, während die App zu ist, stellt sie die Werte beim nächsten Start wieder her.
import { createStore } from './createStore.js';
import { forget, store, storedText } from './player/storage.js';
import { loadMe, saveMe } from './social.js';
import { beginSession, extendSession, readSession, SESSION_HOURS } from './privateSessionData.js';

export { SESSION_HOURS };

const KEY = 'musikapp.privateSession';

const readStored = () => readSession(storedText(KEY));
const session = createStore(readStored());
let timer = null;

const save = ({ until, showNow, showRecent, restore }) => store(KEY, { until, showNow, showRecent, restore });
function put(next) {
  if (next) save(next);
  else forget(KEY);
  session.set(next);
  plan();
}

function plan() {
  clearTimeout(timer);
  if (!session.get()) return;
  // setTimeout verträgt höchstens ~24 Tage; die Sitzung ist viel kürzer
  timer = setTimeout(() => endPrivateSession().catch(() => {}), Math.max(0, session.get().until - Date.now()));
}

const until = (now) => (now && now.until > Date.now() ? now.until : 0);
export const isPrivate = () => Boolean(until(session.get()));
export const usePrivateSession = () => session.use(until);

const NOT_HIDDEN = 'Private Sitzung nicht gestartet: Der Dienst für Freunde hat nicht bestätigt, dass du verborgen bist. Freunde können weiter sehen, was du hörst. Versuch es gleich noch einmal.';

// Die Werte von vorher wieder einstellen
async function showAgain(ended) {
  try {
    await saveMe({ showNow: ended.showNow, showRecent: ended.showRecent });
  } catch {
    // Dienst gerade weg: beim nächsten Start erneut versuchen
    save({ ...ended, until: 0 });
  }
}

// Einschalten. Die Sitzung beginnt erst, wenn der Dienst das Verbergen bestätigt hat; sonst wirft der Aufruf mit einer
// Meldung. Ob der Dienst fehlt oder nur gerade nicht antwortet, lässt sich hier nicht unterscheiden.
export async function startPrivateSession() {
  if (session.get()?.restore) {
    put(extendSession(session.get()));
    return;
  }
  const profile = await loadMe().catch(() => null);
  if (!profile) throw new Error(NOT_HIDDEN);
  // Stehen noch Werte zum Wiederherstellen aus, gelten sie: Das Profil ist dann vielleicht schon verborgen
  const open = readStored();
  const next = beginSession(open?.restore ? open : profile);
  // Endet die App vor der Bestätigung, stellt der nächste Start die Werte wieder her
  save({ ...next, until: 0 });
  const hidden = await saveMe({ showNow: false, showRecent: false }).catch(() => null);
  if (hidden?.showNow !== false || hidden.showRecent !== false) {
    // Vielleicht ging nur die Antwort verloren: zurückstellen, sonst bliebe man ohne Sitzung verborgen
    forget(KEY);
    await showAgain(next);
    throw new Error(NOT_HIDDEN);
  }
  put(next);
}

export async function endPrivateSession() {
  const ended = session.get();
  if (!ended) return;
  put(null);
  if (ended.restore) await showAgain(ended);
}

// Beim Start: abgelaufene Sitzung beenden, laufende weiter planen
export function resumePrivateSession() {
  session.set(readStored());
  if (session.get()?.expired) {
    endPrivateSession().catch(() => {});
    return;
  }
  plan();
}
