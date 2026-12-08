// Störungen bei der Wiedergabe (playTrouble.js): hängt ein Titel oder meldet das Element einen Fehler
import { useEffect } from 'react';
import { reachability, streamUrl } from '../api.js';
import { dropBroken, isDownloaded } from '../offline.js';
import { STALL_MS, nextPlayable, nextStep, troubleKind } from '../playTrouble.js';
import { notice } from '../toast.js';

export function useTrouble(R, p) {
  const { audioRef, vid, srcTurn, trouble, trackRef } = R;
  const { setPlaying, setError, setIndex, queue, index, repeat, next, reload } = p;
  // ── Störungen (playTrouble.js) ──
  const bufferedEnd = (audio) => (audio.buffered.length ? audio.buffered.end(audio.buffered.length - 1) : 0);
  // Hängt ein Titel, ohne dass noch Daten kommen und ohne dass der Browser einen Fehler meldet, gilt das als Störung
  const watchStall = (audio) => {
    const t = trouble.current;
    clearTimeout(t.stall);
    if (!t.wants || t.run) return;
    const before = bufferedEnd(audio);
    const turn = srcTurn.current;
    t.stall = setTimeout(() => {
      if (audio !== audioRef.current || turn !== srcTurn.current || !t.wants || audio.readyState > 2 || audio.error || vid.current.owns) return;
      if (bufferedEnd(audio) > before) watchStall(audio);
      else troubled(2);
    }, STALL_MS);
  };
  const troubled = async (code) => {
    const audio = audioRef.current;
    const item = trackRef.current;
    const t = trouble.current;
    clearTimeout(t.timer);
    clearTimeout(t.stall);
    if (!item) return;
    // Angehalten heißt auch wirklich angehalten: Sonst hielte der nächste Druck auf Play das Element für laufend
    const halt = (text) => {
      Object.assign(t, { run: null, wants: false });
      audio.pause();
      setPlaying(false);
      setError(text);
    };
    const after = (delay, run) => {
      t.run = () => {
        clearTimeout(t.timer);
        t.run = null;
        if (trackRef.current?.id === item.id && audioRef.current === audio && t.wants) run();
      };
      t.timer = setTimeout(() => t.run?.(), delay);
    };
    // Spielt die heruntergeladene Kopie nicht, ist sie kaputt: verwerfen (sie lädt neu) und gleich vom Server spielen
    const localCopy = (audio.getAttribute('src') || '').startsWith('blob:');
    if (localCopy && code !== 2) {
      dropBroken(item.id);
      if (t.wants && reachability() !== false) return after(0, () => reload(item.id));
    }
    // Ohne Verbindung spielt nur Heruntergeladenes: dorthin springen, wenn es noch etwas gibt
    if (reachability() === false && !isDownloaded(item.id) && t.wants) {
      const at = nextPlayable(queue, index, (q) => q && isDownloaded(q.id), repeat === 'all');
      if (at >= 0) {
        setError(`„${item.name}“ ist nicht heruntergeladen.`);
        return after(600, () => setIndex(at));
      }
    }
    let kind = 'network';
    if (code !== 2 && !localCopy) {
      const turn = srcTurn.current;
      const status = await fetch(streamUrl(item.id), { headers: { Range: 'bytes=0-0' }, signal: AbortSignal.timeout(8000) })
        .then((res) => {
          res.body?.cancel().catch(() => {});
          return res.status;
        })
        .catch(() => null);
      if (trackRef.current?.id !== item.id || turn !== srcTurn.current || audioRef.current !== audio) return undefined;
      kind = troubleKind(code, status);
    }
    const hasNext = index + 1 < queue.length || (repeat === 'all' && queue.length > 1);
    const step = nextStep({ kind, wants: t.wants, tries: t.tries, skips: t.skips, hasNext });
    if (step.action === 'retry') {
      t.tries += 1;
      setPlaying(true);
      setError('Verbindung unterbrochen. Neuer Versuch …');
      return after(step.delay, () => reload(item.id));
    }
    if (step.action === 'skip') {
      t.skips += 1;
      notice(`„${item.name}“ lässt sich nicht abspielen. Weiter mit dem nächsten Titel.`, 4000);
      return after(step.delay, () => next());
    }
    return halt(kind === 'network' ? `„${item.name}“ lädt gerade nicht. Prüf die Verbindung und drück auf Abspielen.` : `„${item.name}“ lässt sich nicht abspielen.`);
  };
  // Ist Jellyfin wieder da, den anstehenden Versuch sofort machen
  useEffect(() => {
    const back = (e) => e.detail === true && trouble.current.run?.();
    window.addEventListener('app:reachability', back);
    return () => window.removeEventListener('app:reachability', back);
  }, []);
  return { watchStall, troubled };
}
