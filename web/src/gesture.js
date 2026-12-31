// Bausteine für Gesten, die swipe.js und queueGestures.js teilen

// Senkrechte Lage, an der das Element gerade zu sehen ist (auch mitten in einer Bewegung)
export const offsetY = (node) => new DOMMatrixReadOnly(getComputedStyle(node).transform).m42 || 0;

// Weg des Fingers in den letzten ~100 ms. speed(t): Tempo in px/ms beim Loslassen, nach 100 ms Stillstand 0
export function trail() {
  const points = [];
  return {
    add(t, at) {
      points.push({ t, at });
      while (points.length > 2 && t - points[0].t > 100) points.shift();
    },
    speed(t) {
      const first = points[0];
      const last = points[points.length - 1];
      return t - last.t <= 100 && last.t > first.t ? (last.at - first.at) / (last.t - first.t) : 0;
    },
  };
}

// Nach einer Geste kein Klick auf das, was unter dem Finger lag (kommt keiner, fällt die Sperre weg)
export function swallowClick(target, ms = 350) {
  const swallow = (click) => {
    click.stopPropagation();
    click.preventDefault();
  };
  target.addEventListener('click', swallow, { capture: true, once: true });
  setTimeout(() => target.removeEventListener('click', swallow, { capture: true }), ms);
}

// fn läuft einmal, sobald der Browser gezeichnet hat (zwei Bilder). Zeichnet er gerade nicht (Fenster im Hintergrund),
// kämen die Bilder nie: Nach spätestens 150 ms geht es deshalb in jedem Fall los. Liefert das Abbrechen.
export function whenDrawn(fn) {
  let frame = 0;
  const cancel = () => {
    cancelAnimationFrame(frame);
    clearTimeout(timer);
  };
  const run = () => {
    cancel();
    fn();
  };
  const timer = setTimeout(run, 150);
  frame = requestAnimationFrame(() => {
    frame = requestAnimationFrame(run);
  });
  return cancel;
}

// Senkrecht ziehen mit einem Finger: erkennt und misst. Der Aufrufer entscheidet, ob er will (start beim Aufsetzen, claim
// nach den ersten ~10 px), wohin er malt (paint, höchstens einmal je Bild) und was beim Loslassen gilt (drop).
// dy: Weg seit der Entscheidung, raw: seit dem Aufsetzen. Waagerechte Gesten bleiben unberührt; ein zweiter Finger
// oder ein Abbruch durch das System endet mit cancelled.
// Native Listener, weil touchmove nicht passiv sein darf, sonst lässt sich das Scrollen nicht verhindern.
// Liefert active() (zieht gerade), stop() (Ziehen ohne drop vergessen) und off() (Abbau).
export function pullY(host, { start, claim, paint, drop }) {
  let g = null;
  let frame = 0;

  const stop = () => {
    cancelAnimationFrame(frame);
    frame = 0;
    g = null;
  };
  const draw = () => {
    frame = 0;
    if (g?.pulling) paint(g.raw - g.lock);
  };
  const finish = (e, cancelled) => {
    const s = g;
    stop();
    if (s?.pulling) drop({ dy: s.raw - s.lock, raw: s.raw, speed: s.trail.speed(e.timeStamp), cancelled });
  };

  const down = (e) => {
    finish(e, true);
    if (e.touches.length !== 1 || !start(e)) return;
    const t = e.touches[0];
    g = { x: t.clientX, y: t.clientY, pulling: false, lock: 0, raw: 0, trail: trail() };
    g.trail.add(e.timeStamp, t.clientY);
  };
  const move = (e) => {
    if (!g) return;
    const t = e.touches[0];
    const dx = t.clientX - g.x;
    const dy = t.clientY - g.y;
    g.raw = dy;
    if (g.pulling) {
      frame ||= requestAnimationFrame(draw);
    } else {
      if (Math.hypot(dx, dy) < 10) return;
      if (Math.abs(dx) > Math.abs(dy) || !claim(dy)) {
        g = null;
        return;
      }
      g.pulling = true;
      g.lock = dy;
    }
    if (e.cancelable) e.preventDefault();
    g.trail.add(e.timeStamp, t.clientY);
  };
  const up = (e) => finish(e, false);
  const cancel = (e) => finish(e, true);

  host.addEventListener('touchstart', down, { passive: true });
  host.addEventListener('touchmove', move, { passive: false });
  host.addEventListener('touchend', up, { passive: true });
  host.addEventListener('touchcancel', cancel, { passive: true });
  return {
    active: () => Boolean(g?.pulling),
    stop,
    off() {
      stop();
      host.removeEventListener('touchstart', down);
      host.removeEventListener('touchmove', move);
      host.removeEventListener('touchend', up);
      host.removeEventListener('touchcancel', cancel);
    },
  };
}
