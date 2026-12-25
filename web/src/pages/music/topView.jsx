// Die Ebene, die über der Reiteransicht liegt: Suche oder eine geöffnete Ansicht (Album, Künstler, Playlist …).
import { DnaPairPane, DnaPersonPane, DnaSongPane } from '../../dna.jsx';
import { SpotifyAlbum, SpotifyLiked, SpotifyPlaylist, StatsTop } from './lazy.js';
import { AlbumPane, ArtistPane, FavoritesPane, GenrePane, PlaylistPane, SearchPane } from './panes.js';
import { History } from './Home.jsx';
import { LocalPane, Downloads } from './LocalDownloads.jsx';
import { SPOTIFY_UI } from './Search.jsx';
import { WantedAlbum } from './WantedAlbum.jsx';

export function topView({ view, searching, term, tab, open, onRequestTerm }) {
  let top = null;
  if (searching) top = <SearchPane term={term} open={open} onRequest={onRequestTerm} spotifyFirst={tab === 'spotify'} />;
  else if (view?.type === 'album') top = <AlbumPane key={view.id} id={view.id} open={open} preview={view} />;
  else if (view?.type === 'artist') top = <ArtistPane key={view.id} id={view.id} name={view.name} open={open} preview={view} />;
  else if (view?.type === 'genre') top = <GenrePane key={view.id} id={view.id} name={view.name} open={open} />;
  else if (view?.type === 'playlist') top = <PlaylistPane key={view.id} id={view.id} name={view.name} imageId={view.imageId} />;
  else if (view?.type === 'spotify-playlist') top = <SpotifyPlaylist key={view.id} id={view.id} name={view.name} imageId={view.imageId} ui={SPOTIFY_UI} />;
  else if (view?.type === 'spotify-album') top = <SpotifyAlbum key={view.id} id={view.id} name={view.name} imageId={view.imageId} ui={SPOTIFY_UI} />;
  else if (view?.type === 'spotify-liked') top = <SpotifyLiked ui={SPOTIFY_UI} />;
  else if (view?.type === 'favorites') top = <FavoritesPane />;
  else if (view?.type === 'history') top = <History />;
  else if (view?.type === 'stats-top') top = <StatsTop key={view.id} view={view} open={open} />;
  else if (view?.type === 'wanted') top = <WantedAlbum key={view.id} artist={view.artist} title={view.title} album={view.album} open={open} />;
  else if (view?.type === 'downloads')
    top = <Downloads open={open} />;
  else if (view?.type === 'local') top = <LocalPane />;
  else if (view?.type === 'dna-song') top = <DnaSongPane key={view.id} id={view.songId} name={view.name} imageId={view.imageId} tintId={view.tintId} open={open} />;
  else if (view?.type === 'dna-person') top = <DnaPersonPane key={view.id} keyName={view.key} name={view.name} imageId={view.imageId} tintId={view.tintId} open={open} />;
  else if (view?.type === 'dna-pair') top = <DnaPairPane key={view.id} a={view.a} b={view.b} names={view.names} tintId={view.tintId} open={open} />;
  return top;
}
