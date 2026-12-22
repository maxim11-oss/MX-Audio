// Lokale Musik und Downloads
import { useEffect, useMemo } from 'react';
import { DOWNLOADS_FROM } from '../../playsFrom.js';
import { toTrack, usePlayerActions } from '../../player.jsx';
import { compareNames } from '../../sortName.js';
import { localItems, refreshLocal, useLocalMusic } from '../../localMusic.js';
import { sizeText, usage, useOffline } from '../../offline.js';
import { useShuffle, ShuffleButton, PlayButton } from './PlayButtons.jsx';
import { TrackList } from './TrackList.jsx';
import { Status } from './shared.jsx';

// Musik aus Ordnern auf diesem PC (localMusic.js): alle Titel nach Künstler, Album und Nummer. Wer Ordner wählen
// will, findet das in den Einstellungen unter Offline und Speicher.
export const LOCAL_FROM = { type: 'local', id: 'local', label: 'Von diesem PC', name: 'Lokale Musik' };
export function LocalPane() {
  const { local, error } = useLocalMusic();
  // Beim Öffnen kurz nachsehen, ob in den Ordnern etwas dazugekommen ist (nur stat je Datei, schnell)
  useEffect(() => {
    refreshLocal();
  }, []);
  const player = usePlayerActions();
  const [shuffle, toggleShuffle] = useShuffle();
  const all = local?.tracks;
  const items = useMemo(() => localItems(all || []), [all]);
  const tracks = useMemo(() => items.map(toTrack), [items]);
  const skipped = (all?.length || 0) - items.length;
  const meta = [`${items.length} Titel`, local?.scanning && 'wird eingelesen …', skipped > 0 && `${skipped} nicht abspielbar (Apple Lossless)`].filter(Boolean).join(' · ');
  return (
    <>
      <header className="detail plain dd-head">
        <div>
          <h1>Lokale Musik</h1>
          <p className="detail-meta">{meta}</p>
          <p className="dd-meta">{meta}</p>
          <div className="actions">
            <PlayButton from={LOCAL_FROM} start={() => player.playTracks(tracks, 0, { shuffle, from: LOCAL_FROM })} disabled={!tracks.length} />
            <ShuffleButton on={shuffle} onClick={toggleShuffle} />
          </div>
        </div>
      </header>
      {items.length ? (
        <TrackList items={items} showAlbum table from={LOCAL_FROM} />
      ) : (
        <Status error={error} empty={!local ? undefined : local.scanning ? 'Wird eingelesen …' : 'In den gewählten Ordnern liegt keine Musik, die MX Audio abspielen kann. Ordner wählst du in den Einstellungen unter Offline und Speicher.'} />
      )}
    </>
  );
}

// Die Bibliothek auf dem Handy ohne gewählten Chip, wie bei Spotify: oben die Favoriten, dann Playlists und
// zuletzt gehörte Alben gemischt, nach dem letzten Hören oder nach Namen sortiert
// Was offline da ist (Handy): Sammlungen, ganz oder teilweise heruntergeladen, und alle Titel zum Abspielen
export function Downloads() {
  const { index, progress } = useOffline();
  const player = usePlayerActions();
  const [shuffle, toggleShuffle] = useShuffle();
  // Der Speicher kennt die Titel im Format des Players; die Liste zeichnet Jellyfin-Einträge: Felder zurückübersetzen
  const items = useMemo(
    () =>
      Object.values(index.tracks)
        .map(({ track: t }) => ({
          Id: t.id,
          Name: t.name,
          Artists: t.artists?.length ? t.artists.map((a) => a.name) : t.artist ? [t.artist] : [],
          AlbumArtist: t.mainArtist || t.artist || '',
          Album: t.album || '',
          AlbumId: t.albumId || null,
          // Mit Namen, sonst verlöre ein aus der Liste gestarteter Titel die Links zu seinen Künstlern
          ArtistItems: t.artists?.length ? t.artists.filter((a) => a.id).map((a) => ({ Id: a.id, Name: a.name })) : t.artistId ? [{ Id: t.artistId, Name: t.mainArtist || t.artist }] : [],
          ...(t.imageId && t.imageId === t.albumId ? { AlbumPrimaryImageTag: 'x' } : t.imageId ? { ImageTags: { Primary: 'x' } } : {}),
          RunTimeTicks: (t.durationMs || 0) * 10000,
          UserData: { IsFavorite: Boolean(t.favorite) },
          HasLyrics: Boolean(t.hasLyrics),
          NormalizationGain: t.gainDb ?? undefined,
        }))
        .sort(compareNames),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [Object.keys(index.tracks).join('|')]
  );
  // Abgespielt wird in der Reihenfolge, die zu sehen ist (nicht in der des Herunterladens)
  const tracks = useMemo(() => items.map((item) => index.tracks[item.Id]?.track).filter(Boolean), [items, index]);
  const { count, bytes } = usage();
  const left = progress.total - progress.done;
  return (
    <>
      {/* dd-head: am PC derselbe Kopf wie Alben und Playlists (runder Abspielknopf, detail-desktop.css); am Handy
          gilt weiter detail-meta, am PC dd-meta */}
      <header className="detail plain dd-head">
        <div>
          <h1>Heruntergeladen</h1>
          <p className="detail-meta">
            {count} Titel · {sizeText(bytes)}
            {left > 0 && ` · lädt noch ${left}`}
          </p>
          <p className="dd-meta">
            {count} Titel · {sizeText(bytes)}
            {left > 0 && ` · lädt noch ${left}`}
          </p>
          <div className="actions">
            <PlayButton from={DOWNLOADS_FROM} start={() => player.playTracks(tracks, 0, { shuffle, from: DOWNLOADS_FROM })} disabled={!tracks.length} />
            <ShuffleButton on={shuffle} onClick={toggleShuffle} />
          </div>
        </div>
      </header>
      {/* Wie bei Spotify: die heruntergeladenen Titel selbst, nicht die Sammlungen dahinter */}
      {items.length ? (
        <TrackList items={items} showAlbum table from={DOWNLOADS_FROM} />
      ) : (
        <Status empty="Noch nichts heruntergeladen. Der Pfeil auf Alben und Playlists lädt sie aufs Handy; Favoriten und Angeheftetes kommen im WLAN von selbst." />
      )}
    </>
  );
}
