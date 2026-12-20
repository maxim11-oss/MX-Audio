// Private Sitzung (wie bei Spotify): Für eine Weile sehen Freunde nicht, was man hört, und Discord zeigt nichts.
// Die App schaltet dafür im Profil „Hört gerade zeigen“ und „Zuletzt gehört zeigen“ aus, merkt sich die Werte von
// vorher und stellt sie nach SESSION_HOURS Stunden oder beim Beenden der Sitzung wieder her. Der Vergleichsdienst
// muss dafür nichts Neues können. Die eigene Statistik zählt weiter (Jellyfin bekommt alles gemeldet).
//
// Gespeichert in localStorage: { until, showNow, showRecent } (Ende in Millisekunden, die Werte von vorher).
// Läuft die Zeit ab, während die App zu ist, stellt sie die Werte beim nächsten Start wieder her.
import { useSyncExternalStore } from 'react';
import { loadMe, saveMe } from './social.js';
import { beginSession, extendSession, readSession, SESSION_HOURS } from './privateSessionData.js';

export { SESSION_HOURS };

const KEY = 'musikapp.privateSession';

const listeners = new Set();
const readStored = () => {
  try {
    return readSession(localStorage.getItem(KEY));
  } catch {
    return null;
  }
};
let current = readStored();
let timer = null;

function put(session) {
  current = session;
  try {
    if (session) localStorage.setItem(KEY, JSON.stringify({ until: session.until, showNow: session.showNow, showRecent: session.showRecent, restore: session.restore }));
    else localStorage.removeItem(KEY);
  } catch {
    // Ohne Speicher gilt die Sitzung bis zum Neuladen
  }
  plan();
  listeners.forEach((listener) => listener());
}

function plan() {
  clearTimeout(timer);
  if (!current) return;
  // setTimeout verträgt höchstens ~24 Tage; die Sitzung ist viel kürzer
  timer = setTimeout(() => endPrivateSession().catch(() => {}), Math.max(0, current.until - Date.now()));
}

export const isPrivate = () => Boolean(current && current.until > Date.now());

export function usePrivateSession() {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => (current && current.until > Date.now() ? current.until : 0)
  );
}

// Einschalten. Ohne Vergleichsdienst gibt es nichts zu verbergen außer Discord; das gilt trotzdem.
export async function startPrivateSession() {
  if (current) {
    put(extendSession(current));
    return;
  }
  let profile = null;
  try {
    profile = (await loadMe()) || null;
  } catch {
    // Dienst nicht erreichbar: nur Discord wird verborgen
  }
  put(beginSession(profile));
  if (!profile) return;
  try {
    await saveMe({ showNow: false, showRecent: false });
  } catch (err) {
    // Nicht verborgen: dann auch keine Sitzung vortäuschen
    put(null);
    throw err;
  }
}

export async function endPrivateSession() {
  const session = current;
  if (!session) return;
  put(null);
  if (!session.restore) return;
  try {
    await saveMe({ showNow: session.showNow, showRecent: session.showRecent });
  } catch {
    // Dienst gerade weg: beim nächsten Start erneut versuchen
    try {
      localStorage.setItem(KEY, JSON.stringify({ until: 0, showNow: session.showNow, showRecent: session.showRecent, restore: true }));
    } catch {
      // nichts zu tun
    }
  }
}

// Beim Start: abgelaufene Sitzung beenden, laufende weiter planen
export function resumePrivateSession() {
  current = readStored();
  if (current?.expired) {
    endPrivateSession().catch(() => {});
    return;
  }
  plan();
}
