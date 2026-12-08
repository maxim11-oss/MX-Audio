// Künstlerseite
import { Suspense, useState } from 'react';
import { fromArtist } from '../../playsFrom.js';
import { jf } from '../../api.js';
import { Icon } from '../../icons.jsx';
import { Cover } from '../../Cover.jsx';
import { useNarrow } from '../../narrow.js';
import { toTrack, usePlayerActions } from '../../player.jsx';
import { isSingleOrEp } from '../../albumKind.js';
import { useTint } from '../../tint.js';
import { useLoad } from './loading.jsx';
import { imageOf, Status } from './shared.jsx';
import { ddStyle, titleStep, useHeadPast, DetailBar } from './DetailHead.jsx';
import { LibraryButton, useShuffle, ShuffleButton, PlayButton } from './PlayButtons.jsx';
import { AlbumGrid, ArtistGrid, allArtistSongs, ArtistRow } from './Grids.jsx';
import { TrackList } from './TrackList.jsx';
import { MissingAlbums } from './lazy.js';

// Zählzeile im Künstlerkopf, z. B. „3 Alben · 1 Single oder EP“. Liefert die Teile als Liste; die Aufrufer fügen sie
// mit ihrem Trennzeichen zusammen. Eine leere Liste heißt: keine Zeile zeigen.
function artistCounts(albums, singles) {
  // Nullen fallen weg; bei reinen Gastauftritten (beides 0) gibt es keine Zeile
  return [
    albums > 0 && `${albums} ${albums === 1 ? 'Album' : 'Alben'}`,
    singles > 0 && (singles === 1 ? '1 Single oder EP' : `${singles} Singles und EPs`),
  ].filter(Boolean);
}

export function ArtistDetail({ id, name, open, preview }) {
  const player = usePlayerActions();
  const narrow = useNarrow();
  const { data, error } = useLoad(
    () =>
      Promise.all([
        jf(`Items/${id}`),
        jf('Items', { artistIds: id, includeItemTypes: 'Audio', recursive: true, sortBy: 'PlayCount,SortName', sortOrder: 'Descending', limit: 10 }),
        jf('Items', { albumArtistIds: id, includeItemTypes: 'MusicAlbum', recursive: true, fields: 'ChildCount,RunTimeTicks', sortBy: 'ProductionYear,SortName', sortOrder: 'Descending' }),
        jf(`Artists/${id}/Similar`, { limit: 10 }).catch(() => ({ Items: [] })),
      ]).then(async (all) => {
        // Kennt Jellyfin keine Ähnlichen, gelten Künstler aus denselben Genres der Bibliothek
        const genres = (all[0].GenreItems || []).slice(0, 3).map((g) => g.Id);
        if (!all[3].Items.some((a) => a.Id !== id && a.Name !== all[0].Name) && genres.length) {
          all[3] = await jf('Artists/AlbumArtists', { genreIds: genres.join(','), limit: 14 }).catch(() => ({ Items: [] }));
        }
        return all;
      }),
    [id]
  );
  // Handy: gewählte Art der Diskografie, aufgeklappte Beliebt-Liste und aufgeklappte Biografie
  const [disco, setDisco] = useState(null);
  const [moreTop, setMoreTop] = useState(false);
  const [bioOpen, setBioOpen] = useState(false);
  // Ohne eigenes Bild steht das Cover des neuesten Albums im Kopf
  const art = data ? (imageOf(data[0]) ? { id: data[0].Id, round: true } : { id: data[2].Items.map(imageOf).find(Boolean) || null, round: false }) : { id: preview?.imageId || null, round: true };
  const tint = useTint(art.id);
  const [headRef, past] = useHeadPast();
  const [problem, setProblem] = useState(null);
  const [shuffle, toggleShuffle] = useShuffle();
  const playAll = async () => {
    setProblem(null);
    try {
      const years = data ? new Map(data[2].Items.filter((a) => a.ProductionYear).map((a) => [a.Id, a.ProductionYear])) : undefined;
      const songs = await allArtistSongs(id, years);
      player.playTracks(songs.Items.map(toTrack), 0, { shuffle, from: fromArtist(id, artist.Name || name) });
    } catch (err) {
      setProblem(err.message);
    }
  };
  if (!data && (error || !preview?.name)) return <Status error={error} />;
  const [artist, top, albumData, similar] = data || [{ Name: preview.name }, { Items: [] }, { Items: [] }, { Items: [] }];
  // Jellyfin unterscheidet Alben und Singles nicht sicher: Feld falls da, sonst Titelzahl und Laufzeit (albumKind.js)
  const albums = albumData.Items.filter((a) => !isSingleOrEp(a));
  const singles = albumData.Items.filter(isSingleOrEp);
  const played = top.Items.filter((t) => t.UserData?.PlayCount > 0).slice(0, 5);
  // Jellyfin führt manche Künstler doppelt – auch der Namensvetter gehört nicht in die eigene Liste
  const others = similar.Items.filter((a) => a.Id !== id && a.Name !== artist.Name).slice(0, narrow ? 10 : 8);
  // Handy: Beliebt (5, aufklappbar auf 10), Diskografie mit Chips, Biografie
  const popular = top.Items.slice(0, moreTop ? 10 : 5);
  const kinds = [
    ['albums', 'Alben', albums],
    ['singles', 'Singles und EPs', singles],
  ].filter(([, , list]) => list.length);
  const kind = kinds.find(([key]) => key === disco) || kinds[0];
  const bio = String(artist.Overview || '').replace(/<[^>]*>/g, '').trim();
  const photo = data ? imageOf(artist) : art.id;
  const pin = data && { type: 'artist', id, name: artist.Name || name, imageId: imageOf(artist) || null, sub: 'Künstler' };
  return (
    <>
      <DetailBar title={artist.Name || name} tint={tint} past={past} from={fromArtist(id, artist.Name || name)} onPlay={playAll} />
      <header ref={headRef} className={(art.id ? (art.round ? 'detail tinted artist' : 'detail tinted') : 'detail tinted plain') + ' dd-head' + (data && !photo ? ' no-photo' : '')} style={ddStyle(tint, art.id)}>
        {/* Immer dieselbe Größe: Mit 360 beim Laden und 520 danach war es eine neue Adresse, das Bild lud neu und
            der Kreis stand kurz leer */}
        {art.id && <Cover id={art.id} size={520} eager />}
        <div>
          <p className="dd-kind">Künstler</p>
          <h1 className={titleStep(artist.Name || name)}>{artist.Name || name}</h1>
          {data && artistCounts(albums.length, singles.length).length > 0 && (
            <p className="dd-meta">
              {artistCounts(albums.length, singles.length).join(' • ')}
            </p>
          )}
          <p className="detail-meta">
            {['Künstler', ...(data ? artistCounts(albums.length, singles.length) : [])].join(' · ')}
          </p>
          <div className="actions">
            <PlayButton from={fromArtist(id, artist.Name || name)} start={playAll} text="Alles abspielen" />
            <ShuffleButton on={shuffle} onClick={toggleShuffle} />
            {/* Wie Folgen bei Spotify: der Künstler kommt in die Bibliothek */}
            {pin && <LibraryButton entry={pin} />}
            <button className="secondary" onClick={() => player.startRadio(id)} title="Ähnliche Titel abspielen" aria-label="Radio">
              <Icon name="radio" size={16} /> <span className="btn-text">Radio</span>
            </button>
          </div>
          {problem && <p className="error" role="alert">{problem}</p>}
        </div>
      </header>
      {!data && <Status />}
      {narrow && popular.length > 0 && (
        <>
          <h2 className="section-title">Beliebt</h2>
          <TrackList items={popular} showAlbum showPlays={popular.some((t) => t.UserData?.PlayCount > 0)} from={fromArtist(id, artist.Name || name)} />
          {top.Items.length > 5 && (
            <button className="ghost artist-more" onClick={() => setMoreTop(!moreTop)} aria-expanded={moreTop}>
              {moreTop ? 'Weniger anzeigen' : 'Mehr anzeigen'}
            </button>
          )}
        </>
      )}
      {!narrow && played.length > 0 && (
        <>
          <h2 className="section-title">Von dir am meisten gehört</h2>
          <TrackList items={played} showAlbum showPlays table from={fromArtist(id, artist.Name || name)} />
        </>
      )}
      {narrow && kind && (
        <>
          <h2 className="section-title">Diskografie</h2>
          {kinds.length > 1 && (
            <div className="tabs shelf" role="group" aria-label="Diskografie filtern">
              {kinds.map(([key, label]) => (
                <button key={key} aria-pressed={kind[0] === key} onClick={() => setDisco(key)}>
                  {label}
                </button>
              ))}
            </div>
          )}
          <AlbumGrid key={kind[0]} albums={kind[2]} open={open} swipe />
        </>
      )}
      {!narrow && albums.length > 0 && (
        <>
          <h2 className="section-title">Alben</h2>
          <AlbumGrid albums={albums} open={open} />
        </>
      )}
      {!narrow && singles.length > 0 && (
        <>
          <h2 className="section-title">Singles und EPs</h2>
          <AlbumGrid albums={singles} open={open} />
        </>
      )}
      {data && (
        <Suspense fallback={null}>
          <MissingAlbums key={id} artist={artist.Name || name} have={albumData.Items.map((a) => a.Name)} />
        </Suspense>
      )}
      {others.length > 0 && (
        <>
          <h2 className="section-title">{narrow ? 'Fans mögen auch' : 'Ähnliche Künstler'}</h2>
          {narrow ? <ArtistRow artists={others} open={open} /> : <ArtistGrid artists={others} open={open} />}
        </>
      )}
      {narrow && bio && (
        <>
          <h2 className="section-title">Über</h2>
          <div className={bioOpen ? 'artist-about open' : 'artist-about'}>
            {imageOf(artist) && <Cover id={artist.Id} size={520} />}
            <p>{bio}</p>
            {bio.length > 180 && (
              <button className="ghost" onClick={() => setBioOpen(!bioOpen)} aria-expanded={bioOpen}>
                {bioOpen ? 'Weniger anzeigen' : 'Mehr anzeigen'}
              </button>
            )}
          </div>
        </>
      )}
    </>
  );
}
