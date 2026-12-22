import { useEffect } from 'react';
import Dialog from '../Dialog.jsx';
import { FriendActivity } from '../FriendActivity.jsx';
import { Icon } from '../icons.jsx';
import { refreshUnread, useSocialAvailable, useUnread, wantOwnProfile } from '../social.js';
import { MyAvatar } from '../MyAvatar.jsx';
import { PrivateRow } from '../PrivateSession.jsx';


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
  const links = [
    // Erst ausblenden, wenn der Dienst ausdrücklich fehlt (false); null heißt: noch offen
    ...(available !== false ? [['friends', 'Freunde', 'friends', () => go('friends')]] : []),
    ['stats', 'Statistik', 'stats', () => go('stats')],
    ['history', 'Zuletzt gehört', 'clock', () => go('history')],
    ['settings', 'Einstellungen', 'settings', () => settings()],
  ];
  return (
    <Dialog className="phone-menu" label="Menü" onClose={onClose} closeOnBackdrop exit="left">
      {(dismiss) => (
        <>
          {/* Wie das Kontomenü am PC: oben das eigene Profil. Ohne Vergleichsdienst gibt es keine Profilseite, dann der
              Bereich Profil in den Einstellungen. Konto und Server stehen dort ganz oben. */}
          <button
            className="phone-menu-profile"
            onClick={() => dismiss(() => {
              if (available === true) {
                wantOwnProfile();
                go('friends');
              } else settings('profile');
            })}
          >
            <MyAvatar name={account?.userName} />
            <span>
              <strong>{account?.userName || 'Jellyfin'}</strong>
              <small>{available === false ? 'Profilbild ändern' : 'Profil ansehen'}</small>
            </span>
          </button>
          <ul className="phone-menu-links">
            {links.map(([id, label, icon, action]) => (
              <li key={id}>
                <button onClick={() => dismiss(action)}>
                  <Icon name={icon} size={24} />
                  {label}
                  {id === 'friends' && total > 0 && <b className="soc-count" aria-label={`${total} ungelesen`}>{total > 99 ? '99+' : total}</b>}
                </button>
              </li>
            ))}
          </ul>
          {/* Ohne Vergleichsdienst sieht ohnehin niemand, was läuft */}
          {available !== false && <PrivateRow />}
          <FriendActivity Frame={Frame} open={open} leave={dismiss} />
        </>
      )}
    </Dialog>
  );
}
