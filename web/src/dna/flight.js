import { useLayoutEffect } from 'react';
import { EASE, MS } from '../motion.js';
import { calm } from '../util.js';

// Wechsel von einer SongDNA-Seite zur nächsten: Wer auf beiden Seiten zu sehen ist, wandert von seinem alten an seinen
// neuen Platz (der angetippte Kreis in die Mitte, beim Paar beide Bilder nach oben, gemeinsame Mitwirkende im Netz).
// Gesichter und Cover tragen dafür data-fly mit ihrem Schlüssel (Face in parts.jsx). Die alte Seite merkt sich beim
// Verschwinden, wo ihre Bilder standen; die neue lässt Kopien von dort zu ihren Bildern fliegen. Kopien liegen über
// allem, weil das Netz seinen Inhalt am Rand abschneidet. Bewegt wird nur transform.
const FRESH = 700; // so lange nach dem Verschwinden gilt der alte Platz noch (ms)
const MOST = 12;
let left = { at: -Infinity, faces: new Map() };

const seen = (r) => r.width > 0 && r.right > 0 && r.bottom > 0 && r.left < innerWidth && r.top < innerHeight;

export function remember(root) {
  const faces = new Map();
  for (const el of root?.querySelectorAll('[data-fly]') || []) {
    const rect = el.getBoundingClientRect();
    if (seen(rect) && !(faces.get(el.dataset.fly)?.rect.width >= rect.width)) faces.set(el.dataset.fly, { el, rect });
  }
  left = { at: performance.now(), faces };
}

function land(root) {
  const { at, faces } = left;
  left = { at: -Infinity, faces: new Map() };
  if (!root?.isConnected || !faces.size || performance.now() - at > FRESH || calm()) return;
  const found = [];
  const used = new Set();
  for (const el of root.querySelectorAll('[data-fly]')) {
    const from = faces.get(el.dataset.fly);
    if (!from || used.has(el.dataset.fly)) continue;
    // Der Kreis kommt geflogen, statt zusätzlich aus dem Strang zu wachsen (net.css); erst dann stimmt auch sein Platz
    const node = el.closest('.dna-node');
    if (node) node.dataset.landed = '';
    found.push({ el, from, node });
    used.add(el.dataset.fly);
    if (found.length >= MOST) break;
  }
  // Erst alle messen, dann alle verändern
  for (const item of found) item.to = item.el.getBoundingClientRect();
  for (const { el, from, to } of found) {
    if (!seen(to)) continue;
    const copy = document.createElement('div');
    copy.className = 'dna-flight';
    copy.setAttribute('aria-hidden', 'true');
    const tint = getComputedStyle(el).getPropertyValue('--dna-tint');
    copy.style.cssText = `left:${to.left}px;top:${to.top}px;width:${to.width}px;height:${to.height}px;--dna-tint:${tint}`;
    const face = from.el.cloneNode(true);
    face.removeAttribute('data-fly');
    face.removeAttribute('style');
    copy.append(face);
    document.body.append(copy);
    el.style.visibility = 'hidden';
    const done = () => {
      el.style.visibility = '';
      copy.remove();
    };
    copy
      .animate([{ transform: `translate(${from.rect.left - to.left}px, ${from.rect.top - to.top}px) scale(${from.rect.width / to.width})` }, { transform: 'none' }], { duration: MS.slower, easing: EASE.inOut })
      .finished.then(done, done);
  }
}

// ref: Wurzel der Seite
export function useFlight(ref) {
  useLayoutEffect(() => {
    const root = ref.current;
    // Nach allen Layout-Effekten (Stapel scrollt an seine Stelle, Netz misst seine Breite), aber vor dem ersten Bild
    queueMicrotask(() => land(root));
    return () => remember(root);
  }, [ref]);
}
