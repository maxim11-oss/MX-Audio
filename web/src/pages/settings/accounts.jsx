import { ConfirmButton, Row, row } from '../../settings/parts.jsx';

// Einträge dieses Bereichs; add() trägt sie in die Liste der Einstellungen ein (siehe Settings.jsx)
export function accountEntries(add, { account, onDisconnect, onRequests, onImport }) {
  // Konto: Anmeldung und Abmelden in einer Zeile
  row(
    add,
    'accounts',
    'jellyfin',
    {
      title: 'Jellyfin',
      hint: `${account.userName}${account.server ? ` · ${account.server.replace(/^https?:\/\//, '')}` : ''}`,
      words: 'konto server benutzer anmeldung abmelden trennen ausloggen',
    },
    <ConfirmButton label="Abmelden" confirmLabel="Wirklich abmelden" onConfirm={onDisconnect} />
  );

  // Musik importieren: Anfragen bei Lidarr und Playlist-Import, früher eigene Einträge im Menü oben rechts
  const importHint = 'Fehlende Alben und Künstler bei Lidarr bestellen.';
  add(
    'accounts',
    'request',
    'Musik anfragen',
    importHint,
    <>
      <h4 className="set-sub">Musik importieren</h4>
      <Row title="Musik anfragen" hint={importHint}>
        <button className="secondary" onClick={onRequests}>
          Öffnen
        </button>
      </Row>
    </>,
    { words: 'lidarr anfragen bestellen album künstler importieren' }
  );
  row(
    add,
    'accounts',
    'import',
    { title: 'Playlist importieren', hint: 'Aus einem Spotify-Link, einer CSV- oder M3U-Datei oder als Text.', words: 'spotify csv m3u playlist importieren musik' },
    <button className="secondary" onClick={onImport}>
      Öffnen
    </button>
  );
}
