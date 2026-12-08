// Gemerkte Ansichten (memo) der Musikseite
import { memo } from 'react';
import { Discover } from './Home.jsx';
import { SearchHome, Search } from './Search.jsx';
import { YourLibrary, Playlists } from './Library.jsx';
import { Albums, Genres, GenreDetail, Artists } from './Browse.jsx';
import { SpotifyHome } from './lazy.js';
import { AlbumDetail } from './AlbumDetail.jsx';
import { ArtistDetail } from './ArtistDetail.jsx';
import { PlaylistDetail } from './PlaylistDetail.jsx';
import { FavoritesDetail } from './FavoritesDetail.jsx';

// Die Ansichten sind gemerkt: Tippen im Suchfeld, ein geöffnetes Menü oder ein Wechsel des Bereichs zeichnet nur
// den Rahmen neu, nicht jede einmal geöffnete Seite samt ihren Listen. Dafür bekommen sie von Music nur Werte
// und Funktionen, die zwischen zwei Durchläufen dieselben bleiben.
export const DiscoverPane = memo(Discover);
export const SearchHomePane = memo(SearchHome);
export const LibraryPane = memo(YourLibrary);
export const AlbumsPane = memo(Albums);
export const ArtistsPane = memo(Artists);
export const PlaylistsPane = memo(Playlists);
export const GenresPane = memo(Genres);

export const SpotifyHomePane = memo(SpotifyHome);
export const SearchPane = memo(Search);
export const AlbumPane = memo(AlbumDetail);
export const ArtistPane = memo(ArtistDetail);
export const GenrePane = memo(GenreDetail);
export const PlaylistPane = memo(PlaylistDetail);
export const FavoritesPane = memo(FavoritesDetail);
