// Abspiel-, Zufalls-, Download- und Bibliotheksknöpfe der Detailseiten
import { steer, useSteered } from '../../devices.js';
import { playsFrom } from '../../playsFrom.js';
import { Icon } from '../../icons.jsx';
import Menu from '../../Menu.jsx';
import { toTrack, usePlayerActions, usePlayerValue } from '../../player.jsx';
import { tap } from '../../haptics.js';
import { notice } from '../../toast.js';
import { isPinned, togglePin, usePins } from '../../pins.js';
import { inLibrary, toggleLibrary, useLibrary } from '../../library.js';
import { downloadSet, offlineAvailable, removeSet, setState, useOffline } from '../../offline.js';
import { addToPlaylist } from './shared.jsx';

// more: weitere Einträge für das Menü der Knopfzeile (etwa Umbenennen und Löschen einer Playlist)
// pin: Eintrag für "Anheften" im Menü (Handy: Pins oben in der Bibliothek, PC: in der Seitenleiste); dieselbe
// Angabe füttert den Knopf "Zur Bibliothek hinzufügen" (LibraryButton)
// download: was der Download-Knopf festhält (offline.js), { type, id, name, imageId, sub }
// Herunterladen fürs Offline-Hören (nur am Handy): leer, lädt (mit Fortschritt) oder fertig. Fertig öffnet ein
// Menü zum Entfernen; was automatisch geladen ist (Favoriten, Angeheftetes), sagt das dort.
function DownloadButton({ desc }) {
  useOffline();
  if (!offlineAvailable || !desc) return null;
  const state = setState(desc.type, desc.id);
  if (state.state === 'none') {
    return (
      <button className="secondary dl-btn" onClick={() => downloadSet(desc).catch(() => {})} aria-label="Herunterladen" title="Herunterladen">
        <Icon name="download" size={18} /> <span className="btn-text">Herunterladen</span>
      </button>
    );
  }
  const busy = state.state !== 'done';
  const label = busy ? `Lädt ${state.have} von ${state.total}` : 'Heruntergeladen';
  return (
    <span className={busy ? 'dl-wrap busy' : 'dl-wrap'} style={busy && state.total ? { '--dl': `${Math.round((state.have / state.total) * 100)}%` } : undefined}>
      <Menu label={label} icon={busy ? 'download' : 'downloaded'} className={busy ? 'secondary dl-btn busy' : 'secondary dl-btn done'}>
        {state.manual ? (
          <button role="menuitem" onClick={() => removeSet(desc.type, desc.id)}>
            {busy ? 'Download abbrechen' : 'Download entfernen'}
          </button>
        ) : (
          <button role="menuitem" disabled>
            Automatisch geladen (Favoriten oder angeheftet)
          </button>
        )}
      </Menu>
    </span>
  );
}

// Zur Bibliothek hinzufügen oder daraus entfernen (wie bei Spotify: Plus im Kreis, danach grüner Haken).
// entry: { type: 'album' | 'artist' | 'playlist', id, ... }. Entfernen löst auch das Anheften (library.js).
function LibraryIcon({ on, size = 24 }) {
  return (
    <svg className={on ? 'lib-icon on' : 'lib-icon'} width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {on ? (
        <>
          <circle cx="12" cy="12" r="9.500" fill="currentColor" stroke="none" />
          <path d="M7.800 12.300l3 3 5.400-6" stroke="#000" strokeWidth="2.200" />
        </>
      ) : (
        <>
          <circle cx="12" cy="12" r="9.500" />
          <path d="M12 7.500v9M7.500 12h9" />
        </>
      )}
    </svg>
  );
}

const switchLibrary = (entry) => {
  tap();
  notice(toggleLibrary(entry) ? 'Zur Bibliothek hinzugefügt' : 'Aus der Bibliothek entfernt');
};
export function LibraryButton({ entry }) {
  const inside = inLibrary(useLibrary(), entry.id);
  const label = inside ? 'Aus Bibliothek entfernen' : 'Zur Bibliothek hinzufügen';
  return (
    <button
      className={inside ? 'secondary lib-add on' : 'secondary lib-add'}
      onClick={() => switchLibrary(entry)}
      aria-pressed={inside}
      aria-label={label}
      title={label}
    >
      <LibraryIcon on={inside} /> <span className="btn-text">{label}</span>
    </button>
  );
}

// Zufall wie bei Spotify: Der Knopf im Kopf schaltet nur um, gespielt wird allein über den Abspielknopf. Ist ein
// anderes Gerät gewählt (MX Connect), gilt dessen Zustand wie in der Player-Leiste, und der eigene zieht mit.
export function useShuffle() {
  const local = usePlayerValue((p) => p.shuffle);
  const { toggleShuffle } = usePlayerActions();
  const remote = useSteered((device) => (device.track ? device.id : undefined));
  const remoteOn = useSteered((device) => device.shuffle === true);
  const on = remote ? remoteOn : local;
  const toggle = () => {
    tap();
    if (remote) steer(remote, 'toggleShuffle');
    if (!remote || local === on) toggleShuffle();
  };
  return [on, toggle];
}

export function ShuffleButton({ on, onClick }) {
  return (
    <button className="secondary shuffle" onClick={onClick} aria-pressed={on} aria-label="Zufällige Reihenfolge" title="Zufällige Reihenfolge">
      <Icon name="shuffle" size={16} /> <span className="btn-text">Zufällig</span>
    </button>
  );
}

// Welcher Titel läuft, wie ihn die Leiste unten zeigt: der eigene oder der des anderen Geräts (MX Connect)
export function useNow() {
  const own = {
    device: null,
    trackId: usePlayerValue((p) => p.track?.id),
    albumId: usePlayerValue((p) => p.track?.albumId),
    origin: usePlayerValue((p) => p.origin),
    playing: usePlayerValue((p) => p.playing),
  };
  const other = {
    device: useSteered((d) => (d.track ? d.id : undefined)),
    trackId: useSteered((d) => d.track?.id),
    albumId: useSteered((d) => d.track?.albumId),
    origin: useSteered((d) => d.origin) || null,
    playing: useSteered((d) => d.playing) === true,
  };
  return other.device ? other : own;
}

// Woraus gerade gehört wird: live(from) ist 'playing', 'paused' oder null
export function useLive() {
  const { trackId, albumId, origin, playing } = useNow();
  return (from) => (trackId && playsFrom(from, origin, albumId) ? (playing ? 'playing' : 'paused') : null);
}

// Abspielknopf einer Seite wie bei Spotify: Läuft sie gerade, hält er an (zwei Striche), danach geht es an derselben
// Stelle weiter. Sonst beginnt er sie von vorn (start). Gibt [spielt gerade, Druck auf den Knopf] zurück.
export function usePlayToggle(from, start) {
  const { toggle } = usePlayerActions();
  const { device } = useNow();
  const live = useLive()(from);
  const press = () => {
    if (!live) return start();
    return device ? steer(device, live === 'playing' ? 'pause' : 'play') : toggle({ own: true });
  };
  return [live === 'playing', press];
}

// Der große grüne Knopf im Kopf einer Seite
export function PlayButton({ from, start, disabled, text = 'Abspielen' }) {
  const [on, press] = usePlayToggle(from, start);
  return (
    <button className="primary" onClick={press} disabled={disabled} aria-label={on ? 'Pause' : text}>
      <Icon name={on ? 'pause' : 'play'} size={16} /> <span className="btn-text">{on ? 'Pause' : text}</span>
    </button>
  );
}

// top/more: Zeilen am Anfang und am Ende des Menüs.
// libInMenu: Der Haken der Bibliothek steht als Zeile im Menü statt als eigener Knopf (eigene Playlists am Handy)
export function PlayButtons({ items, radioId, extra, top, more, pin, from, download, libInMenu = false }) {
  const pins = usePins();
  const library = useLibrary();
  const player = usePlayerActions();
  const [shuffle, toggleShuffle] = useShuffle();
  // Erst beim Antippen umrechnen: Bei langen Playlists kostete das sonst jedes Zeichnen
  const tracks = () => items.map(toTrack);
  const any = items.length > 0;
  return (
    <div className="actions">
      {/* Auf dem Handy werden daraus runde Symbolknöpfe, Abspielen groß am rechten Rand (wie bei Spotify).
          Zufällig steht überall direkt links neben Abspielen (Reihenfolge per CSS, app.css) */}
      <PlayButton from={from} start={() => player.playTracks(tracks(), 0, { shuffle, from })} disabled={!any} />
      <ShuffleButton on={shuffle} onClick={toggleShuffle} />
      {pin && !libInMenu && <LibraryButton entry={pin} />}
      <DownloadButton desc={download} />
      {radioId && (
        <button className="secondary" onClick={() => player.startRadio(radioId)} title="Ähnliche Titel abspielen" aria-label="Radio">
          <Icon name="radio" size={16} /> <span className="btn-text">Radio</span>
        </button>
      )}
      {(any || more || pin) && (
        <Menu label={more || pin ? 'Weitere Aktionen' : 'Alle Titel einreihen oder in eine Playlist legen'}>
          {top}
          {pin && (
            <button role="menuitem" onClick={() => togglePin(pin)}>
              {isPinned(pins, pin.id) ? 'Lösen' : 'Anheften'}
            </button>
          )}
          {any && (
            <>
              <button role="menuitem" onClick={() => player.playNext(tracks())}>Alle als Nächstes spielen</button>
              <button role="menuitem" onClick={() => player.addToQueue(tracks())}>Alle ans Ende der Warteschlange</button>
              {!items[0].spotify && !items[0].local && <button role="menuitem" onClick={() => addToPlaylist(items.map((item) => ({ id: item.Id, name: item.Name })))}>Alle zur Playlist hinzufügen …</button>}
            </>
          )}
          {more}
          {pin && libInMenu && (
            <button role="menuitem" onClick={() => switchLibrary(pin)}>
              {inLibrary(library, pin.id) ? 'Aus Bibliothek entfernen' : 'Zur Bibliothek hinzufügen'}
            </button>
          )}
        </Menu>
      )}
      {extra}
    </div>
  );
}
