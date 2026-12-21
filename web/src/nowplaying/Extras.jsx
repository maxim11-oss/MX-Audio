import { DevicesButton, openDevices } from '../Devices.jsx';
import { Icon } from '../icons.jsx';
import VideoSwitch from '../VideoSwitch.jsx';
import { SleepButton } from './Sleep.jsx';

export function Extras({ p, track, narrow, tablet, inlineLyrics, toggleLyrics, show }) {
  return (
    <>
      {/* Auf dem Handy unten nur Symbole; Radio, Schlummern, Album und Künstler stehen im Menü oben rechts */}
      {narrow ? (
        // Wie bei Spotify nur Symbole: links die Geräte, rechts Songtext (schaltet auf kleines Cover mit Songtext,
        // das kann die Karte darunter nicht) und Warteschlange. Klang und Equalizer liegen auf der Seite über dem
        // Player beim Reiter "Klang" (seit 29.11.2026 nicht mehr in dieser Reihe, Spotify hat dort keinen).
        <div className="np-extras np-extras-phone">
          {/* Andere Geräte des Kontos steuern (Devices.jsx) */}
          <DevicesButton size={22} />
          {/* Läuft die Wiedergabe auf einem anderen Gerät, steht sein Name in Grün daneben (wie bei Spotify); er öffnet
              wie das Symbol MX Connect */}
          {p.remote && (
            <button className="np-device-name" onClick={openDevices} aria-label={`Spielt auf ${p.remote.name}. MX Connect öffnen`}>
              {p.remote.name}
            </button>
          )}
          <span className="np-extras-gap" />
          {p.sleep && <SleepButton />}
          <button className={inlineLyrics ? 'icon-btn lit' : 'icon-btn'} onClick={toggleLyrics} aria-pressed={inlineLyrics} aria-label="Songtext">
            <Icon name="lyrics" size={22} />
          </button>
          <button className="icon-btn" onClick={() => show('queue')} aria-label="Warteschlange">
            <Icon name="queue" size={22} />
          </button>
        </div>
      ) : tablet ? (
        // Tablet: sonst keine Extras, aber Geräte steuern gehört dazu (Devices.jsx)
        <div className="np-extras np-extras-tablet">
          <DevicesButton size={22} />
          {p.remote && (
            <button className="np-device-name" onClick={openDevices} aria-label={`Spielt auf ${p.remote.name}. MX Connect öffnen`}>
              {p.remote.name}
            </button>
          )}
          {p.sleep && <SleepButton />}
          {p.video && !p.videoActive && <VideoSwitch />}
        </div>
      ) : (
        <div className="np-extras">
          {/* MX Connect: Wie bei Spotify steht in Grün, wo es spielt. Radio und Schlummern gingen nur hier am
              Gerät (Radio hätte hier statt dort angefangen), deshalb fallen sie dann weg */}
          {p.remote ? (
            <button className="np-device-name" onClick={openDevices} aria-label={`Wiedergabe auf ${p.remote.name}. MX Connect öffnen`}>
              <Icon name="devices" size={16} /> Wiedergabe auf {p.remote.name}
            </button>
          ) : !track.spotify && !track.local && (
            <button className="ghost" onClick={() => p.startRadio(track.id)} title="Ähnliche Titel abspielen" aria-label="Radio starten">
              <Icon name="radio" size={18} /> Radio starten
            </button>
          )}
          {!p.remote && <SleepButton />}
        </div>
      )}
    </>
  );
}
