// Bereiche, Reiter und Regale der Musikseite
import { isNative } from '../../api.js';
import { LIB_FILTERS } from './LibraryParts.jsx';

export const TABS = [
  ['discover', 'Entdecken'],
  ['library', 'Bibliothek'],
  ['stats', 'Statistik'],
  ['requests', 'Anfragen'],
];
// Die Leiste unten auf dem Handy, wie bei Spotify mit drei Bereichen; Statistik und Anfragen stehen im Menü oben
export const PHONE_TABS = [
  ['discover', 'Start', 'start'],
  ['search', 'Suche', 'search'],
  ['library', 'Bibliothek', 'musik'],
];
// Überschrift oben auf dem Handy, solange keine Ebene geöffnet ist
export const PHONE_TITLES = { discover: 'Start', library: 'Bibliothek', stats: 'Statistik', requests: 'Anfragen', friends: 'Freunde' };
export const SHELVES = [
  ['albums', 'Alben'],
  ['artists', 'Künstler'],
  ['playlists', 'Playlists'],
  ['genres', 'Genres'],
];
// Chips über der Bibliothek am Handy, wie bei Spotify; ohne Chip ("all") und bei den ersten drei zeigt
// YourLibrary die Liste, Genres haben eine eigene Ansicht; die Favoriten öffnen sich als Playlist
export const PHONE_SHELVES = [...LIB_FILTERS, ['genres', 'Genres']];
export const LIST_SHELVES = ['all', 'playlists', 'albums', 'artists'];
// Seitenleiste am PC: Reiter und Regale als eine Liste, in der Reihenfolge von Strg+1 bis Strg+9.
// Spotify spielt nur das Programm am PC ab (siehe spotify.js).
const NAV = [
  [null, [['discover', 'Entdecken', 'compass']]],
  ['Bibliothek', [['albums', 'Alben', 'album'], ['artists', 'Künstler', 'artist'], ['playlists', 'Playlists', 'queue'], ['favorites', 'Favoriten', 'heart'], ['genres', 'Genres', 'tag']]],
  ['Gemeinsam', [['stats', 'Statistik', 'stats'], ['requests', 'Anfragen', 'rdt']]],
  ...(isNative ? [] : [['Streaming', [['spotify', 'Spotify', 'stream']]]]),
];
export const AREAS = NAV.flatMap(([, areas]) => areas);
// Im Menü oben rechts heißen die Regale der Bibliothek nach ihrer großen Ansicht
export const LIBRARY_PAGES = { albums: 'Alle Alben', artists: 'Alle Künstler', playlists: 'Alle Playlists', genres: 'Genres' };

// Seitenleiste am PC: "shown" breit mit Namen, "hidden" schmal wie die eingeklappte Bibliothek bei Spotify
// (nur Symbole und Cover). Der alte Name "hidden" bleibt, damit die gespeicherte Wahl gilt.
export const SIDEBAR = [['shown'], ['hidden']];
