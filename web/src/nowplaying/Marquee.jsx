import { useLayoutEffect, useRef, useState } from 'react';

// Text in einer Zeile. Passt er nicht in die Breite, läuft er hin und her (CSS, player-clean.css); sonst bleibt er stehen.
export function Marquee({ children, tall = false }) {
  const box = useRef(null);
  const inner = useRef(null);
  const [shift, setShift] = useState(0);
  useLayoutEffect(() => {
    const node = box.current;
    if (!node) return undefined;
    // Breite des Textes ohne Verschiebung: scrollWidth ändert sich, während die Zeile läuft
    const text = inner.current;
    let active = true;
    const measure = () => {
      if (active && text) setShift(Math.max(0, Math.round(text.offsetWidth - node.clientWidth)));
    };
    measure();
    const watch = new ResizeObserver(measure);
    watch.observe(node);
    document.fonts?.ready.then(measure);
    return () => {
      active = false;
      watch.disconnect();
    };
  }, [children]);
  const run = shift > 1;
  return (
    <span
      ref={box}
      className={run ? 'np-marq run' : 'np-marq'}
      style={{ ...(tall ? { paddingBlock: '0.7rem', marginBlock: '-0.7rem' } : null), ...(run ? { '--shift': `${shift}px`, '--dur': `${Math.max(6, shift / 28 + 3).toFixed(1)}s` } : null) }}
    >
      <span ref={inner}>{children}</span>
    </span>
  );
}
