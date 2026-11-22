import { useEffect, useState } from 'react';
import { api } from '../api.js';
import { Cover } from '../Cover.jsx';
import Dialog from '../Dialog.jsx';
import { Icon } from '../icons.jsx';
import { useSocialAvailable, useUnread } from '../social.js';

const initial = (name) => (String(name || '').trim()[0] || '?').toUpperCase();

// Das runde Zeichen des eigenen Kontos oben links im Kopf (Handy); öffnet das Seitenmenü
export function ProfileButton({ name, onClick }) {
  const available = useSocialAvailable();
  const { total } = useUnread();
  return (
    <button className="profile-btn" onClick={onClick} aria-label="Menü öffnen">
      <span className="avatar" aria-hidden="true">
        {initial(name)}
      </span>
      {available === true && total > 0 && <i className="soc-dot" role="img" aria-label="Ungelesene Nachrichten" />}
    </button>
  );
}

// Das Seitenmenü auf dem Handy, wie bei Spotify: oben das Konto, darunter die Bereiche, die nicht in der Leiste
// unten stehen und darunter, was bei den anderen läuft.
// go(target): 'stats' | 'requests' | 'history' | 'news'; settings(section) öffnet die Einstellungen.
export default function PhoneMenu({ account, onClose, go, settings, importList, rest, open }) {
  const [friends, setFriends] = useState([]);
  const available = useSocialAvailable();
  const { total } = useUnread();
  useEffect(() => {
    let alive = true;
    api('/music/friends?range=30')
      .then((data) => alive && setFriends((data.users || []).filter((user) => !user.me && user.now)))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);
  // Erst schließen, dann handeln: sonst läge das Menü über dem, was es öffnet (und der Übergang zur neuen
  // Ansicht begänne, während das Menü noch im obersten Layer liegt)
  const then = (action) => () => {
    onClose();
    setTimeout(action, 60);
  };
  const links = [
    ...(available === true ? [['friends', 'Freunde', 'friends', then(() => go('friends'))]] : []),
    ['stats', 'Statistik', 'stats', then(() => go('stats'))],
    ['history', 'Zuletzt gehört', 'clock', then(() => go('history'))],
    ['news', 'Deine Neuigkeiten', 'compass', then(() => go('news'))],
    ['devices', 'Geräte', 'devices', then(() => window.dispatchEvent(new Event('app:devices')))],
    ['requests', 'Musik anfragen', 'rdt', then(() => go('requests'))],
    ['import', 'Playlist importieren', 'plus', then(importList)],
    ['settings', 'Einstellungen', 'settings', then(() => settings())],
  ];
  return (
    <Dialog className="phone-menu" label="Menü" onClose={onClose} closeOnBackdrop>
      <button className="phone-menu-profile" onClick={then(() => settings('accounts'))}>
        <span className="avatar" aria-hidden="true">
          {initial(account?.userName)}
        </span>
        <span>
          <strong>{account?.userName || 'Jellyfin'}</strong>
          <small>Konto und Server</small>
        </span>
      </button>
      <ul className="phone-menu-links">
        {links.map(([id, label, icon, action]) => (
          <li key={id}>
            <button onClick={action}>
              <Icon name={icon} size={24} />
              {label}
              {id === 'friends' && total > 0 && <b className="soc-count" aria-label={`${total} ungelesen`}>{total > 99 ? '99+' : total}</b>}
            </button>
          </li>
        ))}
      </ul>
      {friends.length > 0 && (
        <section className="phone-menu-friends" aria-label="Bei den anderen läuft">
          {friends.map((user) => (
            <button
              key={user.id}
              onClick={then(() => user.now.item.albumId && open({ type: 'album', id: user.now.item.albumId }))}
              title={`${user.name}: ${user.now.item.name}`}
            >
              <Cover id={user.now.item.hasImage ? user.now.item.albumId : null} size={120} />
              <strong>{user.name}</strong>
              <small className={user.now.playing && !user.now.paused ? 'live' : ''}>{user.now.item.name}</small>
            </button>
          ))}
        </section>
      )}
    </Dialog>
  );
}
