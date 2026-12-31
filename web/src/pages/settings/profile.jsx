import { pickMyAvatar, removeMyAvatar } from '../../MyAvatar.jsx';
import { row } from '../../settings/parts.jsx';

// Einträge dieses Bereichs; add() trägt sie in die Liste der Einstellungen ein (siehe Settings.jsx)
export function profileEntries(add, { picture }) {
  // Profilbild: liegt bei Jellyfin am Konto
  row(
    add,
    'profile',
    'picture',
    { title: 'Profilbild', hint: picture.src ? '' : 'Noch keins gewählt', words: 'avatar foto bild konto' },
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
  );
}
