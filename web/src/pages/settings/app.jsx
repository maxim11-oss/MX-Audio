import { isNative } from '../../api.js';
import { useScreenshotFolder } from '../../native/screenshots.js';
import { Row, Switch } from '../../settings/parts.jsx';
import { ErrorLog, Remote } from '../../settings/program.jsx';

function ScreenshotFolder({ title, hint }) {
  const { on, granted, toggle } = useScreenshotFolder();
  return (
    <Row title={title} hint={on && !granted ? 'Es fehlt noch der Zugriff auf alle Dateien. Tipp den Schalter noch einmal an und erlaube ihn.' : hint}>
      <Switch checked={on && granted} onChange={toggle} label={title} />
    </Row>
  );
}

// Einträge dieses Bereichs; add() trägt sie in die Liste der Einstellungen ein (siehe Settings.jsx)
export function appEntries(add, { desktop, chooseDesktop }) {
  // Start mit dem System (Updates stehen seit dem Umbau unter „Updates und Neues“, news.jsx)
  if (!isNative && desktop?.canAutostart) {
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

  if (isNative) {
    const title = 'Bildschirmfotos in eigenem Ordner';
    const hint = 'Was du in der App fotografierst, wandert nach „Bilder/MX\u00a0Audio“ statt zu den übrigen Bildschirmfotos.';
    add('app', 'screenshots', title, hint, <ScreenshotFolder title={title} hint={hint} />, { words: 'screenshot galerie immich album bilder' });
  }

  // Fehlersuche ganz unten
  add('app', 'errors', 'Anzeige-Fehler', 'Für die Fehlersuche', <ErrorLog />, {
    words: 'fehler schwarz absturz problem log hängt',
  });
}
