// Meldungen an Jellyfin: Start, Fortschritt, Ende, gehörte Zeit, Nachmelden nach Ausfall, Fenster schließen
import { useCallback, useEffect } from 'react';
import { api, isNative, reachability } from '../api.js';
import { heardEnough } from '../heard.js';
import { announceHeard } from '../heardPlays.js';
import { createListened, playedSeconds, reportOnClose } from '../listen.js';
import { stored, store, laterReport, LATER_KEY } from './storage.js';

// Wer länger als so viel pausiert, hat die Wiedergabe für Jellyfin beendet; beim Weiterhören beginnt eine neue
export const PAUSE_STOP_MS = 60000;

export function useReporting(R) {
  const { audioRef, vid, reported, listen, keepListen, pendingStop, pauseTimer } = R;
  // Jellyfin erfährt nur von Titeln aus der eigenen Bibliothek. Läuft das Video, zählt die Stelle im Video,
  // umgerechnet auf die Länge der Datei: Am Ende des Videos steht der Titel am Ende, und die Last.fm- und
  // ListenBrainz-Plugins von Jellyfin scrobbeln ihn wie sonst auch.
  // finished: der Titel lief von selbst bis ans Ende und wird gerade ausgeblendet (die Stelle liegt dann bis zu
  // 12 Sekunden vor dem Ende, zählt aber als durchgehört).
  // Die Meldung zu einem Titel: der Rumpf für Jellyfin und ob der Titel als gehört zählt. Gerechnet wird mit der gehörten
  // Zeit (listen.js), nicht mit der Stelle: Auf 95 % gespult ist nicht gehört.
  const reportBody = useCallback((event, item, paused = false, finished = false) => {
    const audio = audioRef.current;
    const v = vid.current;
    const length = (item.durationMs || 0) / 1000;
    const seconds = v.owns && v.trackId === item.id && v.length ? (Math.min(v.at, v.length) / v.length) * length : audio?.currentTime || 0;
    // Ohne Zähler (kein Start gemeldet) bleibt nur die Stelle
    const tracked = listen.current?.id === item.id;
    const listened = tracked ? listen.current.listened.seconds : seconds;
    // Abgebrochen: 0:00 melden, damit Last.fm und ListenBrainz nicht scrobbeln (heard.js)
    const counts = heardEnough(playedSeconds({ listened, position: seconds, length, finished }), length);
    const at = event === 'stop' && counts ? Math.max(seconds, listened) : seconds;
    return { counts, body: { itemId: item.id, positionMs: event === 'stop' && !counts ? 0 : Math.round(at * 1000), paused } };
  }, []);
  // keep: Pause lang genug für ein eigenes Ende. Die gehörte Zeit bleibt dann stehen, damit der Rest nach dem
  // Weiterhören dazugezählt wird (sonst zählte ein Titel mit längerer Pause nie).
  const report = useCallback((event, item, paused = false, finished = false, keep = false) => {
    if (item.spotify || item.local) return;
    if (event === 'start') {
      // Neue Wiedergabe: neue Hörzeit. Nach einer langen Pause desselben Titels läuft die alte weiter.
      if (keepListen.current === item.id && listen.current?.id === item.id) listen.current.listened.jump();
      else listen.current = { id: item.id, listened: createListened() };
      keepListen.current = null;
    }
    const { counts, body } = reportBody(event, item, paused, finished);
    if (event === 'stop') {
      if (keep && !counts) keepListen.current = item.id;
      else {
        keepListen.current = null;
        if (listen.current?.id === item.id) listen.current = null;
      }
    }
    // Offline gehört: Das Ende merkt sich die App und meldet es nach, sobald Jellyfin wieder da ist (dann scrobbelt
    // es auch). Zwischenstände offline zählen nicht.
    if (reachability() === false) {
      if (event === 'stop') laterReport(body);
      return;
    }
    // Ein neuer Start wartet auf das Ende davor (Wiederholung desselben Titels): Jellyfin soll Ende und Anfang in der
    // richtigen Reihenfolge sehen
    const send = () => api(`/music/report/${event}`, { method: 'POST', body });
    const job = (event === 'start' && pendingStop.current ? pendingStop.current.then(send) : send())
      // Angekommen und von Jellyfin angenommen (der Server meldet Fehler ehrlich zurück): Erst jetzt zählt die offene
      // Album- oder Playlistseite den Titel mit (heardPlays.js)
      .then(() => event === 'stop' && counts && announceHeard(item.id))
      .catch((err) => {
        // Keine Antwort oder Jellyfin gerade weg: später nachmelden, sonst fehlt der Titel in Verlauf und Last.fm
        if (event === 'stop' && (err?.status === 0 || err?.status >= 500)) laterReport(body);
      });
    if (event === 'stop') pendingStop.current = job;
    return job;
  }, [reportBody]);
  // Die laufende Meldung beenden und vergessen: lange Pause, Abgabe an ein anderes Gerät. Beim Weiterhören meldet der
  // Player den Titel neu an.
  const closeSession = useCallback(
    (keep) => {
      clearTimeout(pauseTimer.current);
      const item = reported.current;
      if (!item) return;
      reported.current = null;
      report('stop', item, false, false, keep);
    },
    [report]
  );
  // Fenster zu: Die Meldung muss die Seite überleben (listen.js, reportOnClose)
  useEffect(() => {
    const onClose = () => {
      const item = reported.current;
      if (!item || item.spotify || item.local) return;
      reported.current = null;
      const { body } = reportBody('stop', item);
      if (reachability() === false) laterReport(body);
      else reportOnClose(body, { native: isNative, send: (url, init) => fetch(url, init), later: laterReport });
    };
    window.addEventListener('pagehide', onClose);
    return () => {
      window.removeEventListener('pagehide', onClose);
      clearTimeout(pauseTimer.current);
    };
  }, [reportBody]);
  // Nachgemeldet wird je Titel Start und Ende, damit Jellyfin eine ganze Wiedergabe sieht
  useEffect(() => {
    let running = false;
    const flush = async () => {
      if (running) return;
      running = true;
      try {
        // Eine Meldung nach der anderen; erst wenn sie angekommen ist, verschwindet sie aus der Ablage. Schließt jemand
        // die App mittendrin, geht so nichts verloren.
        for (let body = stored(LATER_KEY, [])[0]; body && reachability() !== false; body = stored(LATER_KEY, [])[0]) {
          try {
            await api('/music/report/start', { method: 'POST', body: { ...body, positionMs: 0 } });
            await api('/music/report/stop', { method: 'POST', body });
            // Nachgemeldet und gezählt (0:00 heißt abgebrochen): auch das zählt die offene Seite gleich mit
            if (body.positionMs > 0) announceHeard(body.itemId);
          } catch (err) {
            // Jellyfin ist wieder weg: beim nächsten Mal weiter. Lehnt es die Meldung selbst ab (Titel gelöscht), fällt sie weg.
            if (!(err?.status >= 400 && err.status < 500)) break;
          }
          store(LATER_KEY, stored(LATER_KEY, []).slice(1));
        }
      } finally {
        running = false;
      }
    };
    flush();
    window.addEventListener('app:reachability', flush);
    return () => window.removeEventListener('app:reachability', flush);
  }, []);
  return { reportBody, report, closeSession };
}

export function useProgressReports(p) {
  const { playing, track, report } = p;
  // Fortschritt alle 10 Sekunden melden, solange etwas läuft
  useEffect(() => {
    if (!playing || !track) return undefined;
    const timer = setInterval(() => report('progress', track), 10000);
    return () => clearInterval(timer);
  }, [playing, track, report]);
}
