import { fetchAllPages } from '../web/src/jfPages.js';
import { scoreSearchName, searchName } from '../web/src/searchText.js';

const TYPES = { albums: 'MusicAlbum', artists: 'MusicArtist', playlists: 'Playlist' };
const LIMITS = { albums: 12, songs: 30, artists: 24, playlists: 12 };
const empty = () => ({ albums: { Items: [] }, songs: { Items: [] }, artists: { Items: [] }, playlists: { Items: [] } });
const freshFor = 5 * 60_000;

function rank(entries, query, limit) {
  const hits = [];
  for (const { id, name } of entries) {
    const score = scoreSearchName(name, query);
    if (score !== null) hits.push({ id, score });
  }
  return hits.sort((a, b) => a.score - b.score).slice(0, limit).map(({ id }) => id);
}

// Der Titelkatalog wird bereits für Statistik und Import geladen. Nur Alben, Künstler und Playlists
// separat und ohne Bilder lesen. Vollständige Jellyfin-Objekte gibt es erst für die Treffer.
export function createSearchFallback({ tracks, library, session }) {
  const named = new Map();
  let songIndex = null;

  function names(group, owner) {
    const previous = named.get(group);
    if (previous?.owner === owner && previous.until > Date.now()) return previous.promise;
    const entry = { owner, until: Infinity };
    entry.promise = fetchAllPages(
      (params) => library('Items', params),
      { includeItemTypes: TYPES[group], recursive: true, enableImages: false, enableUserData: false },
    ).then(({ Items }) => {
      entry.until = Date.now() + freshFor;
      return Items.filter((item) => item?.Id && item.Name).map((item) => ({ id: item.Id, name: searchName(item.Name) }));
    }).catch(() => {
      if (named.get(group) === entry) named.delete(group);
      return [];
    });
    named.set(group, entry);
    return entry.promise;
  }

  async function songs(owner) {
    const data = await tracks();
    if (session() !== owner) return [];
    if (songIndex?.source !== data) {
      songIndex = { source: data, rows: data.map((item) => ({ id: item.id, name: searchName(item.title) })) };
    }
    return songIndex.rows;
  }

  return async function search(term) {
    const owner = session();
    const query = searchName(term);
    if (!owner || query.compact.length < 2) return empty();
    const groups = await Promise.all(Object.entries(LIMITS).map(async ([group, limit]) => {
      const entries = group === 'songs' ? await songs(owner).catch(() => []) : await names(group, owner);
      return [group, rank(entries, query, limit)];
    }));
    const ids = [...new Set(groups.flatMap(([, matches]) => matches))];
    if (session() !== owner || !ids.length) return empty();

    const details = await library('Items', { ids: ids.join(','), recursive: true, fields: 'ChildCount' });
    if (session() !== owner) return empty();
    const byId = new Map((details?.Items || []).map((item) => [item.Id, item]));
    return Object.fromEntries(groups.map(([group, matches]) => [group, { Items: matches.map((id) => byId.get(id)).filter(Boolean) }]));
  };
}
