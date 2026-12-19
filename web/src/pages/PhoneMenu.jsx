import { useEffect } from 'react';
import Dialog from '../Dialog.jsx';
import { FriendActivity } from '../FriendActivity.jsx';
import { Icon } from '../icons.jsx';
import { refreshUnread, useSocialAvailable, useUnread, wantOwnProfile } from '../social.js';
import { MyAvatar } from '../MyAvatar.jsx';


// Das runde Zeichen des eigenen Kontos oben links im Kopf (Handy); öffnet das Seitenmenü
export function ProfileButton({ name, onClick }) {
  const available = useSocialAvailable();
  const { total } = useUnread();
  return (
    <button className="profile-btn" onClick={onClick} aria-label="Menü öffnen">
      <MyAvatar name={name} />
      {available === true && total > 0 && <i className="soc-dot" role="img" aria-label="Ungelesene Nachrichten" />}
    </button>
  );
}

// Das Seitenmenü auf dem Handy, wie bei Spotify: oben das Konto, darunter die Bereiche, die nicht in der Leiste
// unten stehen, und darunter, was die Freunde hören (FriendActivity.jsx).
// go(target): 'friends' | 'stats' | 'history'; settings(section) öffnet die Einstellungen. Konto und Server, Musik
// anfragen und Playlist importieren stehen dort ganz oben, MX Connect hat seinen Knopf im Player.
// Frame: Rahmen für das Blatt zur Höraktivität (PlaylistSheet aus Music.jsx)
export default function PhoneMenu({ account, onClose, go, settings, open, Frame }) {
  const available = useSocialAvailable();
  const { total } = useUnread();
  // Der Stand des Dienstes kann beim Öffnen noch offen sein oder von einem früheren Fehler stammen: neu prüfen
  useEffect(() => {
    if (available !== true) refreshUnread();
  }, []);
  // Erst schließen, dann handeln: sonst läge das Menü über dem, was es öffnet (und der Übergang zur neuen
  // Ansicht begänne, während das Menü noch im obersten Layer liegt)
  const then = (action) => () => {
    onClose();
    setTimeout(action, 60);
  };
  const links = [
    // Erst ausblenden, wenn der Dienst ausdrücklich fehlt (false); null heißt: noch offen
    ...(available !== false ? [['friends', 'Freunde', 'friends', then(() => go('friends'))]] : []),
    ['stats', 'Statistik', 'stats', then(() => go('stats'))],
    ['history', 'Zuletzt gehört', 'clock', then(() => go('history'))],
    ['settings', 'Einstellungen', 'settings', then(() => settings())],
  ];
  return (
    <Dialog className="phone-menu" label="Menü" onClose={onClose} closeOnBackdrop>
      {/* Wie das Kontomenü am PC: oben das eigene Profil. Ohne Vergleichsdienst gibt es keine Profilseite, dann der
          Bereich Profil in den Einstellungen. Konto und Server stehen dort ganz oben. */}
      <button
        className="phone-menu-profile"
        onClick={then(() => {
          if (available === true) {
            wantOwnProfile();
            go('friends');
          } else settings('profile');
        })}
      >
        <MyAvatar name={account?.userName} />
        <span>
          <strong>{account?.userName || 'Jellyfin'}</strong>
          <small>Profil ansehen</small>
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
      <FriendActivity Frame={Frame} open={open} leave={(action) => then(action)()} />
    </Dialog>
  );
}
