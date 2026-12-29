import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { EASE, MS } from '../motion.js';
import { EASE_OUT, dragToClose } from '../swipe.js';
import { tap } from '../haptics.js';
import { calm } from '../util.js';
import { closeLyrics, measureLyrics, openLyrics } from './lyricsMotion.js';

// Handy, wie bei Finamp: "Songtext" schaltet im Player selbst zwischen großem Cover und kleinem Cover mit dem
// mitlaufenden Songtext darunter um; die Wahl bleibt gemerkt. Das Cover wandert dabei von seiner alten Stelle an die neue.
export function useInlineLyrics(coverBox) {
  const [inlineLyrics, setInlineLyrics] = useState(() => {
    try {
      return localStorage.getItem('musikapp.npLyrics') === 'on';
    } catch {
      return false;
    }
  });
  // Vor dem Umschalten merken, wo das Cover steht: Es wandert danach von dort an seinen neuen Platz
  const flip = useRef(null);
  const toggleLyrics = () => {
    const box = coverBox.current;
    flip.current = box ? { cover: box.getBoundingClientRect(), lyrics: measureLyrics(box.closest('.np')) } : null;
    setInlineLyrics((on) => {
      try {
        localStorage.setItem('musikapp.npLyrics', on ? 'off' : 'on');
      } catch {
        // Ohne Speicher gilt die Wahl bis zum Schließen
      }
      return !on;
    });
  };
  // Songtext ein oder aus: Das Cover wandert von seiner alten Stelle und Größe an die neue
  useLayoutEffect(() => {
    const from = flip.current;
    flip.current = null;
    const node = coverBox.current;
    if (!from || !node || calm()) return;
    const to = node.getBoundingClientRect();
    if (!to.width) return;
    const player = node.closest('.np');
    const field = player.querySelector('.np-inline-lyrics');
    // Das Feld blendet sonst als Ganzes ein (player-phone.css); hier bewegen sich die Zeilen einzeln
    field?.getAnimations().forEach((animation) => animation.cancel());
    const settle = field ? openLyrics(field, from.lyrics) : closeLyrics(player, from.lyrics);
    const move = node.animate(
      [
        { transformOrigin: '0 0', transform: `translate3d(${from.cover.left - to.left}px, ${from.cover.top - to.top}px, 0) scale(${from.cover.width / to.width})` },
        { transformOrigin: '0 0', transform: 'translate3d(0, 0, 0) scale(1)' },
      ],
      { duration: MS.slower, easing: EASE.emph }
    );
    // Bei schnellem Umschalten erst die alte Bewegung lösen, dann das neue Ziel messen.
    return () => {
      move.cancel();
      settle();
    };
  }, [inlineLyrics]);
  return [inlineLyrics, toggleLyrics];
}

// Cover-Karussell am Handy: Streifen mit vorigem, laufendem und nächstem Cover und seine Bewegung beim Titelwechsel.
// stage: Block mit Titel und Künstler (bekommt --swap). Gibt den Streifen, das Ersatz-Cover und die Wisch-Hülle zurück.
export function useCoverCarousel({ track, index, inlineLyrics, stage }) {
  // ── Cover-Karussell am Handy ──
  // Links und rechts vom Cover stehen (außerhalb des Bildes) die Cover des vorigen und nächsten Titels. Beim
  // Wischen folgt der ganze Streifen dem Finger, das Nachbar-Cover kommt also schon mit. Wechselt der Titel
  // (Wischen, Knopf oder von selbst), steht der Streifen einen Platz versetzt und gleitet auf 0: Das alte Cover
  // fährt hinaus, das neue herein. carry: Weg des Fingers beim Loslassen, damit die Bewegung dort weitergeht.
  const strip = useRef(null);
  const carry = useRef(null);
  const shown = useRef(null);
  // Sprung zu einem Titel, der nicht daneben stand: Das alte Cover steht dann als Ersatz im Nachbarplatz
  const [ghost, setGhost] = useState(null);
  const motion = useRef(null);
  // Nur der aktuelle Lauf darf die Nachbar-Cover wieder ausblenden.
  const glide = (node, x, duration) => {
    motion.current?.cancel();
    node.classList.add('moving');
    const run = node.animate(
      [{ transform: `translate3d(${x}, 0, 0)` }, { transform: 'translate3d(0, 0, 0)' }],
      { duration, easing: EASE_OUT }
    );
    motion.current = run;
    run.onfinish = run.oncancel = () => {
      if (motion.current !== run) return;
      motion.current = null;
      node.classList.remove('moving');
      setGhost(null);
    };
  };
  const trackId = track?.id;
  useLayoutEffect(() => {
    const before = shown.current;
    shown.current = track ? { id: track.id, imageId: track.imageId, index: index } : null;
    const from = carry.current;
    carry.current = null;
    const node = strip.current;
    motion.current?.cancel();
    motion.current = null;
    node?.classList.remove('moving');
    setGhost(null);
    if (!before || !track || before.id === track.id || !node || calm()) return;
    const dir = from != null ? (from < 0 ? 1 : -1) : index >= before.index ? 1 : -1;
    // Titel und Künstler kommen aus derselben Richtung
    stage.current?.style.setProperty('--swap', `${dir * 10}px`);
    // Kleines Cover mit Songtext darunter: ohne Nachbarn, das Bild blendet nur über
    if (inlineLyrics) {
      motion.current = node.animate([{ opacity: 0 }, { opacity: 1 }], { duration: MS.base, easing: EASE_OUT });
      return;
    }
    if (before.index !== index - dir) setGhost({ dir, imageId: before.imageId });
    // Der Browser kennt die Breite des Streifens. Wie bei .np-slot bleibt nur der Abstand dazu.
    const start = `calc(${dir * 100}% + ${dir * 24 + (from || 0)}px)`;
    glide(node, start, MS.slow);
  }, [trackId]); // eslint-disable-line react-hooks/exhaustive-deps
  // Wischen über das Cover: Die Geste gibt beim Loslassen ab (swipe.js, handoff). Wechselt der Titel nicht
  // (Ende der Warteschlange, oder Zurück springt nur an den Anfang), federt der Streifen von dort zurück.
  const swipeTo = (go) => (from) => {
    tap();
    carry.current = from ?? null;
    go();
    requestAnimationFrame(() => {
      const left = carry.current;
      carry.current = null;
      if (left == null || calm()) return;
      const node = strip.current;
      if (!node) return;
      glide(node, `${left}px`, MS.base);
    });
  };
  return { strip, ghost, swipeTo };
}

// Ziehen auf dem Handy und am Tablet: Der Player folgt dem Finger nach unten und schließt oder federt zurück (swipe.js).
// live: aktueller Stand der Hauptkomponente, damit der Effekt nicht neu startet.
export function useCloseDrag({ narrow, tablet, hasTrack, stage, scroller, live }) {
  const blocked = '.np-lyrics, input, .np-queue, .np-sound, [role="menu"], .np-mini';
  // Am Tablet passt alles ohne Scrollen auf den Bildschirm und Hochwischen öffnet nichts (die Seitenspalte steht
  // ohnehin daneben bzw. darunter)
  useEffect(() => {
    if (!(narrow || tablet) || !stage.current) return undefined;
    const element = stage.current;
    const dialog = () => element.closest('.np');
    return dragToClose(element, {
      target: dialog,
      exclude: blocked,
      // Herunterziehen schließt nur, wenn der Inhalt ganz oben steht; sonst scrollt man
      enabled: () => !live.current.sheet && (scroller.current?.scrollTop || 0) <= 0,
      scroller: scroller.current,
      onClose: () => live.current.onClose('drag'),
      onUp: narrow ? () => live.current.show('queue') : undefined,
    });
  }, [narrow, tablet, hasTrack]); // eslint-disable-line react-hooks/exhaustive-deps
}

// Die Seite (Songtext, Warteschlange, Klang) am Handy schließt sich per Herunterziehen
export function useSheetDrag({ narrow, sheet, side, live }) {
  useEffect(() => {
    if (!narrow || !sheet || !side.current) return undefined;
    const inner = () => side.current?.querySelector('.np-lyrics, .np-queue, .np-sound');
    return dragToClose(side.current, {
      target: () => side.current,
      exclude: 'input, .queue-grip, [role="menu"]',
      // Die Warteschlange hat ihr eigenes Sheet (queueSheet) mit Rastpunkten
      // Am Kopf und am Griff schließt Ziehen immer, auch wenn der Songtext schon mitgelaufen ist; im Text nur ganz oben
      enabled: (e) => !live.current.queueMode && ((inner()?.scrollTop || 0) <= 0 || Boolean(e.target.closest('.np-sheet-head, .lyrics-grip'))),
      scroller: inner,
      onClose: () => live.current.dropSheet(),
    });
  }, [narrow, sheet]);
}

// Bildschirm anlassen, solange reading gilt
export function useWakeLock(reading) {
  useEffect(() => {
    if (!reading || !navigator.wakeLock) return undefined;
    let lock = null;
    let gone = false;
    navigator.wakeLock
      .request('screen')
      .then((got) => {
        if (gone) got.release().catch(() => {});
        else lock = got;
      })
      .catch(() => {});
    return () => {
      gone = true;
      lock?.release().catch(() => {});
    };
  }, [reading]);
}
