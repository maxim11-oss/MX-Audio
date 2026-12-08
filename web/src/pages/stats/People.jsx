import { useUserImage } from '../../MyAvatar.jsx';
import { groupWho, whoProps } from '../music/PlaysWho.jsx';

// Ein Konto als rundes Zeichen: sein Bild, ohne Bild der Anfangsbuchstabe auf einer Farbe aus dem Namen
export function Face({ person, className = 'stat-avatar' }) {
  const src = useUserImage(person.id);
  return (
    <span className={className} style={{ '--hue-shift': `${[...person.name].reduce((n, c) => n + c.charCodeAt(0), 0) % 360}deg` }}>
      {src ? <img src={src} alt="" draggable="false" /> : person.name.slice(0, 1).toUpperCase()}
    </span>
  );
}

// Bei „Ich“: Zahl eines Künstlers oder Albums antippbar, wer im Zeitraum wie viel gehört hat. Ohne Bibliotheks-Id
// (nur bei Last.fm gezählt) bleibt sie einfacher Text.
export function MyWho({ show, id, kind, range, spot, children }) {
  if (!id) return children;
  return (
    <span className="stat-who" {...whoProps(show, { key: spot, load: groupWho(kind, id, range) })}>
      {children}
    </span>
  );
}

// Wer einen Titel gehört hat: die ersten zwei als Zeichen, ab drei mit „+n“
export function Listeners({ people, who }) {
  const shown = people.slice(0, 2);
  return (
    <span className={who ? 'stat-listeners who' : 'stat-listeners'} title={people.map((p) => p.name).join(', ')} {...(who || {})}>
      {shown.map((person) => (
        <Face key={person.id} person={person} />
      ))}
      {people.length > 2 && <span className="stat-avatar more">+{people.length - 2}</span>}
    </span>
  );
}
