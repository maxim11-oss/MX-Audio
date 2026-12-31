import { isNative } from '../../api.js';
import { NO_SPACE_TEXT } from '../../downloadSpace.js';
import { allowFolder, clearAll, offlineAvailable, offlineOnPcAvailable, setOfflineSetting, sizeText } from '../../offline.js';
import LocalFolders from '../../settings/LocalFolders.jsx';
import { ConfirmButton, row, toggle } from '../../settings/parts.jsx';

// Einträge dieses Bereichs; add() trägt sie in die Liste der Einstellungen ein (siehe Settings.jsx)
export function offlineEntries(add, { offline, folder, count, bytes, free }) {
  // Offline und Speicher. Am Handy immer; am PC erst nach dem Schalter „Herunterladen am PC“, vorher steht nur
  // er da (und „Downloads löschen“, falls von früher noch etwas liegt)
  const { settings, progress, reachable, noSpace } = offline;
  const left = progress.total - progress.done;
  if (offlineOnPcAvailable) {
    toggle(
      add,
      'offline',
      'pc',
      { title: 'Herunterladen am PC', hint: 'Zeigt den Pfeil auf Alben und Playlists. Heruntergeladenes spielt auch ohne Verbindung zu Jellyfin.', words: 'download offline laptop unterwegs' },
      settings.pc,
      (on) => setOfflineSetting('pc', on)
    );
    const localHint = 'Erscheint in der Bibliothek als „Lokale\u00a0Musik“.';
    add('offline', 'local', 'Musikordner auf diesem PC', localHint, <LocalFolders hint={localHint} />, { words: 'lokal ordner dateien festplatte mp3 flac' });
  }
  if (offlineAvailable) {
    row(
      add,
      'offline',
      'quality',
      { title: 'Qualität beim Herunterladen', hint: 'Original ist etwa viermal so groß.', words: 'download flac mp3 offline' },
      <label className="select">
        <select value={settings.quality} onChange={(e) => setOfflineSetting('quality', e.target.value)} aria-label="Qualität beim Herunterladen">
          <option value="small">Klein (256 kbit/s)</option>
          <option value="original">Original</option>
        </select>
      </label>
    );
    toggle(
      add,
      'offline',
      'auto',
      { title: 'Favoriten und Angeheftetes automatisch', hint: 'Lädt von selbst und hält sie aktuell.', words: 'download offline' },
      settings.auto,
      (on) => setOfflineSetting('auto', on)
    );
    if (isNative) toggle(
      add,
      'offline',
      'wifi',
      { title: 'Automatisch nur im WLAN', hint: 'Sonst nur, was du selbst herunterlädst.', words: 'mobilfunk datenvolumen' },
      settings.wifiOnly,
      (on) => setOfflineSetting('wifiOnly', on)
    );
    // Kopie im Ordner MX Audio: überlebt das Löschen und Neuinstallieren der App (nur Android-App)
    if (folder.available) {
      const keepHint = folder.granted
        ? folder.busy
          ? 'Wird gerade gesichert oder eingelesen …'
          : `Aktiv: Die Downloads liegen auch im Ordner „MX Audio“ auf dem Gerät und sind nach einer Neuinstallation wieder da.`
        : 'Legt die Downloads zusätzlich im Ordner „MX Audio“ ab. Nach dem Löschen und Neuinstallieren der App sind sie dann sofort wieder da. Nach einer Neuinstallation musst du das hier einmal neu erlauben.';
      row(
        add,
        'offline',
        'keep',
        { title: 'Downloads im Ordner sichern', hint: keepHint, words: 'neuinstallieren ordner sichern wiederherstellen speicher' },
        folder.granted ? <span className="dim">An</span> : (
          <button className="secondary" onClick={allowFolder}>
            Erlauben
          </button>
        )
      );
    }
  }
  if (offlineAvailable || count > 0) {
    const usageHint = [noSpace && NO_SPACE_TEXT, `${count} Titel, ${sizeText(bytes)}`, free != null && `noch ${sizeText(free)} frei`, left > 0 && !noSpace && `lädt ${left} weitere`, reachable === false && 'Jellyfin nicht erreichbar'].filter(Boolean).join(' · ');
    row(
      add,
      'offline',
      'clear',
      { title: 'Downloads löschen', hint: usageHint, words: 'speicher platz entfernen' },
      <ConfirmButton label="Alle löschen" confirmLabel="Wirklich löschen" disabled={!count && !left} onConfirm={clearAll} />
    );
  }
}
