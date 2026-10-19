import { cover } from './api.js';
import { Icon } from './icons.jsx';

// eager: sofort laden statt erst beim Scrollen in den Sichtbereich (für das, was gleich im Blick steht)
export function Cover({ id, size = 300, className = '', eager = false }) {
  const src = cover(id, size);
  return src ? (
    <img className={`cover ${className}`} src={src} alt="" loading={eager ? 'eager' : 'lazy'} decoding="async" />
  ) : (
    <span className={`cover cover-empty ${className}`}>
      <Icon name="musik" />
    </span>
  );
}
