import { minutesOf } from './common.js';
import { useCount } from './moves.js';

// Kopf der Statistik: die Minuten riesig, darunter eine Zeile Text (Maxim 25.12.: vorn nur die Zahl)
export function Hero({ seconds, children }) {
  const minutes = Math.round(seconds / 60);
  const count = useCount(minutes);
  return (
    <header className="sx-hero">
      <p className="stat-lead">
        <span className="sr-only">{minutesOf(seconds)}</span>
        <strong ref={count} aria-hidden="true" style={{ '--sx-chars': minutesOf(seconds).length }} />
        <span className="stat-unit">{minutes === 1 ? 'Minute' : 'Minuten'}</span>
      </p>
      <div className="stat-sub">{children}</div>
    </header>
  );
}
