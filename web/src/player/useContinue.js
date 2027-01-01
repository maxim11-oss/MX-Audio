// „Es geht weiter“: Am Ende der Warteschlange (Wiederholen aus) ähnliche Titel anhängen und weiterspielen.
// Die Entscheidung fällt hier, auf dem spielenden Gerät: Die Fernbedienung (MX Connect) schickt nur „Weiter“.
import { useCallback, useEffect, useRef } from 'react';
import { api, jf } from '../api.js';
import { matchingTracks } from '../recommendations.js';
import { MORE_ASK, moreSeed, pickMore, wantsMore } from '../weiterspielen.js';
import { gentle } from '../taste.js';
import { toTrack } from './track.js';
import { fresh } from '../queueEntries.js';

const related = async (names) => (await api(`/related?${new URLSearchParams(names.map((name) => ['artist', name]))}`, { timeout: 15000 })).related;

// Passende Titel zu dem, was lief. Gibt die Bibliothek dazu nichts her, hilft Jellyfins Mix zum letzten Titel (nur nach Genre).
async function matching(queue, seed) {
  const picked = await matchingTracks(queue, jf, related).catch(() => []);
  if (pickMore(picked, queue, 1).length) return picked;
  return (await jf(`Items/${seed.id}/InstantMix`, { limit: MORE_ASK }))?.Items;
}

export function useContinue(R, p) {
  const { queue, index, repeat, similar, playing, setQueue, setIndex, orderRef } = p;
  // Der jüngste Stand, damit eine Antwort von Jellyfin nicht mit der Reihe von vor dem Laden rechnet
  const now = useRef(p);
  now.current = p;
  // Läuft schon eine Anfrage, bekommt jeder weitere Aufruf dieselbe; failed: für diesen letzten Titel kam nichts
  const running = useRef(null);
  const failed = useRef(null);

  // Hängt an, was passt. Liefert die Stelle des ersten neuen Titels oder -1 (nichts angehängt, nichts zu tun).
  const load = useCallback(() => {
    if (running.current) return running.current;
    const start = now.current;
    if (!wantsMore({ ...start, enabled: start.similar })) return Promise.resolve(-1);
    const seed = moreSeed(start.queue, start.index);
    const tail = start.queue[start.queue.length - 1];
    if (!seed) return Promise.resolve(-1);
    const done = (at) => {
      running.current = null;
      return at;
    };
    running.current = matching(start.queue, seed)
      .then((found) => {
        const latest = now.current;
        // Inzwischen weitergeschaltet, umgebaut oder ausgeschaltet: dann nichts mehr anhängen
        if (!wantsMore({ ...latest, enabled: latest.similar }) || latest.queue[latest.queue.length - 1] !== tail) return done(-1);
        const added = fresh(pickMore(gentle(found), latest.queue).map((item) => ({ ...toTrack(item), radioFrom: seed.name })));
        if (!added.length) {
          failed.current = tail;
          return done(-1);
        }
        const at = latest.queue.length;
        orderRef.current = [...orderRef.current, ...added];
        setQueue((q) => (q[q.length - 1] === tail ? [...q, ...added] : q));
        return done(at);
      })
      .catch(() => {
        // Netz oder Server: still bleiben. Nicht als „nichts Passendes“ merken: Am Titelende gibt es noch einen Versuch
        return done(-1);
      });
    return running.current;
  }, [setQueue, orderRef]);

  // Schon beim Beginn des letzten Titels nachladen: Der nächste steht dann vor dem Ende in der Reihe, und
  // Überblenden und lückenlose Übergänge (useGapless) laufen wie sonst
  useEffect(() => {
    const tail = queue[queue.length - 1];
    if (!playing || failed.current === tail) return;
    if (wantsMore({ enabled: similar, repeat, queue, index })) load();
  }, [playing, similar, repeat, queue, index, load]);

  // Das Ende ist da (Titelende oder „Weiter“) und noch nichts angehängt: jetzt holen und den ersten spielen.
  // auto nach einem Fehlversuch für diesen Titel nicht noch einmal; „Weiter“ von Hand darf es neu versuchen.
  const goOn = useCallback(
    (auto = false) => {
      const tail = now.current.queue[now.current.queue.length - 1];
      if (auto && failed.current === tail) return;
      load().then((at) => {
        if (at >= 0 && now.current.index === at - 1) setIndex(at);
      });
    },
    [load, setIndex]
  );
  return { goOn };
}
