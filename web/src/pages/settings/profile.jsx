import { pickMyAvatar, removeMyAvatar } from '../../MyAvatar.jsx';
import { Row } from '../../settings/parts.jsx';

// Einträge dieses Bereichs; add() trägt sie in die Liste der Einstellungen ein (siehe Settings.jsx)
export function profileEntries(add, { picture }) {
  // Profilbild: liegt bei Jellyfin am Konto
  add(
    'profile',
    'picture',
    'Profilbild',
    picture.src ? '' : 'Noch keins gewählt',
    <Row title="Profilbild" hint={picture.src ? '' : 'Noch keins gewählt'}>
      <span className="set-actions">
        <button className="secondary" disabled={picture.busy} onClick={pickMyAvatar}>
          {picture.src ? 'Ändern' : 'Wählen'}
        </button>
        {picture.src && (
          <button className="ghost" disabled={picture.busy} onClick={removeMyAvatar}>
            Entfernen
          </button>
        )}
      </span>
    </Row>,
    { words: 'avatar foto bild konto' }
  );
}
