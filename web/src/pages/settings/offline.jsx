import { isNative } from '../../api.js';
import { NO_SPACE_TEXT } from '../../downloadSpace.js';
import { allowFolder, clearAll, offlineAvailable, offlineOnPcAvailable, setOfflineSetting, sizeText } from '../../offline.js';
import LocalFolders from '../../settings/LocalFolders.jsx';
import { ConfirmButton, Row, Switch } from '../../settings/parts.jsx';

// Einträge dieses Bereichs; add() trägt sie in die Liste der Einstellungen ein (siehe Settings.jsx)
export function offlineEntries(add, { offline, folder, count, bytes, free }) {
  // Offline und Speicher. Am Handy immer; am PC erst nach dem Schalter „Herunterladen am PC“, vorher steht nur
  // er da (und „Downloads löschen“, falls von früher noch etwas liegt)
  const { settings, progress, reachable, noSpace } = offline;
  const left = progress.total - progress.done;
  if (offlineOnPcAvailable) {
    const pcHint = 'Zeigt den Pfeil auf Alben und Playlists. Heruntergeladenes spielt auch ohne Verbindung zu Jellyfin.';
    add(
      'offline',
      'pc',
      'Herunterladen am PC',
      pcHint,
      <Row title="Herunterladen am PC" hint={pcHint}>
        <Switch checked={settings.pc} onChange={(on) => setOfflineSetting('pc', on)} label="Herunterladen am PC" />
      </Row>,
      { words: 'download offline laptop unterwegs' }
    );
    const localHint = 'Erscheint in der Bibliothek als „Lokale\u00a0Musik“.';
    add('offline', 'local', 'Musikordner auf diesem PC', localHint, <LocalFolders hint={localHint} />, { words: 'lokal ordner dateien festplatte mp3 flac' });
  }
  if (offlineAvailable) {
    const qualityHint = 'Original ist etwa viermal so groß.';
    add(
      'offline',
      'quality',
      'Qualität beim Herunterladen',
      qualityHint,
      <Row title="Qualität beim Herunterladen" hint={qualityHint}>
        <label className="select">
          <select value={settings.quality} onChange={(e) => setOfflineSetting('quality', e.target.value)} aria-label="Qualität beim Herunterladen">
            <option value="small">Klein (256 kbit/s)</option>
            <option value="original">Original</option>
          </select>
        </label>
      </Row>,
      { words: 'download flac mp3 offline' }
    );
    const autoHint = 'Lädt von selbst und hält sie aktuell.';
    add(
      'offline',
      'auto',
      'Favoriten und Angeheftetes automatisch',
      autoHint,
      <Row title="Favoriten und Angeheftetes automatisch" hint={autoHint}>
        <Switch checked={settings.auto} onChange={(on) => setOfflineSetting('auto', on)} label="Favoriten und Angeheftetes automatisch" />
      </Row>,
      { words: 'download offline' }
    );
    const wifiHint = 'Sonst nur, was du selbst herunterlädst.';
    if (isNative) add(
      'offline',
      'wifi',
      'Automatisch nur im WLAN',
      wifiHint,
      <Row title="Automatisch nur im WLAN" hint={wifiHint}>
        <Switch checked={settings.wifiOnly} onChange={(on) => setOfflineSetting('wifiOnly', on)} label="Automatisch nur im WLAN" />
      </Row>,
      { words: 'mobilfunk datenvolumen' }
    );
    // Kopie im Ordner MX Audio: überlebt das Löschen und Neuinstallieren der App (nur Android-App)
    if (folder.available) {
      const keepHint = folder.granted
        ? folder.busy
          ? 'Wird gerade gesichert oder eingelesen …'
          : `Aktiv: Die Downloads liegen auch im Ordner „MX Audio“ auf dem Gerät und sind nach einer Neuinstallation wieder da.`
        : 'Legt die Downloads zusätzlich im Ordner „MX Audio“ ab. Nach dem Löschen und Neuinstallieren der App sind sie dann sofort wieder da. Nach einer Neuinstallation musst du das hier einmal neu erlauben.';
      add(
        'offline',
        'keep',
        'Downloads im Ordner sichern',
        keepHint,
        <Row title="Downloads im Ordner sichern" hint={keepHint}>
          {folder.granted ? <span className="dim">An</span> : (
            <button className="secondary" onClick={allowFolder}>
              Erlauben
            </button>
          )}
        </Row>,
        { words: 'neuinstallieren ordner sichern wiederherstellen speicher' }
      );
    }
  }
  if (offlineAvailable || count > 0) {
    const usageHint = [noSpace && NO_SPACE_TEXT, `${count} Titel, ${sizeText(bytes)}`, free != null && `noch ${sizeText(free)} frei`, left > 0 && !noSpace && `lädt ${left} weitere`, reachable === false && 'Jellyfin nicht erreichbar'].filter(Boolean).join(' · ');
    add(
      'offline',
      'clear',
      'Downloads löschen',
      usageHint,
      <Row title="Downloads löschen" hint={usageHint}>
        <ConfirmButton label="Alle löschen" confirmLabel="Wirklich löschen" disabled={!count && !left} onConfirm={clearAll} />
      </Row>,
      { words: 'speicher platz entfernen' }
    );
  }
}
