import { useState } from 'react';
import { Icon } from './icons.jsx';

// Bild von außerhalb (Last.fm, MusicBrainz, Fanart). Fehlt es oder lädt es nicht, bleibt die neutrale Fläche stehen.
export default function Art({ src, round }) {
  const [broken, setBroken] = useState(false);
  return src && !broken ? (
    <img className={round ? 'cover round' : 'cover'} src={src} alt="" loading="lazy" referrerPolicy="no-referrer" onError={() => setBroken(true)} />
  ) : (
    <span className={round ? 'cover cover-empty round' : 'cover cover-empty'}>
      <Icon name="musik" />
    </span>
  );
}
