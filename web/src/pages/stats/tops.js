import { mergeVersions } from '../../sameSong.js';
import { timesText } from '../../format.js';
import { fold } from './coverKey.js';
import { minutesOf } from './common.js';
import { combine, groupLists, splitGroups, timeOf } from './statsMath.js';

// Die drei Ranglisten der Statistik (Titel, Künstler, Alben), dieselben für die Seite selbst und für „Alle anzeigen“.
// Titel stehen nach Wiedergaben, Künstler und Alben nach Hörzeit, denn genau diese Zahl steht rechts daneben.
export const KINDS = [
  ['tracks', 'Titel'],
  ['artists', 'Künstler'],
  ['albums', 'Alben'],
];
export const TOP_TITLES = { tracks: 'Top-Titel', artists: 'Top-Künstler', albums: 'Top-Alben' };
const MOST = { tracks: 50, artists: 40, albums: 40 };

const byTime = (list) => (list.some((entry) => entry.time > 0) ? [...list].sort((a, b) => b.time - a.time || b.plays - a.plays) : list);
const withTime = (list, data) => byTime(list.map((entry) => ({ ...entry, time: timeOf(entry, data) })));

export function myTops(data, fm) {
  const artists = combine(splitGroups((data?.topArtists || []).map((a) => ({ ...a }))), splitGroups((fm?.artists || []).map((a) => ({ name: a.name, plays: a.plays }))), (a) => fold(a.name));
  const albums = combine((data?.topAlbums || []).map((a) => ({ ...a })), (fm?.albums || []).map((a) => ({ name: a.name, artist: a.artist, plays: a.plays, image: a.image })), (a) => `${fold(a.name)}|${fold(a.artist)}`);
  // Single und Album zählen als ein Song (sameSong.js), wie Herz und Wiedergaben-Spalte
  const server = mergeVersions(data?.topTracks || [], (t) => t.item).map((t) => ({ name: t.item.Name, artist: t.item.Artists?.join(', ') || t.item.AlbumArtist || '', plays: t.plays, item: t.item }));
  // Last.fm kennt oft nur einen der Künstler („Kalman Chodakiewitz“ statt „Petite Meller, Kalman …“):
  // gleicher Titel und der Künstler steckt im Eintrag vom Server, dann ist es derselbe
  const lastfm = (fm?.tracks || []).map((t) => {
    const same = server.find((s) => fold(s.name) === fold(t.name) && fold(s.artist).includes(fold(t.artist)));
    return { name: t.name, artist: same ? same.artist : t.artist, plays: t.plays };
  });
  // Last.fm führt denselben Titel manchmal unter zwei Künstlern (je nachdem, wer gescrobbelt hat): bei längeren
  // Titeln zählt gleicher Name als derselbe Titel, die Wiedergaben werden zusammengezählt
  const tracks = [];
  for (const entry of combine(server, lastfm, (t) => `${fold(t.name)}|${fold(t.artist)}`)) {
    const twin = !entry.item && fold(entry.name).length >= 8 && tracks.find((m) => !m.item && fold(m.name) === fold(entry.name));
    if (twin) {
      twin.plays += entry.plays;
      twin.lastfm += entry.lastfm;
      if (!twin.artist.includes(entry.artist)) twin.artist = `${twin.artist}, ${entry.artist}`;
    } else tracks.push({ ...entry });
  }
  return {
    tracks: tracks.sort((a, b) => b.plays - a.plays).slice(0, MOST.tracks),
    artists: withTime(artists, data).slice(0, MOST.artists),
    albums: withTime(albums, data).slice(0, MOST.albums),
  };
}

// Alle Konten zusammen. Ein älterer Dienst schickt für Künstler und Alben keine Hörzeit: Dann stehen dort Wiedergaben.
export function groupTops(answer) {
  const lists = groupLists(answer);
  const timed = (list) => byTime(list.map((entry) => ({ ...entry, time: entry.seconds || 0 })));
  return { ...lists, tracks: lists.tracks.slice(0, MOST.tracks), artists: timed(lists.artists), albums: timed(lists.albums) };
}

// „11 Mal“ bei Titeln, „148 Min.“ bei Künstlern und Alben
export const amountText = (kind, entry) => (kind !== 'tracks' && entry.time > 0 ? `${minutesOf(Math.max(60, entry.time))}\u00a0Min.` : timesText(entry.plays));

// Bild eines Eintrags: { id } aus der Bibliothek oder { src } von außerhalb
export function pictureOf(kind, entry) {
  if (kind !== 'tracks') return entry.id ? { id: entry.hasImage ? entry.id : null } : { src: entry.image };
  if (entry.item) return { id: entry.item.AlbumPrimaryImageTag ? entry.item.AlbumId : null };
  return entry.id ? { id: entry.hasImage ? entry.albumId : null } : { src: entry.image };
}

export const keyOf = (entry) => entry.id || entry.item?.Id || `${entry.artist || ''}-${entry.name}`;
