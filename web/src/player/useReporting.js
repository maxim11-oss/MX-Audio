// Meldungen an Jellyfin: Start, Fortschritt, Ende, gehörte Zeit, Nachmelden nach Ausfall, Fenster schließen
import { useCallback, useEffect } from 'react';
import { api, isNative, reachability } from '../api.js';
import { heardEnough } from '../heard.js';
import { announceHeard } from '../heardPlays.js';
import { isQuiet, noteEnd } from '../taste.js';
import { createListened, playedSeconds, reportOnClose } from '../listen.js';
import { laterReport } from './storage.js';
import { flushReports, temporary } from './offlineReports.js';

// Wer länger als so viel pausiert, hat die Wiedergabe für Jellyfin beendet; beim Weiterhören beginnt eine neue
export const PAUSE_STOP_MS = 60000;
// So lange darf nach dem Ende eines Titels der nächste auf sich warten lassen
export const END_STOP_MS = 3000;

// Jellyfin zählt eine Wiedergabe beim Anfang. Kam der schon an, und fiel das Netz erst danach aus, meldet die App später nur
// noch das Ende (offlineReports.js, started), sonst zählte der Titel doppelt.
const afterStart = (heard, body) => (heard?.begun ? { ...body, started: true } : body);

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
    const played = playedSeconds({ listened, position: seconds, length, finished });
    const counts = heardEnough(played, length);
    const at = event === 'stop' && counts ? Math.max(seconds, listened) : seconds;
    // Lief der Titel in einer Jam oder privat, prägt er die Empfehlungen nicht (taste.js)
    return { counts, taste: { played, length, counts, quiet: Boolean(tracked && listen.current.quiet) }, body: { itemId: item.id, positionMs: event === 'stop' && !counts ? 0 : Math.round(at * 1000), paused } };
  }, []);
  // keep: Pause lang genug für ein eigenes Ende. Die gehörte Zeit bleibt dann stehen, damit der Rest nach dem
  // Weiterhören dazugezählt wird (sonst zählte ein Titel mit längerer Pause nie).
  const report = useCallback((event, item, paused = false, finished = false, keep = false) => {
    if (item.spotify || item.local) return;
    if (event === 'start') {
      // Neue Wiedergabe: neue Hörzeit. Nach einer langen Pause desselben Titels läuft die alte weiter.
      if (keepListen.current === item.id && listen.current?.id === item.id) listen.current.listened.jump();
      else listen.current = { id: item.id, listened: createListened(), quiet: isQuiet() };
      keepListen.current = null;
      // Weiß Jellyfin von diesem Anfang? Offen, bis die Antwort da ist
      listen.current.begun = undefined;
    }
    const heard = listen.current?.id === item.id ? listen.current : null;
    const { counts, body, taste } = reportBody(event, item, paused, finished);
    if (event === 'stop') {
      if (!keep || counts) noteEnd(item, taste);
      if (keep && !counts) keepListen.current = item.id;
      else {
        keepListen.current = null;
        if (listen.current?.id === item.id) listen.current = null;
      }
    }
    // Offline gehört: Das Ende merkt sich die App und meldet es nach, sobald Jellyfin wieder da ist (dann scrobbelt
    // es auch). Zwischenstände offline zählen nicht.
    if (reachability() === false) {
      if (event === 'start') heard.begun = false;
      if (event === 'stop') laterReport(afterStart(heard, body));
      return;
    }
    // Ein neuer Start wartet auf das Ende davor (Wiederholung desselben Titels): Jellyfin soll Ende und Anfang in der
    // richtigen Reihenfolge sehen
    // Begann der Titel im Funkloch, fehlt Jellyfin der Anfang: vor dem Ende nachreichen, sonst zählte er nicht
    const send = async () => {
      if (event === 'stop' && counts && heard?.begun === false) {
        await api('/music/report/start', { method: 'POST', body: { ...body, positionMs: 0 } });
        heard.begun = true;
      }
      return api(`/music/report/${event}`, { method: 'POST', body });
    };
    const job = (event === 'start' && pendingStop.current ? pendingStop.current.then(send) : send())
      // Angekommen und von Jellyfin angenommen (der Server meldet Fehler ehrlich zurück): Erst jetzt zählt die offene
      // Album- oder Playlistseite den Titel mit (heardPlays.js)
      .then(() => {
        if (event === 'start') heard.begun = true;
        if (event === 'stop' && counts) announceHeard(item.id);
      })
      .catch((err) => {
        if (event === 'start') heard.begun = false;
        // Keine Antwort oder Jellyfin gerade weg: später nachmelden, sonst fehlt der Titel in Verlauf und Last.fm
        if (event === 'stop' && temporary(err?.status)) laterReport(afterStart(heard, body));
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
      const { body, taste } = reportBody('stop', item);
      noteEnd(item, taste);
      const heard = listen.current?.id === item.id ? listen.current : null;
      const later = (missed) => laterReport(afterStart(heard, missed));
      if (reachability() === false) later(body);
      else reportOnClose(body, { native: isNative, send: (url, init) => fetch(url, init), later });
    };
    window.addEventListener('pagehide', onClose);
    return () => {
      window.removeEventListener('pagehide', onClose);
      clearTimeout(pauseTimer.current);
    };
  }, [reportBody]);
  // Nachgemeldet wird je Titel Start und Ende, damit Jellyfin eine ganze Wiedergabe sieht
  useEffect(() => {
    let active = true;
    const flush = () => flushReports(
      (event, body) => api(`/music/report/${event}`, { method: 'POST', body }),
      announceHeard,
      () => active && reachability() !== false
    );
    queueMicrotask(flush);
    // Ein 502 kann auch ohne Netzwechsel verschwinden.
    const timer = setInterval(flush, 60000);
    window.addEventListener('app:reachability', flush);
    window.addEventListener('online', flush);
    window.addEventListener('pageshow', flush);
    return () => {
      active = false;
      clearInterval(timer);
      window.removeEventListener('app:reachability', flush);
      window.removeEventListener('online', flush);
      window.removeEventListener('pageshow', flush);
    };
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
