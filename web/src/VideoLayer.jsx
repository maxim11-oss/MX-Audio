import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Icon } from './icons.jsx';
import { usePlayerActions, usePlayerValue } from './player.jsx';
import { videoHost } from './youtube.js';

// Wie viele ruhige Bilder nach der letzten Bewegung noch nachgeprüft werden, bevor die Bildschleife ruht
const IDLE_FRAMES = 20;

// Wo ein Platz für das Video gerade zu sehen ist (rechte Spalte, großer Player); der im großen Player geht vor
function findSlot() {
  let best = null;
  for (const slot of document.querySelectorAll('[data-video-slot]')) {
    const box = slot.getBoundingClientRect();
    if (box.width < 40 || box.bottom <= 0 || box.top >= window.innerHeight) continue;
    if (slot.closest('dialog[open]')) return slot;
    best ??= slot;
  }
  return best;
}

// Legt den einen YouTube-Player (youtube.js) über den Platz, an dem das Video erscheinen soll, und folgt ihm
// beim Scrollen und Öffnen des großen Players. Ist kein Platz zu sehen, bleibt das Video als kleines Fenster
// unten rechts stehen: YouTube erlaubt eingebettete Videos nur sichtbar, nie als reinen Ton im Hintergrund.
export default function VideoLayer() {
  const videoActive = usePlayerValue((p) => p.videoActive);
  const { setVideoMode } = usePlayerActions();
  const [mini, setMini] = useState(false);
  const miniRef = useRef(false);

  useEffect(() => {
    const host = videoHost();
    if (!videoActive) {
      if (host.matches(':popover-open')) host.hidePopover();
      miniRef.current = false;
      host.classList.remove('mini');
      return undefined;
    }
    let frame = 0;
    let idle = 0;
    let above = null;
    let last = 'x'; // erster Lauf schreibt oder leert immer
    const watched = new Set();
    const resize = new ResizeObserver(() => kick());
    // Beobachtet genau die aktuellen Plätze; verschwundene werden abgemeldet
    const watch = (...els) => {
      const now = new Set(els.filter(Boolean));
      for (const el of watched) if (!now.has(el)) { watched.delete(el); resize.unobserve(el); }
      for (const el of now) if (!watched.has(el)) { watched.add(el); resize.observe(el); }
    };
    const place = () => {
      const slot = findSlot();
      const dialog = slot?.closest('dialog[open]') || null;
      if (!host.matches(':popover-open')) host.showPopover();
      // Ein später geöffneter großer Player liegt über dem Video; einmal neu zeigen holt es wieder nach oben
      if (dialog !== above) {
        if (dialog) {
          host.hidePopover();
          host.showPopover();
        }
        above = dialog;
      }
      const small = !slot;
      if (small !== miniRef.current) {
        miniRef.current = small;
        host.classList.toggle('mini', small);
        setMini(small);
      }
      let next = '';
      if (!slot) watch();
      if (slot) {
        const box = slot.getBoundingClientRect();
        // Was aus dem scrollenden Bereich herausragt, wird abgeschnitten wie der Platz selbst
        const areaEl = slot.closest('.now-panel-body, .np-stage, .np');
        const area = areaEl?.getBoundingClientRect() || box;
        watch(slot, areaEl);
        const top = Math.max(0, area.top - box.top);
        const bottom = Math.max(0, box.bottom - area.bottom);
        next = `${box.top}|${box.left}|${box.width}|${box.height}|${top}|${bottom}`;
        // Nur schreiben, wenn sich etwas bewegt hat (kein Stil-Schreiben in jedem Bild)
        if (next !== last) {
          Object.assign(host.style, {
            top: `${box.top}px`,
            left: `${box.left}px`,
            width: `${box.width}px`,
            height: `${box.height}px`,
            clipPath: `inset(${top}px 0 ${bottom}px 0 round 8px)`,
          });
        }
      } else if (last !== '') {
        for (const name of ['top', 'left', 'width', 'height', 'clipPath']) host.style[name] = '';
      }
      const moved = next !== last;
      last = next;
      return moved;
    };
    // Nachführen nur bei Anlass (Scrollen, Größenänderung, Umbau der Seite, Animationen): ein Bild-Lauf, der nach
    // ein paar ruhigen Bildern wieder endet. Dazu ein langsamer Zeitgeber als Netz für alles, was keinen Anlass meldet.
    const step = () => {
      frame = 0;
      idle = place() ? 0 : idle + 1;
      if (idle < IDLE_FRAMES) frame = requestAnimationFrame(step);
    };
    function kick() {
      idle = 0;
      if (!frame) frame = requestAnimationFrame(step);
    }
    const quiet = { passive: true, capture: true };
    window.addEventListener('scroll', kick, quiet);
    window.addEventListener('resize', kick, quiet);
    window.addEventListener('transitionend', kick, quiet);
    window.addEventListener('animationend', kick, quiet);
    // Neue Plätze oder ein geöffneter großer Player (dialog[open]) verändern den Baum
    const tree = new MutationObserver(kick);
    tree.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['open'] });
    place();
    // Verborgen gibt es nichts zu platzieren: Dann ruht auch das Netz, die Rückkehr zeichnet sofort nach
    let timer = null;
    const onVisibility = () => {
      clearInterval(timer);
      timer = document.hidden ? null : setInterval(place, 400);
      if (!document.hidden) kick();
    };
    onVisibility();
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      cancelAnimationFrame(frame);
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisibility);
      resize.disconnect();
      tree.disconnect();
      window.removeEventListener('scroll', kick, quiet);
      window.removeEventListener('resize', kick, quiet);
      window.removeEventListener('transitionend', kick, quiet);
      window.removeEventListener('animationend', kick, quiet);
    };
  }, [videoActive]);

  if (!videoActive || !mini) return null;
  return createPortal(
    <div className="video-mini-bar">
      <button className="icon-btn" onClick={() => window.dispatchEvent(new CustomEvent('app:command', { detail: { name: 'now' } }))} aria-label="Im großen Player zeigen">
        <Icon name="now" size={16} />
      </button>
      <button className="icon-btn" onClick={() => setVideoMode(false)} aria-label="Video ausschalten, nur Ton">
        <Icon name="close" size={16} />
      </button>
    </div>,
    videoHost()
  );
}
