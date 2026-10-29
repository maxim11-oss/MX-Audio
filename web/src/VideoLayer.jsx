import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Icon } from './icons.jsx';
import { usePlayer } from './player.jsx';
import { videoHost } from './youtube.js';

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
  const { videoActive, setVideoMode } = usePlayer();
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
    let frame;
    let above = null;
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
      if (slot) {
        const box = slot.getBoundingClientRect();
        // Was aus dem scrollenden Bereich herausragt, wird abgeschnitten wie der Platz selbst
        const area = slot.closest('.now-panel-body, .np-stage, .np')?.getBoundingClientRect() || box;
        const top = Math.max(0, area.top - box.top);
        const bottom = Math.max(0, box.bottom - area.bottom);
        Object.assign(host.style, {
          top: `${box.top}px`,
          left: `${box.left}px`,
          width: `${box.width}px`,
          height: `${box.height}px`,
          clipPath: `inset(${top}px 0 ${bottom}px 0 round 8px)`,
        });
      } else {
        for (const name of ['top', 'left', 'width', 'height', 'clipPath']) host.style[name] = '';
      }
    };
    // Mit jedem Bild nachrücken (Scrollen, Aufklappen); steht das Fenster still, hält ein Zeitgeber Schritt
    const tick = () => {
      place();
      frame = requestAnimationFrame(tick);
    };
    tick();
    const timer = setInterval(place, 400);
    return () => {
      cancelAnimationFrame(frame);
      clearInterval(timer);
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
