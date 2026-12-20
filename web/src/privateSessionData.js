// Reine Rechnungen zur privaten Sitzung (privateSession.js), ohne Browser, damit sie sich testen lassen

export const SESSION_HOURS = 6;
const HOUR = 60 * 60 * 1000;

// Gespeicherten Stand prüfen: null ohne Sitzung, sonst { until, showNow, showRecent, restore, expired }
// restore: false, wenn beim Start kein Profil erreichbar war; dann stellt das Ende nichts zurück (sonst würde es
// „Hört gerade zeigen“ einschalten, obwohl es vorher aus war)
export function readSession(raw, now = Date.now()) {
  let data;
  try {
    data = typeof raw === 'string' ? JSON.parse(raw) : raw;
  } catch {
    return null;
  }
  if (!data || typeof data !== 'object' || !Number.isFinite(data.until)) return null;
  return { until: data.until, showNow: data.showNow !== false, showRecent: data.showRecent === true, restore: data.restore !== false, expired: data.until <= now };
}

// Neue Sitzung aus dem Profil von vorher. War man schon unsichtbar, bleibt das danach so.
export function beginSession(profile, now = Date.now(), hours = SESSION_HOURS) {
  return { until: now + hours * HOUR, showNow: profile?.showNow !== false, showRecent: profile?.showRecent === true, restore: Boolean(profile) };
}

// Verlängern (erneut eingeschaltet, während sie läuft): die Werte von vorher bleiben
export const extendSession = (session, now = Date.now(), hours = SESSION_HOURS) => ({ ...session, until: now + hours * HOUR });
