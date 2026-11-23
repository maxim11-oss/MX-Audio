import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { overlayPanel } from './tablet.js';
import './side-grip.css';

// Griff am rechten Rand der Bibliothek: Mit Finger oder Maus zieht man sie breiter und schmaler. Weit nach links
// gezogen klappt sie ein, aus dem eingeklappten Zustand nach rechts gezogen wieder auf. Doppeltipp stellt die
// Standardbreite wieder her.
// Am Tablet (locked) ist die Bibliothek eine feste Spalte: Sie lässt sich nur in Grenzen breiter und schmaler ziehen
// und klappt nie ein.
// Beim Ziehen ändert sich nur die Leiste selbst (--side-live), sie liegt dabei über dem Inhalt. Erst beim Loslassen
// rechnet die Seite neu: Bei 800 Karten wäre das Neuberechnen in jedem Bild am Tablet zu langsam.
const KEY = 'musikapp.sideWidth';
const MIN = 224;
const MAX = 640;
// Am Tablet reicht weniger: Die Bibliothek soll den Inhalt nicht erdrücken
const MAX_TABLET = 440;
// Unter dieser Breite klappt die Leiste beim Loslassen ein
const COLLAPSE = 152;
// Mindestbreite, die dem Inhalt neben der Leiste bleibt
const CONTENT = 420;
const STEP = 16;

function storedWidth(locked) {
  try {
    const value = Number(localStorage.getItem(KEY));
    if (!(value >= MIN && value <= MAX)) return null;
    return locked ? Math.min(value, MAX_TABLET) : value;
  } catch {
    return null;
  }
}
function storeWidth(value) {
  try {
    if (value == null) localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, String(value));
  } catch {
    // Ohne Speicher gilt die Breite nur bis zum nächsten Start
  }
}

// Größte Breite: Inhalt und rechte Spalte müssen daneben passen.
// Am Tablet (locked) rechnet das CSS dieselben Werte (side-grip.css), damit die Leiste beim Loslassen nicht springt:
// Im Hochformat liegt die rechte Spalte über dem Inhalt und zählt nicht mit.
function largest(shell, locked) {
  const panel = shell.querySelector(':scope > .lyrics-dock, :scope > .now-panel, :scope > .queue.docked');
  if (locked) {
    const reserve = overlayPanel() ? 504 : panel ? 784 : 480;
    return Math.max(MIN, Math.min(MAX_TABLET, window.innerWidth - reserve));
  }
  // Fuge und Rand aus dem Gerüst lesen (PC 10 und 12 px, Tablet 8 px), statt feste Zahlen anzunehmen
  const style = getComputedStyle(shell);
  const gap = parseFloat(style.columnGap) || 8;
  const pad = (parseFloat(style.paddingLeft) || 8) + (parseFloat(style.paddingRight) || 8);
  const taken = panel ? panel.getBoundingClientRect().width + gap : 0;
  return Math.max(MIN, Math.min(MAX, Math.floor(shell.clientWidth - taken - CONTENT - pad - gap)));
}

export default function SideGrip({ side, locked, collapsed, onExpand, onCollapse }) {
  const shell = side.closest('.shell');
  const [width, setWidth] = useState(() => storedWidth(locked));
  const drag = useRef(null);
  const expanded = locked || !collapsed;
  const now = useRef({});
  now.current = { expanded, onExpand, onCollapse };

  useEffect(() => {
    if (!shell) return undefined;
    if (width == null) shell.style.removeProperty('--side-w');
    else shell.style.setProperty('--side-w', `${width}px`);
    shell.toggleAttribute('data-side-sized', width != null);
    return () => {
      shell.style.removeProperty('--side-w');
      shell.removeAttribute('data-side-sized');
    };
  }, [shell, width]);

  // Beim nächsten Öffnen per Knopf gleitet die Leiste wieder normal herein
  useEffect(() => {
    if (!expanded && !drag.current) shell?.classList.remove('side-no-intro');
  }, [shell, expanded]);

  const save = (value) => {
    setWidth(value);
    storeWidth(value);
  };

  const paint = () => {
    const d = drag.current;
    if (!d) return;
    d.frame = 0;
    if (!now.current.expanded) {
      // Eingeklappt: Erst ein deutlicher Zug nach rechts klappt auf, danach folgt die Leiste dem Finger
      if (d.x - d.startX > 24) now.current.onExpand();
      return;
    }
    const nav = side.querySelector('.side-nav');
    if (!nav) return;
    const left = nav.getBoundingClientRect().left;
    d.live = d.x - left;
    const shown = Math.max(locked ? MIN : 88, Math.min(d.max, d.live));
    shell.classList.add('side-dragging');
    shell.classList.toggle('side-closing', !locked && d.live < COLLAPSE);
    shell.style.setProperty('--side-live', `${shown}px`);
    shell.style.setProperty('--side-grip-x', `${left + shown - 14}px`);
  };

  const clear = (grip) => {
    shell.classList.remove('side-dragging', 'side-closing');
    shell.style.removeProperty('--side-live');
    shell.style.removeProperty('--side-grip-x');
    grip.style.removeProperty('top');
    grip.style.removeProperty('height');
  };

  const onPointerDown = (e) => {
    if (e.button !== 0) return;
    e.preventDefault();
    const grip = e.currentTarget;
    grip.setPointerCapture(e.pointerId);
    const box = grip.getBoundingClientRect();
    grip.style.top = `${box.top}px`;
    grip.style.height = `${box.height}px`;
    // Die Leiste folgt dem Finger: Ihre Einblendung (tablet-nav.css) darf nicht beim Loslassen neu starten
    shell.classList.add('side-no-intro');
    drag.current = { id: e.pointerId, startX: e.clientX, x: e.clientX, moved: false, live: null, frame: 0, max: largest(shell, locked) };
  };
  const onPointerMove = (e) => {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    d.x = e.clientX;
    if (!d.moved && Math.abs(d.x - d.startX) < 3) return;
    d.moved = true;
    if (!d.frame) d.frame = requestAnimationFrame(paint);
  };
  const finish = (e, keep) => {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    if (d.frame) cancelAnimationFrame(d.frame);
    // Ein schneller Zug endet oft vor dem nächsten Bild: Die letzte Stelle zählt trotzdem
    if (keep && d.moved) paint();
    drag.current = null;
    // Die neue Breite steht sofort, sonst spränge die Leiste zurück und wüchse dann noch einmal
    shell.classList.add('side-instant');
    setTimeout(() => shell.classList.remove('side-instant'), 80);
    clear(e.currentTarget);
    if (!now.current.expanded) shell.classList.remove('side-no-intro');
    if (!keep || !d.moved || d.live == null) return;
    if (!locked && d.live < COLLAPSE) now.current.onCollapse();
    else save(Math.max(MIN, Math.min(d.max, Math.round(d.live))));
  };

  const onKeyDown = (e) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    e.preventDefault();
    if (!expanded) {
      if (e.key === 'ArrowRight') onExpand();
      return;
    }
    const nav = side.querySelector('.side-nav');
    const current = width ?? Math.round(nav?.getBoundingClientRect().width || MIN);
    const next = current + (e.key === 'ArrowRight' ? STEP : -STEP);
    if (next < MIN && !locked) onCollapse();
    else save(Math.max(MIN, Math.min(largest(shell, locked), next)));
  };

  if (!shell) return null;
  return createPortal(
    <div
      className="side-grip"
      role="separator"
      aria-orientation="vertical"
      aria-label="Breite der Bibliothek"
      aria-valuemin={MIN}
      aria-valuemax={MAX}
      aria-valuenow={width ?? undefined}
      tabIndex={0}
      title="Ziehen ändert die Breite, Doppeltipp setzt sie zurück"
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={(e) => finish(e, true)}
      onPointerCancel={(e) => finish(e, false)}
      onDoubleClick={() => expanded && save(null)}
      onKeyDown={onKeyDown}
    />,
    shell
  );
}
