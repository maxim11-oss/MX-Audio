import { Icon } from '../icons.jsx';
import { openDevices } from '../Devices.jsx';
import Menu from '../Menu.jsx';
import { openArtist } from '../ArtistLinks.jsx';
import { SleepEntry } from './Sleep.jsx';

// "Aus dem Album" wird zu "Wiedergabe aus Album" (wie bei Spotify), andere Angaben bleiben
const originLabel = (label) => (/^Aus (dem|der) /.test(label) ? `Wiedergabe aus ${label.replace(/^Aus (dem|der) /, '')}` : label);

export function PhoneTop({ track, p, artists, go, onClose }) {
  return (
    <header className="np-top">
      <button className="icon-btn" onClick={onClose} aria-label="Schließen">
        <Icon name="back" size={24} />
      </button>
      {(p.origin || track.album) ? (
        // Spielt es auf einem anderen Gerät („Spielt auf PC“), öffnet die Kopfzeile MX Connect
        p.remote ? (
          <button className="np-origin" onClick={openDevices} aria-label={`Spielt auf ${p.remote.name}. MX Connect öffnen`}>
            <small>{originLabel(p.origin ? p.origin.label : 'Aus dem Album')}</small>
            <strong>{p.origin ? p.origin.name : track.album}</strong>
          </button>
        ) : // Wird aus dem Album gehört, führt die Kopfzeile dorthin
        track.albumId && (!p.origin || /Album/.test(p.origin.label)) ? (
          <button className="np-origin" onClick={() => go({ type: 'album', id: track.albumId })} aria-label={`Zum Album ${track.album}`}>
            <small>{originLabel(p.origin ? p.origin.label : 'Aus dem Album')}</small>
            <strong>{p.origin ? p.origin.name : track.album}</strong>
          </button>
        ) : (
          <p>
            <small>{originLabel(p.origin ? p.origin.label : 'Aus dem Album')}</small>
            <strong>{p.origin ? p.origin.name : track.album}</strong>
          </p>
        )
      ) : (
        <span />
      )}
      <Menu label="Mehr zum Titel" icon="more">
        {!track.spotify && !track.local && (
          <button role="menuitem" onClick={() => window.dispatchEvent(new CustomEvent('app:add-to-playlist', { detail: [{ id: track.id, name: track.name }] }))}>
            Zur Playlist hinzufügen
          </button>
        )}
        {track.albumId && (
          <button role="menuitem" onClick={() => go({ type: 'album', id: track.albumId })}>
            Zum Album
          </button>
        )}
        {/* Bei mehreren Künstlern führt jeder Name unter dem Titel selbst zu seiner Seite */}
        {artists.length === 1 ? (
          <button role="menuitem" onClick={() => openArtist(artists[0], go)}>
            Zum Künstler
          </button>
        ) : (
          !artists.length &&
          track.artistId && (
            <button role="menuitem" onClick={() => go({ type: 'artist', id: track.artistId, name: track.mainArtist || track.artist.split(', ')[0] })}>
              Zum Künstler
            </button>
          )
        )}
        {!p.remote && <SleepEntry sleep={p.sleep} sleepIn={p.sleepIn} />}
      </Menu>
    </header>
  );
}
