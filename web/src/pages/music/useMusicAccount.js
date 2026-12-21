// Verbindung zu Jellyfin und zum Vergleichsdienst: Status des Kontos, Freunde und ungelesene Nachrichten.
// Die Reihenfolge der Effekte ist dieselbe wie vorher in Music().
import { useCallback, useEffect, useState } from 'react';
import { api } from '../../api.js';
import { refreshDevices } from '../../devices.js';
import { afterFirstScreenIn } from '../../startGate.js';
import { startSocial, useSocialAvailable, useUnread } from '../../social.js';
import { resumePrivateSession } from '../../privateSession.js';
import { resumeJam, resetJam } from '../../jam.js';

export function useMusicAccount(tab, setTab) {
  const [status, setStatus] = useState(null);
  const loadStatus = useCallback(() => {
    api('/music/status').then(setStatus).catch((err) => setStatus({ error: err.message }));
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
  return { status, loadStatus, social, unreadTotal };
}
