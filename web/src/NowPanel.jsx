import { cover } from './api.js';
import { Cover } from './Cover.jsx';
import { CoverSwap } from './CoverSwap.jsx';
import { Icon } from './icons.jsx';
import { openContextMenu } from './Menu.jsx';
import { openInMusic } from './musicNav.js';
import { TrackContextMenu } from './TrackMenu.jsx';
import ArtistLinks, { openArtistTarget } from './ArtistLinks.jsx';
import { artistsOf } from './artistNames.js';
import { QueueActions } from './nowplaying/Upcoming.jsx';
import { useSource } from './nowplaying/source.js';
import { useMobileLine } from './unterwegs/stream.js';
import { usePlayerActions, usePlayerValue } from './player.jsx';
import VideoSwitch from './VideoSwitch.jsx';
import { useArtist } from './useArtist.js';
import { CreditsPanelCard } from './credits.jsx';
import { DnaCard } from './dna.jsx';
import { Heart } from './konzept/Heart.jsx';

// Rechte Spalte am PC, wie „Läuft gerade“ bei Spotify: großes Cover, Titel, Künstler, was als Nächstes kommt
export default function NowPanel({ onBig, onQueue, onClose }) {
  // Nur die Ausschnitte, die die Spalte zeigt: Lautstärke, Pause oder Position zeichnen sie nicht neu
  const track = usePlayerValue((p) => p.track);
  const origin = usePlayerValue((p) => p.origin);
  const index = usePlayerValue((p) => p.index);
  const next = usePlayerValue((p) => p.queue[p.index + 1]);
  const videoActive = usePlayerValue((p) => p.videoActive);
  const hasVideo = usePlayerValue((p) => Boolean(p.video));
  const favorite = usePlayerValue((p) => (p.track ? p.isFavorite(p.track) : false));
  const { toggleFavorite, jumpTo } = usePlayerActions();
  const file = useSource(track?.spotify || track?.local ? null : track?.id);
  const source = useMobileLine(track?.id) || file;
  const artist = useArtist(track?.spotify ? null : track?.artistId, track?.spotify ? null : track?.mainArtist);
  if (!track) return null;

  const hasArtists = artistsOf(track).length > 0;
  const artistName = track.mainArtist || track.artist.split(', ')[0];
  const about = artist?.about || '';

  return (
    <aside className="now-panel" aria-label="Läuft gerade">
      <header className="panel-head">
        <h2>{origin?.name || track.album || 'Läuft gerade'}</h2>
        <button className="icon-btn" onClick={onClose} aria-label="Spalte schließen">
          <Icon name="close" size={18} />
        </button>
      </header>
      <div className="now-panel-body">
        {/* Läuft das Musikvideo, liegt es über diesem Platz (VideoLayer.jsx) */}
        {videoActive ? (
          <div className="video-slot" data-video-slot />
        ) : (
          <button className="now-panel-cover" onClick={onBig} aria-label="Großen Player öffnen">
            <CoverSwap id={track.imageId} size={700} />
          </button>
        )}
        {hasVideo && <VideoSwitch />}

        <div className="now-panel-title" onContextMenu={(e) => openContextMenu(e, { atPointer: true })}>
          <TrackContextMenu track={track} />
          <div>
            <h3 title={track.name}>
              {track.albumId ? (
                <button className="link" onClick={() => openInMusic({ type: 'album', id: track.albumId })}>
                  <span className="player-clamp">{track.name}</span>
                </button>
              ) : (
                <span className="player-clamp">{track.name}</span>
              )}
            </h3>
            <p title={track.artist}>
              {hasArtists ? (
                <ArtistLinks track={track} go={openArtistTarget} />
              ) : track.artistId ? (
                <button className="link" onClick={() => openInMusic({ type: 'artist', id: track.artistId, name: artistName })}>
                  {track.artist}
                </button>
              ) : (
                track.artist
              )}
            </p>
          </div>
          {/* Lokale Dateien kennt Jellyfin nicht, also auch nicht als Favorit */}
          {!track.local && <button
            className={favorite ? 'icon-btn lit' : 'icon-btn'}
            onClick={() => toggleFavorite(track)}
            aria-pressed={favorite}
            aria-label={favorite ? 'Aus den Favoriten entfernen' : 'Zu den Favoriten'}
            title={favorite ? 'Aus den Favoriten entfernen' : 'Zu den Favoriten'}
          >
            <Heart on={favorite} id={track.id} />
          </button>}
        </div>
        {source && <p className="now-panel-source mono">{source}</p>}

        {artist && (
          <button className="now-panel-card now-panel-artist" onClick={() => openInMusic({ type: 'artist', id: artist.id, name: artist.name })}>
            {artist.hasImage && <img src={cover(artist.id, 500)} alt="" loading="lazy" decoding="async" />}
            <span className="now-panel-label">Über den Künstler</span>
            <strong>{artist.name}</strong>
            {about && <span className="now-panel-about">{about}</span>}
          </button>
        )}

        {/* Wer mitgewirkt hat, wie bei Spotify; „Alle anzeigen“ öffnet das Fenster (credits.jsx) */}
        <CreditsPanelCard track={track} key={track.id} />
        <DnaCard track={track} key={`dna-${track.id}`} variant="panel" onOpen={openInMusic} />

        <section className="now-panel-card now-panel-next" aria-label="Als Nächstes">
          <header>
            <h4>Als Nächstes</h4>
            <button className="link" onClick={onQueue}>
              Warteschlange öffnen
            </button>
          </header>
          {next ? (
            <div onContextMenu={(e) => openContextMenu(e, { atPointer: true })}>
              <TrackContextMenu track={next} onNext={null} queue={false} />
              <button className="now-panel-row" onClick={() => jumpTo(index + 1)}>
                <Cover id={next.imageId} size={80} />
                <span>
                  <strong title={next.name}>{next.name}</strong>
                  <small title={next.artist}>{next.artist}</small>
                </span>
              </button>
            </div>
          ) : (
            <p className="now-panel-empty">Danach ist die Warteschlange zu Ende.</p>
          )}
          <QueueActions />
        </section>
      </div>
    </aside>
  );
}
