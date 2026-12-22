// Verbindung zu Jellyfin und zum Vergleichsdienst: Status des Kontos, Freunde und ungelesene Nachrichten.
// Die Reihenfolge der Effekte ist dieselbe wie vorher in Music().
import { useCallback, useEffect, useState } from 'react';
import { api } from '../../api.js';
import { RETRY } from './loading.jsx';
import { refreshDevices } from '../../devices.js';
import { afterFirstScreenIn } from '../../startGate.js';
import { startSocial, useSocialAvailable, useUnread } from '../../social.js';
import { resumePrivateSession } from '../../privateSession.js';
import { resumeJam, resetJam } from '../../jam.js';

// Zuletzt bekannter Stand „verbunden“: Die Seite steht damit gleich beim Start, statt erst nach der Antwort des
// Servers samt Leiste oben ins Bild zu springen. Die echte Antwort ersetzt ihn kurz darauf.
const LAST = 'musikapp.lastStatus';
function remembered() {
  try {
    const last = JSON.parse(localStorage.getItem(LAST) || 'null');
    return last?.connected ? { connected: true, userName: last.userName || null, remembered: true } : null;
  } catch {
    return null;
  }
}
function remember(status) {
  try {
    if (status?.connected) localStorage.setItem(LAST, JSON.stringify({ connected: true, userName: status.userName || null }));
    else localStorage.removeItem(LAST);
  } catch {
    // ohne Speicher eben wie früher
  }
}

export function useMusicAccount(tab, setTab) {
  const [status, setStatus] = useState(remembered);
  const loadStatus = useCallback(() => {
    api('/music/status')
      .then((next) => {
        remember(next);
        setStatus(next);
      })
      .catch((err) => setStatus({ error: err.message }));
  }, []);
  useEffect(loadStatus, [loadStatus]);
  // Nach der Anmeldung gleich nachsehen, was auf den anderen Geräten des Kontos läuft (devices.js)
  const linked = Boolean(status?.connected);
  // Freunde und Chat: erst nach der Anmeldung starten, sonst bremsen die Fehler vor dem Login die erste Prüfung aus
  // Erst nach dem ersten Bildschirm (startGate.js): Der Chat-Zähler darf ein paar Hundert Millisekunden später kommen
  useEffect(() => {
    if (!linked) return undefined;
    let stop = null;
    const cancel = afterFirstScreenIn(400, () => {
      stop = startSocial();
      // Private Sitzung: abgelaufene beenden (stellt die Sichtbarkeit wieder her), laufende weiter planen
      resumePrivateSession();
      // Läuft noch eine Jam (etwa nach einem Neustart der App), geht es darin weiter
      resumeJam();
    });
    return () => {
      cancel();
      stop?.();
      resetJam();
    };
  }, [linked]);
  const social = useSocialAvailable();
  const unreadTotal = useUnread().total;
  useEffect(() => {
    if (social === false && tab === 'friends') setTab('discover');
  }, [social, tab]);
  useEffect(() => {
    if (linked) refreshDevices();
  }, [linked]);
  // Lehnt Jellyfin den gespeicherten Zugang ab, zeigt der Bereich wieder das Anmeldeformular
  useEffect(() => {
    window.addEventListener('app:jellyfin-rejected', loadStatus);
    return () => window.removeEventListener('app:jellyfin-rejected', loadStatus);
  }, [loadStatus]);
  // Scheiterte schon die Frage nach dem Konto, fragt „Erneut versuchen“ unter der Meldung noch einmal
  const failed = Boolean(status?.error);
  useEffect(() => {
    if (!failed) return undefined;
    window.addEventListener(RETRY, loadStatus);
    return () => window.removeEventListener(RETRY, loadStatus);
  }, [failed, loadStatus]);
  return { status, loadStatus, social, unreadTotal };
}
