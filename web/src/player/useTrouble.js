// Störungen bei der Wiedergabe (playTrouble.js): hängt ein Titel oder meldet das Element einen Fehler
import { useEffect } from 'react';
import { freshStreamUrl, reachability } from '../api.js';
import { checkServer, dropBroken, isDownloaded } from '../offline.js';
import { FROZEN_MS, LOAD_STUCK_MS, STALL_MS, frozenStep, frozenWatch, loadStuckWatch, seekStuckWatch, nextPlayable, nextStep, troubleKind } from '../playTrouble.js';
import { notice } from '../toast.js';
import { convertedIn, localCopyIn } from '../unterwegs/stream.js';

// Zeilen mit diesem Anfang schreibt das Programmfenster ins Systemprotokoll (main.js), damit man später sieht,
// was beim Stillstand los war
const LOG = '[Wiedergabe]';

export function useTrouble(R, p) {
  const { audioRef, vid, srcTurn, trouble, troubledRef, trackRef, contextRef, listen } = R;
  const { playing, setPlaying, setError, setIndex, queue, index, repeat, next, reload } = p;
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
    const localCopy = localCopyIn(audio);
    const converted = convertedIn(audio);
    if (localCopy && code !== 2) {
      dropBroken(item.id);
      if (t.wants && reachability() !== false) return after(0, () => reload(item.id));
    }
    // Mitten im Titel wartet der Player, bis das Netz zurück ist, und spielt an derselben Stelle weiter
    const begun = listen.current?.id === item.id && listen.current.listened.seconds > 1;
    // Ohne Verbindung spielt nur Heruntergeladenes: dorthin springen, wenn es noch etwas gibt
    if (reachability() === false && !isDownloaded(item.id) && t.wants && !begun) {
      const at = nextPlayable(queue, index, (q) => q && isDownloaded(q.id), repeat === 'all');
      if (at >= 0) {
        setError(`„${item.name}“ ist nicht heruntergeladen.`);
        return after(600, () => setIndex(at));
      }
    }
    let kind = 'network';
    if (code !== 2 && !localCopy) {
      const turn = srcTurn.current;
      const wanted = t.wants;
      // Frische Adresse: an Chromiums Zwischenspeicher und am Anfangs-Speicher des eigenen Servers vorbei bis zu Jellyfin
      const status = await fetch(freshStreamUrl(item.id), { headers: { Range: 'bytes=0-0' }, signal: AbortSignal.timeout(8000) })
        .then((res) => {
          res.body?.cancel().catch(() => {});
          return res.status;
        })
        .catch(() => null);
      if (trackRef.current?.id !== item.id || turn !== srcTurn.current || audioRef.current !== audio) return undefined;
      // Während der Nachfrage angehalten: Das bleibt so, ohne Fehlermeldung
      if (wanted && !t.wants) return undefined;
      kind = troubleKind(code, status);
    }
    const hasNext = index + 1 < queue.length || (repeat === 'all' && queue.length > 1);
    const step = nextStep({ kind, wants: t.wants, tries: t.tries, skips: t.skips, hasNext, last: t.last });
    t.last = kind;
    if (step.action === 'retry') {
      t.tries += 1;
      console.warn(`${LOG} „${item.name}“: ${kind === 'network' ? 'Aussetzer' : 'unklarer Fehler'} (Code ${code}), Versuch ${t.tries} in ${step.delay / 1000} s`);
      setPlaying(true);
      setError('Verbindung unterbrochen. Neuer Versuch …');
      // Im Hintergrund schaut sonst niemand nach, ob Jellyfin wieder da ist (offline.js, quiet)
      if (reachability() === false) checkServer();
      // Frisch am Zwischenspeicher von Chromium vorbei: Hing es dort, hinge es sonst gleich wieder
      return after(step.delay, () => reload(item.id, false, true));
    }
    // Die Datei ist da, aber Jellyfin wandelt sie nicht um: Beim nächsten Titel wäre es genauso. Nicht heimlich das
    // Original über Mobilfunk laden, sondern sagen, was hilft.
    if (step.action === 'skip' && kind === 'unclear' && converted?.failed()) {
      return halt('Jellyfin kann Titel gerade nicht fürs Mobilnetz umwandeln. In den Einstellungen unter Wiedergabe hilft „Original“.');
    }
    if (step.action === 'skip') {
      t.skips += 1;
      console.warn(`${LOG} „${item.name}“ lässt sich nicht abspielen (${kind}, Code ${code}, Versuche ${t.tries}): weiter mit dem nächsten Titel`);
      notice(`„${item.name}“ lässt sich nicht abspielen. Weiter mit dem nächsten Titel.`, 4000);
      return after(step.delay, () => next());
    }
    console.warn(`${LOG} „${item.name}“: aufgegeben nach ${t.tries} Versuchen (${kind}, Code ${code})`);
    return halt(kind === 'network' ? `„${item.name}“ lädt gerade nicht. Prüf die Verbindung und drück auf Abspielen.` : `„${item.name}“ lässt sich nicht abspielen.`);
  };
  // Ist Jellyfin wieder da, den anstehenden Versuch sofort machen
  useEffect(() => {
    const back = (e) => e.detail === true && trouble.current.run?.();
    window.addEventListener('app:reachability', back);
    return () => window.removeEventListener('app:reachability', back);
  }, []);

  // Stillstand-Wächter (playTrouble.js), einmal je Sekunde. Zwei Fälle:
  //  frozen:  Daten sind da, die Zeit steht trotzdem (FROZEN_MS) → erst die Audiokette wecken, sonst neu laden
  //  loading: das Deck wartet auf Daten, und es kommt nichts (LOAD_STUCK_MS) → an derselben Stelle neu laden
  // Der Wächter läuft in einem Intervall und braucht immer die aktuelle Fassung von troubled (Warteschlange, Index)
  troubledRef.current = troubled;
  useEffect(() => {
    if (!playing) return undefined;
    let audio = null;
    let at = -1;
    let mode = null;
    let since = 0;
    const timer = setInterval(() => {
      const now = performance.now();
      const deck = audioRef.current;
      const t = trouble.current;
      const state = {
        wants: t.wants,
        retrying: Boolean(t.run),
        video: vid.current.owns,
        paused: deck.paused,
        ended: deck.ended,
        seeking: deck.seeking,
        hasSrc: Boolean(deck.getAttribute('src')),
        readyState: deck.readyState,
        currentTime: deck.currentTime,
        duration: deck.duration,
      };
      const watch = frozenWatch(state) ? 'frozen' : loadStuckWatch(state) ? 'loading' : seekStuckWatch(state) ? 'seeking' : null;
      // Neues Deck, Zeit läuft weiter, anderer Fall oder nichts zu bewachen: von vorn zählen
      if (!watch || deck !== audio || deck.currentTime !== at || watch !== mode) {
        audio = deck;
        at = deck.currentTime;
        mode = watch;
        since = now;
        return;
      }
      const name = trackRef.current?.name || '?';
      const where = `bei ${at.toFixed(1)} von ${Number.isFinite(deck.duration) ? deck.duration.toFixed(1) : '?'} s („${name}“)`;
      const context = contextRef.current;
      const facts = `Kontext ${context?.state ?? 'keiner'}, readyState ${deck.readyState}, networkState ${deck.networkState}, gepuffert bis ${bufferedEnd(deck).toFixed(1)} s, Quelle ${convertedIn(deck) ? 'umgewandelt' : localCopyIn(deck) ? 'heruntergeladen' : 'Server'}`;
      if (mode === 'loading' || mode === 'seeking') {
        if (now - since < LOAD_STUCK_MS) return;
        since = now;
        console.warn(`${LOG} Wartet seit ${LOAD_STUCK_MS / 1000} s auf Daten (${mode}) ${where}: ${facts} → neu laden`);
        troubledRef.current?.(2);
        return;
      }
      if (now - since < FROZEN_MS) return;
      since = now;
      const step = frozenStep(context?.state ?? null);
      console.warn(`${LOG} Zeit steht seit ${FROZEN_MS / 1000} s ${where}: ${facts} → ${step === 'resume' ? 'wecken' : 'neu laden'}`);
      if (step === 'resume') context.resume().catch((err) => console.warn(`${LOG} Wecken gescheitert: ${err?.name || err}`));
      else troubledRef.current?.(2);
    }, 1000);
    return () => clearInterval(timer);
  }, [playing]); // eslint-disable-line react-hooks/exhaustive-deps

  return { watchStall, troubled };
}
