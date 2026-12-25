// Albumseite
import { useEffect, useState } from 'react';
import { fromAlbum } from '../../playsFrom.js';
import { api, isNative, jf } from '../../api.js';
import { useHeardPlays } from '../../heardPlays.js';
import { useTint } from '../../tint.js';
import { touchWide } from '../../tablet.js';
import { ZoomableCover } from '../../CoverZoom.jsx';
import { TrackViewMenu } from '../../trackView.jsx';
import { loadAlbum, peekAlbum } from '../../offline.js';
import { useLoad } from './loading.jsx';
import { useNarrow } from '../../narrow.js';
import Farbfeld from '../../konzept/Farbfeld.jsx';
import { imageOf, Status } from './shared.jsx';
import { tintStyle, ddStyle, titleStep, lengthText, useHeadPast, DetailBar } from './DetailHead.jsx';
import { PlayButtons } from './PlayButtons.jsx';
import { TrackList } from './TrackList.jsx';
import { AlbumGrid } from './Grids.jsx';
import { openArtist, openSearch } from '../../ArtistLinks.jsx';
import { tidyArtists } from '../../artistNames.js';
import { albumKind } from '../../albumKind.js';

// Künstler im Albumkopf, jeder ein eigener Link. Jellyfin führt "Kanye West, Ty Dolla $ign" als einen Albumkünstler;
// zerlegt wird wie in den Titelzeilen (tidyArtists), ein Teil ohne Id wird beim Klick über den Namen gesucht.
function AlbumArtists({ artist, open, italic = false }) {
  const list = tidyArtists([{ id: artist.Id, name: artist.Name }]);
  const go = (target) => (target?.type === 'search' ? openSearch(target.term) : target && open(target));
  return list.map((entry, i) => (
    <span key={`${i}:${entry.name}`}>
      {i > 0 && ', '}
      <button className="link" onClick={() => openArtist(entry, go)}>
        {italic ? <em>{entry.name}</em> : entry.name}
      </button>
    </span>
  ));
}

// Ein öffentliches Cover (Spotify, Apple Music) für ein Album, das in Jellyfin keins hat
function usePublicCover(artist, album, wanted) {
  const [url, setUrl] = useState(null);
  useEffect(() => {
    setUrl(null);
    if (!wanted || isNative || !artist || !album) return undefined;
    let alive = true;
    api(`/covers/find?${new URLSearchParams({ artist, album, title: '' })}`)
      .then((data) => alive && setUrl(data?.url || null))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [artist, album, wanted]);
  return url;
}

export function AlbumDetail({ id, open, preview }) {
  const { data, error } = useLoad(
    () => loadAlbum(id),
    [id],
    () => peekAlbum(id)
  );
  const artistId = data?.[0].AlbumArtists?.[0]?.Id;
  const more = useLoad(
    () => (artistId ? jf('Items', { albumArtistIds: artistId, includeItemTypes: 'MusicAlbum', recursive: true, sortBy: 'ProductionYear,SortName', sortOrder: 'Descending', limit: 13 }) : Promise.resolve({ Items: [] })),
    [artistId]
  );
  // Vor jedem frühen return: Hooks laufen bei jedem Aufruf in derselben Reihenfolge
  const head = data?.[0];
  const publicCover = usePublicCover(head?.AlbumArtists?.[0]?.Name || head?.AlbumArtist, head?.Name, Boolean(head) && !imageOf(head));
  // Farbverlauf oben wie bei Spotify (am Handy, siehe phone.css)
  const tint = useTint(head ? imageOf(head) : preview?.imageId);
  const [headRef, headPast] = useHeadPast();
  // Handy: Die Leiste oben erscheint schon, wenn der Titel unter ihr verschwindet (wie bei Spotify), nicht erst mit dem
  // ganzen Kopf; sonst käme sie bei kurzen Alben nie (konzept/plus.css)
  const [titleRef, titlePast] = useHeadPast();
  const narrow = useNarrow();
  const past = narrow ? titlePast : headPast;
  // Spalte „Wiedergaben“: gezählt wie die Statistik (server/music.js /plays), nicht Jellyfins doppelt zählendes PlayCount
  const trackIds = data ? data[1].Items.map((t) => t.Id).join(',') : '';
  // Nach jedem zu Ende gehörten Titel steigt die Zahl sofort (heardPlays.js)
  const heard = useHeardPlays(trackIds);
  // Aus dem Raster geöffnet sind Bild und Name schon bekannt: Der Kopf steht sofort, der Rest lädt nach
  if (!data && (error || !preview?.name)) return <Status error={error} />;
  const [album, tracks] = data ? [data[0], data[1].Items] : [{ Name: preview.name }, []];
  const artist = album.AlbumArtists?.[0];
  // Album, EP oder Single nach denselben Regeln wie auf der Künstlerseite (albumKind.js)
  const kind = { album: 'Album', ep: 'EP', single: 'Single' }[albumKind(data ? { ...album, ChildCount: album.ChildCount || tracks.length, RunTimeTicks: album.RunTimeTicks || tracks.reduce((sum, t) => sum + (t.RunTimeTicks || 0), 0) } : album)];
  const discs = [...new Set(tracks.map((t) => t.ParentIndexNumber ?? 1))];
  const others = (more.data?.Items || []).filter((a) => a.Id !== id).slice(0, 12);
  // Abgespielt wird die Datei, wie sie auf dem Server liegt; haben alle Titel dasselbe Format, steht es im Kopf
  const formats = [...new Set(tracks.map((t) => sourceLine(t, false)).filter(Boolean))];
  return (
    <>
      <DetailBar title={album.Name} tint={tint} past={past} items={tracks} from={fromAlbum(id, album.Name)} />
      <div className="album-main" style={tintStyle(tint)}>
      {/* Handy: Das Cover dieses Albums als weiches Farbfeld hinter dem Kopf (konzept/licht.css) */}
      {narrow && tint && <Farbfeld className="kopf-feld" imageId={head ? imageOf(head) : preview?.imageId} />}
      {/* Der Kopf als Plattenhülle: großes Cover, der Titel in voller Display-Größe, der Künstler kursiv darunter
          und die Fakten in der Schrift für Daten (siehe .album-head in app.css) */}
      <header ref={headRef} className="detail album-head dd-head" style={ddStyle(tint, head ? imageOf(head) : preview?.imageId)}>
        {/* Am Touch-Tablet 480: Bei dichtem Bildschirm (2,25) wird so ein 640-px-Bild für die 232 CSS-px des Kopfes angefragt, nicht eins mit 960 px (pixels() in api.js) */}
        {/* Klick aufs Cover zeigt es groß (CoverZoom.jsx) */}
        <ZoomableCover id={data ? imageOf(album) || publicCover : preview.imageId} size={data ? (touchWide() ? 480 : 640) : 360} label={`Cover von ${album.Name || 'diesem Album'} groß anzeigen`} />
        <div>
          <h1 ref={titleRef} className={[album.Name?.length > 34 && 'long', titleStep(album.Name)].filter(Boolean).join(' ') || undefined}>{album.Name}</h1>
          {/* PC: Meta-Zeile (Art · Künstler · Jahr · Titel · Dauer); .album-by und .album-facts gelten am Handy */}
          <p className="dd-meta">
            {kind} ·{' '}
            {artist ? (
              <AlbumArtists artist={artist} open={open} />
            ) : (
              album.AlbumArtist && <span>{album.AlbumArtist}</span>
            )}
            {data && album.ProductionYear && <> · {album.ProductionYear}</>}
            {data && <> · {tracks.length} Titel · {lengthText(tracks)}</>}
          </p>
          {/* Beim Laden steht die Zeile leer da, sonst rutschte darunter alles nach */}
          {!data && <p className="album-by">{'\u00a0'}</p>}
          {(artist || album.AlbumArtist) && (
            <p className="album-by">
              von{' '}
              {artist ? (
                <AlbumArtists artist={artist} open={open} italic />
              ) : (
                <em>{album.AlbumArtist}</em>
              )}
            </p>
          )}
          <p className="album-facts mono">{[kind, data && album.ProductionYear, data && `${tracks.length} Titel`, data && lengthText(tracks)].filter(Boolean).join(' · ')}</p>
          {formats.length === 1 && <p className="detail-source mono">Originaldatei · {formats[0]}</p>}
          <PlayButtons
            items={tracks}
            radioId={id}
            from={fromAlbum(id, album.Name)}
            pin={data && { type: 'album', id, name: album.Name, imageId: imageOf(album) || null, sub: [kind, artist?.Name || album.AlbumArtist].filter(Boolean).join(' · ') }}
            download={data && { type: 'album', id, name: album.Name, imageId: imageOf(album) || null, sub: [kind, artist?.Name || album.AlbumArtist].filter(Boolean).join(' · ') }}
            extra={<TrackViewMenu />}
          />
        </div>
      </header>
      {!data && <Status />}
      {discs.length > 1 ? (
        discs.map((disc) => (
          <section key={disc}>
            <h2 className="disc-title">CD {disc}</h2>
            <TrackList items={tracks.filter((t) => (t.ParentIndexNumber ?? 1) === disc)} context={tracks} numbered table view plays={heard} from={fromAlbum(id, album.Name)} />
          </section>
        ))
      ) : (
        data && (tracks.length ? <TrackList items={tracks} numbered table view plays={heard} from={fromAlbum(id, album.Name)} /> : <p className="widget-note">In diesem Album sind keine Titel.</p>)
      )}
      </div>
      {others.length > 0 && (
        <>
          <h2 className="section-title">Mehr von {artist.Name}</h2>
          <AlbumGrid albums={others} open={open} swipe />
        </>
      )}
    </>
  );
}

// Gleiche Beschreibung wie sourceLine in NowPlaying.jsx, hier eine Kopie, damit Music nicht den ganzen großen Player in die Hauptdatei zieht
function sourceLine(item, withBitrate = true) {
  const source = item.MediaSources?.[0];
  const stream = source?.MediaStreams?.find((s) => s.Type === 'Audio');
  if (!source || !stream) return null;
  return [
    (stream.Codec || source.Container || '').toUpperCase(),
    stream.SampleRate && `${(stream.SampleRate / 1000).toLocaleString('de')} kHz`,
    stream.BitDepth && `${stream.BitDepth} Bit`,
    withBitrate && source.Bitrate && `${Math.round(source.Bitrate / 1000)} kbit/s`,
  ]
    .filter(Boolean)
    .join(' · ');
}
