import { cover } from './api.js';
import { Icon } from './icons.jsx';

export function Cover({ id, size = 300, className = '' }) {
  const src = cover(id, size);
  return src ? (
    <img className={`cover ${className}`} src={src} alt="" loading="lazy" decoding="async" />
  ) : (
    <span className={`cover cover-empty ${className}`}>
      <Icon name="musik" />
    </span>
  );
}
