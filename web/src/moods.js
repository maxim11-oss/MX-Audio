// Startknöpfe nach Stimmung auf der Startseite (MoodButtons.jsx), reine Rechnung (Test: moods.test.js).
// Grundlage sind nur die Genres aus den Tags der Dateien und die eigenen Wiedergaben. Klangdaten (Tempo, Energie) hat Jellyfin
// nicht, und rund ein Viertel der Titel trägt gar kein Genre: Solche Titel kommen hier nicht vor. Breite Angaben wie „Pop“
// oder „Hip-Hop“ sagen nichts über die Stimmung und zählen deshalb nicht.
import { artistsFromItem } from './artistNames.js';
import { pickPlaylistTracks } from './recommendations.js';
import { foldText } from './searchText.js';
import { ownPlays } from './tasteRules.js';

// fits: Eins der Genres muss passen; not: Trägt der Titel auch so eins, passt er doch nicht
export const MOODS = [
  {
    id: 'lernen',
    name: 'Lernen',
    fits: /ambient|lo ?fi|instrumental|post ?rock|jazz|classical|klassik|classique|scores?\b|filmmusik|lounge|chill|downtempo|dream ?pop|trip ?hop|piano|new age|bossa/,
    not: /hard|metal|punk|trap|drill|gangsta|\brap|hip ?hop|dance|house|audiobook/,
  },
  {
    id: 'autofahrt',
    name: 'Autofahrt',
    fits: /rock|brit ?pop|new wave|synth ?pop|synth ?wave|grunge|country/,
    not: /post ?rock|instrumental|metal|\brap|hip ?hop|blues|children|ballad|lounge|ambient|audiobook/,
  },
  {
    id: 'party',
    name: 'Party',
    fits: /\bdance|house|\belectro\b|electronic|elettronica|electronique|\bedm\b|techno|disco|reggaeton|latin|afro ?beat|\bclub|europop/,
    not: /film|score|ambient|metal|rock|ballad|downtempo|\bidm\b|instrumental|trip ?hop|jazz|lo ?fi|indie|audiobook/,
  },
];
// Darunter bleibt der Knopf weg
export const MOOD_TRACKS = 40;
export const MOOD_ARTISTS = 8;
const MOST_IDS = 80; // Genres je Abfrage, sonst wird die Adresse zu lang
export const MOOD_LIMIT = 60;

const plain = (name) => String(name || '').normalize('NFKD').replace(/\p{M}+/gu, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const genreNames = (item) => (item.Genres?.length ? item.Genres : (item.GenreItems || []).map(({ Name }) => Name)).map(plain);

export function fitsMood(mood, names) {
  return names.some((name) => mood.fits.test(name)) && !names.some((name) => mood.not.test(name));
}

// Aus der Genre-Liste von Jellyfin die Kennungen für die Abfrage
export const moodGenres = (mood, genres) => genres.filter(({ Id, Name }) => Id && fitsMood(mood, [plain(Name)])).map(({ Id }) => Id).slice(0, MOST_IDS);

const leadOf = (item) => foldText(artistsFromItem(item)[0]?.name || item.Artists?.[0] || item.AlbumArtist || '');
const matching = (mood, items) => items.filter((item) => item.Id && fitsMood(mood, genreNames(item)));

// Gibt die Bibliothek genug für eine abwechslungsreiche Reihe her?
export function enoughForMood(mood, items) {
  const found = matching(mood, items);
  return found.length >= MOOD_TRACKS && new Set(found.map(leadOf)).size >= MOOD_ARTISTS;
}

// Die Reihe: Bekanntes und Favoriten etwas eher, dazwischen Neues, Künstler und Alben gestreut. tracks: Stand aus taste.js
export function moodQueue(mood, items, { tracks = {}, limit = MOOD_LIMIT, random = Math.random } = {}) {
  const unique = [...new Map(matching(mood, items).map((item) => [item.Id, item])).values()];
  const candidates = unique.map((item) => ({
    item,
    score: 0.6 * random() + Math.min(0.3, Math.log1p(ownPlays(item, tracks)) / 10) + (item.UserData?.IsFavorite ? 0.15 : 0),
    artist: leadOf(item),
    album: item.AlbumId,
  }));
  return pickPlaylistTracks(candidates, [], { limit });
}
