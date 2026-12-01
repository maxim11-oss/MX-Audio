// Der Platz der Player-Leiste in App.jsx. Ist ein anderes Gerät des Kontos das aktive (verbunden, oder es spielt und
// hier läuft nichts), zeigt und steuert die Leiste dieses Gerät, wie bei Spotify Connect: am Handy der Mini-Player
// mit grüner Zeile "Gerät", am PC und Tablet die ganze Leiste mit grünem Streifen darunter. Sonst die eigene Leiste.
import PlayerBar from './PlayerBar.jsx';
import { ConnectHint } from './Devices.jsx';
import { RemoteMirror } from './RemotePlayer.jsx';
import { useDevices, useWatchDevices } from './devices.js';
import { activeDevice } from './devicesClaim.js';
import { usePlayerValue } from './player.jsx';

// Immer dasselbe Element: Eine neue Abfrage der Geräte zeichnet die Leiste nur neu, wo sich für sie etwas ändert
const BAR = <PlayerBar />;

export default function PlayerSlot() {
  const { others, target } = useDevices();
  const playingHere = usePlayerValue((p) => p.playing);
  const device = activeDevice(others, target, playingHere);
  // Solange die Leiste ein anderes Gerät zeigt (und die App zu sehen ist), öfter nachsehen
  useWatchDevices(Boolean(device));
  if (!device) return BAR;
  // Ohne Titel dort gibt es nichts zu spiegeln: Die eigene Leiste bleibt, dazu der Hinweis "Verbunden mit …"
  if (!device.track) {
    return (
      <>
        {BAR}
        <ConnectHint device={device} />
      </>
    );
  }
  return (
    <>
      {/* key: Wechselt das Gerät, beginnt die Leiste frisch (Warteschlange, offener großer Player) */}
      <RemoteMirror key={device.id} device={device}>
        {BAR}
      </RemoteMirror>
      <ConnectHint device={device} />
    </>
  );
}
