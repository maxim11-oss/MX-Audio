import { useEffect, useRef } from 'react';

// Pegelbalken neben dem laufenden Titel (.eq, styles.css). Nur ganz sichtbare Balken bewegen sich: Eine Animation, die niemand
// sieht, gibt der Browser nicht an die Grafik ab, sondern rechnet sie selbst. Eine einzige Karte unter dem Bildrand kostete
// so, solange Musik lief, rund 20 Stilberechnungen pro Sekunde (gemessen mit test/ui/tempo.mjs).
let watch = null;
const observer = () =>
  (watch ||= new IntersectionObserver((entries) => entries.forEach((entry) => entry.target.classList.toggle('in-view', entry.intersectionRatio > 0.98)), { threshold: [0, 0.99] }));

export function Eq({ className = '', still = false, label }) {
  const ref = useRef(null);
  useEffect(() => {
    const node = ref.current;
    if (still) return undefined;
    observer().observe(node);
    return () => {
      observer().unobserve(node);
      node.classList.remove('in-view');
    };
  }, [still]);
  return (
    <span ref={ref} className={['eq', className, still && 'still'].filter(Boolean).join(' ')} {...(label ? { role: 'img', 'aria-label': label } : { 'aria-hidden': true })}>
      <i />
      <i />
      <i />
    </span>
  );
}
