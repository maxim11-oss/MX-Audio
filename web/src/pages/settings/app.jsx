import { isNative } from '../../api.js';
import { Row, Switch } from '../../settings/parts.jsx';
import { ErrorLog, NativeUpdate, Remote } from '../../settings/program.jsx';

// Einträge dieses Bereichs; add() trägt sie in die Liste der Einstellungen ein (siehe Settings.jsx)
export function appEntries(add, { desktop, chooseDesktop, refreshDesktop, updateState, updateText }) {
  // App und Updates
  if (isNative) {
    add('app', 'update', 'Updates', 'Version', <NativeUpdate />, { words: 'version aktualisieren' });
  } else {
    if (desktop?.canAutostart) {
      const hint = 'Im Hintergrund, ohne Fenster.';
      const title = desktop.platform === 'linux' ? 'Beim Anmelden starten' : 'Mit Windows starten';
      add(
        'app',
        'autostart',
        title,
        hint,
        <Row title={title} hint={hint}>
          <Switch checked={desktop.autostart} onChange={(on) => chooseDesktop({ autostart: on })} label={title} />
        </Row>,
        { words: 'autostart' }
      );
    }
    if (desktop?.available) {
      add(
        'app',
        'update',
        'Updates',
        updateText,
        <Row title={`Updates · Version ${desktop.version}`} hint={updateText}>
          {updateState === 'ready' ? (
            <button className="primary" onClick={() => chooseDesktop({ installUpdate: true })}>
              Neu starten
            </button>
          ) : (
            updateState !== 'unavailable' && (
              <button
                className="secondary"
                disabled={updateState === 'checking' || updateState === 'downloading'}
                onClick={() => {
                  chooseDesktop({ checkUpdate: true });
                  setTimeout(refreshDesktop, 600);
                }}
              >
                Jetzt suchen
              </button>
            )
          )}
        </Row>,
        { words: 'version aktualisieren' }
      );
    }
  }
  // Fernbedienung
  if (!isNative && desktop?.remote) {
    add(
      'app',
      'remote',
      'Fernbedienung vom Handy',
      'Pause, Weiter, Lautstärke',
      <Remote remote={desktop.remote} platform={desktop.platform} onChange={(change) => chooseDesktop({ remote: change })} />,
      { words: 'qr link wlan' }
    );
  }

  // Fehlersuche ganz unten
  add('app', 'errors', 'Anzeige-Fehler', 'Für die Fehlersuche', <ErrorLog />, {
    words: 'fehler schwarz absturz problem log hängt',
  });
}
