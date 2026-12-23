import { isVariousArtists } from './albumKind.js';
import { artistsFromItem, groupedArtist, tidyArtists } from './artistNames.js';
import { foldText } from './searchText.js';
import { oneVersion, versionIndex } from './sameSong.js';
import { versionKey } from './songVersion.js';
import { toTrack } from './player/track.js';

const GENRES = { fields: 'Genres', enableTotalRecordCount: false };
const AUDIO = { ...GENRES, includeItemTypes: 'Audio', recursive: true };
const BROAD_GENRES = new Set(['hiphop', 'rap', 'pop', 'rock', 'alternative', 'indie', 'alternativeindie', 'electronic', 'dance', 'rb', 'rbsoul', 'soul', 'jazz', 'classical', 'metal', 'folk', 'country', 'world']);
const genreKey = (name) => foldText(name).replace(/[^\p{L}\p{N}]+/gu, '').replace(/^hiphoprap$|^raphiphop$/, 'hiphop');

function itemGenres(item) {
  const genres = new Map((item.GenreItems || []).map(({ Name, Id }) => [genreKey(Name), Id]));
  for (const name of item.Genres || []) {
    const key = genreKey(name);
    if (key && !genres.has(key)) genres.set(key, null);
  }
  genres.delete('');
  return genres;
}

function genreProfile(items) {
  const genres = new Map();
  for (const item of items) {
    for (const [key, id] of itemGenres(item)) {
      const genre = genres.get(key) || { key, ids: new Set(), count: 0 };
      if (id) genre.ids.add(id);
      genre.count += 1;
      genres.set(key, genre);
    }
  }
  const peak = Math.max(1, ...Array.from(genres.values(), (genre) => genre.count));
  for (const genre of genres.values()) {
    genre.broad = BROAD_GENRES.has(genre.key);
    genre.weight = Math.sqrt(genre.count / peak) * (genre.broad ? 0.3 : 1);
  }
  return genres;
}

function genreMatch(profile, keys, specificOnly) {
  const weights = [...keys].map((key) => {
    const genre = profile.get(key);
    return genre && (!specificOnly || !genre.broad) ? genre.weight : 0;
  });
  // Ein passendes Subgenre zählt mehr als beliebig viele weitere Genre-Tags.
  return Math.max(0, ...weights);
}

function mainStyles(genres) {
  const ranked = [...genres.values()].sort((a, b) => b.weight - a.weight);
  // Ein einzelnes Subgenre bei vielen anders getaggten Titeln soll den Mix nicht vorgeben.
  const peak = Math.max(0, ...ranked.map((genre) => genre.count));
  const specific = ranked.filter((genre) => !genre.broad && genre.count >= peak / 5);
  return specific.length ? specific : ranked;
}

function creditedArtists(item) {
  const artists = artistsFromItem(item);
  if (artists.length) return artists.filter(({ name }) => !isVariousArtists(name));
  const album = (item.AlbumArtists || []).map(({ Id, Name }) => ({ id: Id, name: Name }));
  const names = item.Artists?.length ? item.Artists : [item.AlbumArtist].filter(Boolean);
  return (names.length ? tidyArtists(names.map((name) => ({ name })), album) : album).filter(({ name }) => !isVariousArtists(name));
}

async function items(lookup, path, params) {
  return (await lookup(path, params)).Items || [];
}

// strict: Ein breites Genre („Hip-Hop“) allein ist kein Grund für einen Vorschlag
export async function playlistCandidates(have, lookup, { strict = false } = {}) {
  const tracks = oneVersion([...new Map(have.map((item) => [item.Id, item])).values()]);
  const artists = new Map();
  for (const track of tracks) {
    creditedArtists(track).forEach(({ id, name }, index) => {
      const key = foldText(name);
      const artist = artists.get(key) || { id, weight: 0 };
      artist.id ||= id;
      artist.weight += index === 0 ? 1 : 0.5;
      artists.set(key, artist);
    });
  }
  const rankedArtists = [...artists.values()].sort((a, b) => b.weight - a.weight);
  const artistIds = [...new Set(rankedArtists.map(({ id }) => id).filter(Boolean))].slice(0, 10);
  const sampleSize = Math.min(tracks.length, 48);
  const sample = Array.from({ length: sampleSize }, (_, i) => tracks[Math.floor((i * tracks.length) / sampleSize)]);
  const missingGenres = sample.filter((track) => !track.Genres && !track.GenreItems).map(({ Id }) => Id);
  const direct = artistIds.length
    ? items(lookup, 'Items', { ...AUDIO, artistIds: artistIds.join(','), sortBy: 'Random', limit: 150 }).then((rows) => ({ rows }), (error) => ({ rows: [], error }))
    : Promise.resolve({ rows: [] });
  const tags = missingGenres.length
    ? await items(lookup, 'Items', { ...AUDIO, ids: missingGenres.join(','), enableImages: false, enableUserData: false }).catch(() => [])
    : [];
  const genres = genreProfile([...sample, ...tags]);
  const styles = mainStyles(genres);
  const specific = styles.length > 0 && styles.every((genre) => !genre.broad);
  const genreIds = (strict && !specific ? [] : styles).filter((genre) => genre.ids.size).slice(0, 4).flatMap(({ ids }) => [...ids]);
  const related = genreIds.length
    ? items(lookup, 'Items', { ...AUDIO, genreIds: genreIds.join(','), sortBy: 'Random', limit: 150 }).then((rows) => ({ rows }), (error) => ({ rows: [], error }))
    : Promise.resolve({ rows: [] });
  const [byArtist, byGenre] = await Promise.all([direct, related]);
  if (byArtist.error && (!genreIds.length || byGenre.error)) throw byArtist.error;
  if (byGenre.error && !artistIds.length) throw byGenre.error;

  const candidates = [];
  const peak = rankedArtists[0]?.weight || 1;
  for (const item of new Map([...byArtist.rows, ...byGenre.rows].map((item) => [item.Id, item])).values()) {
    if (item.Type !== 'Audio' || !item.Id) continue;
    const credits = creditedArtists(item);
    const affinity = Math.max(0, ...credits.map(({ name }, i) => (artists.get(foldText(name))?.weight || 0) * (i ? 0.5 : 1)));
    const style = genreMatch(genres, itemGenres(item).keys(), specific);
    if (!affinity && !style) continue;
    const score = Math.sqrt(affinity / peak) + style + (item.UserData?.IsFavorite ? 0.08 : 0);
    candidates.push({ item, score, artist: foldText(credits[0]?.name), album: item.AlbumId });
  }
  return candidates;
}

export function newPlaylistTracks(have) {
  const present = versionIndex(have);
  return (item) => !present.has(item.Id) && !present.others(item).length;
}

export function pickPlaylistTracks(candidates, have, { recent = [], limit = 10 } = {}) {
  const isNew = newPlaylistTracks(have);
  // Auch keine andere Fassung (Live, Remaster, Remix …) eines Titels, der schon drin ist
  const songs = new Set(have.map(versionKey).filter(Boolean));
  const lastShown = new Map(recent.flatMap((rows, batch) => rows.map(({ Id }) => [Id, batch + 1])));
  const versions = versionIndex(recent.flat());
  const pool = [];
  for (const candidate of candidates) {
    const { item } = candidate;
    const song = versionKey(item);
    if (!isNew(item) || songs.has(song)) continue;
    pool.push({ ...candidate, song, shown: Math.max(lastShown.get(item.Id) || 0, ...versions.others(item).map((id) => lastShown.get(id))) });
  }
  const picked = [];
  const artists = new Map();
  const albums = new Map();
  let recentArtists = [];
  const diversity = ({ score, artist, album }) => score - 0.3 * (artists.get(artist) || 0) - 0.4 * (albums.get(album) || 0);
  while (pool.length && picked.length < limit) {
    pool.sort((a, b) => a.shown - b.shown || diversity(b) - diversity(a));
    // Nie drei Titel desselben Künstlers hintereinander, solange noch ein anderer mit gleichem Vorrang da ist
    const [one, two] = recentArtists;
    const other = one && one === two ? pool.findIndex((c) => c.artist !== one && c.shown === pool[0].shown) : 0;
    const [{ item, artist, album, song }] = pool.splice(Math.max(0, other), 1);
    recentArtists = [artist, one];
    picked.push(item);
    if (artist) artists.set(artist, (artists.get(artist) || 0) + 1);
    if (album) albums.set(album, (albums.get(album) || 0) + 1);
    const differentSong = newPlaylistTracks([item]);
    for (let i = pool.length - 1; i >= 0; i--) {
      if (!differentSong(pool[i].item) || (song && pool[i].song === song)) pool.splice(i, 1);
    }
  }
  return picked;
}

// ── Was nach dem Ende der Warteschlange passt (player/useContinue.js) ─────────────────────────────────────────────
// Ein Titel des Players (toTrack) in der Form der Jellyfin-Einträge, mit der hier alles rechnet
function asItem(track) {
  const outside = track.local || track.spotify; // deren Ids kennt Jellyfin nicht, die Namen zählen trotzdem
  const artists = track.artists?.length ? track.artists : [{ id: track.artistId, name: track.mainArtist || track.artist }];
  const credits = artists.filter(({ name }) => name).map(({ id, name }) => ({ Id: outside ? null : id || null, Name: name }));
  return { Id: track.id, Name: track.name, Type: 'Audio', AlbumId: track.albumId, ArtistItems: credits, Artists: credits.map(({ Name }) => Name), RunTimeTicks: (track.durationMs || 0) * 10000, outside, ...(track.genreItems && { GenreItems: track.genreItems }) };
}

const FEW_ARTISTS = 5; // weniger verwandte Künstler in der Bibliothek: auch deren Verwandte fragen
const FEW_TRACKS = 10; // weniger Titel: auch nach Subgenre suchen

// queue: Titel des Players. Es zählt, was man selbst angemacht hat, nicht nur der letzte Titel: Angehängtes führt sonst
// Schritt für Schritt weg. Vorschläge sind weitere Titel derselben Künstler und solche von verwandten.
// related(names): Listen verwandter Künstlernamen in derselben Reihenfolge, der ähnlichste zuerst.
// known: Titel, die nicht noch einmal kommen sollen.
export async function matchingTracks(queue, lookup, related, limit = 60, known = queue) {
  const own = queue.filter((track) => !track.radioFrom && !track.suggested);
  const context = (own.length ? own : queue).map(asItem);
  const weights = new Map();
  for (const item of context) {
    creditedArtists(item).forEach(({ id, name }, i) => {
      const key = foldText(name);
      const artist = weights.get(key) || { id, name, weight: 0 };
      artist.id ||= id;
      artist.weight += i ? 0.5 : 1;
      weights.set(key, artist);
    });
  }
  const ranked = [...weights].sort(([, a], [, b]) => b.weight - a.weight);
  if (!ranked.length) return [];
  const peak = ranked[0][1].weight;

  // Künstler → wie gut er passt (1 = der, der am meisten läuft)
  const fit = new Map(ranked.map(([key, { weight }]) => [key, Math.sqrt(weight / peak)]));
  const near = new Map();
  const spread = async (sources, factor) => {
    const lists = await related(sources.map(({ name }) => name)).catch(() => []);
    sources.forEach(({ share }, s) => {
      const names = lists?.[s] || [];
      names.forEach((name, i) => {
        const key = foldText(name);
        if (weights.has(key)) return;
        const entry = near.get(key) || { name, score: 0 };
        entry.score = Math.min(0.95, entry.score + factor * share * (1 - i / (names.length + 10)));
        near.set(key, entry);
      });
    });
  };
  // Beides zugleich fragen, der Start eines Radios wartet darauf
  const [albumArtists] = await Promise.all([
    items(lookup, 'Artists/AlbumArtists', { enableImages: false, enableUserData: false, enableTotalRecordCount: false }),
    spread(ranked.slice(0, 6).map(([key, { name }]) => ({ name, share: fit.get(key) })), 0.95),
  ]);
  const library = new Map(albumArtists.map(({ Id, Name }) => [foldText(Name), Id]));
  const here = () => [...near].filter(([key]) => library.has(key));
  if (near.size && here().length < FEW_ARTISTS) {
    const next = [...near.values()].sort((a, b) => b.score - a.score).slice(0, 8);
    await spread(next.map(({ name, score }) => ({ name, share: score })), 0.5);
  }
  for (const [key, { score }] of here()) fit.set(key, score);

  const ownIds = ranked.slice(0, 10).map(([key, { id }]) => id || library.get(key)).filter(Boolean);
  const nearIds = here().sort(([, a], [, b]) => b.score - a.score).slice(0, 30).map(([key]) => library.get(key));
  const byArtists = (ids, count) => (ids.length ? items(lookup, 'Items', { ...AUDIO, artistIds: ids.join(','), sortBy: 'Random', limit: count }) : []);
  const rows = (await Promise.all([byArtists(ownIds, 150), byArtists(nearIds, 300)])).flat();
  const candidates = [];
  for (const item of new Map(rows.map((row) => [row.Id, row])).values()) {
    if (!item.Id || item.Type !== 'Audio') continue;
    const credits = creditedArtists(item);
    const score = Math.max(0, ...credits.map(({ name }, i) => (fit.get(foldText(name)) || 0) * (i ? 0.5 : 1)));
    if (score) candidates.push({ item, score: score + (item.UserData?.IsFavorite ? 0.08 : 0), artist: foldText(credits[0]?.name), album: item.AlbumId });
  }
  const have = known.map(asItem);
  const picked = pickPlaylistTracks(candidates, have, { limit });
  if (picked.length >= FEW_TRACKS) return picked;
  const inLibrary = context.filter((item) => !item.outside);
  const byStyle = inLibrary.length ? await playlistCandidates(inLibrary, lookup, { strict: true }).catch(() => []) : [];
  return [...picked, ...pickPlaylistTracks(byStyle, [...have, ...picked], { limit: limit - picked.length })];
}

// ── Radio und Smart Shuffle ─────────────────────────────────────────────────────────────────────────────────────────
// Fragt den Dienst nach verwandten Künstlern. wait: So lange (ms) darf Deezer brauchen, danach zählt, was schon da ist
// (server/related.js; ein älterer Dienst übergeht die Angabe, dann greift die Grenze in pickOrMix).
export const askRelated = (api, wait = 700) => async (names) =>
  (await api(`/related?${new URLSearchParams([...names.map((name) => ['artist', name]), ['wait', wait]])}`, { timeout: 15000 })).related;

const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// Die Auswahl, sonst Jellyfins Mix (nur nach Genre). Wer auf Abspielen drückt, soll nicht warten: Dauert die Auswahl
// länger als ask ms, wird der Mix schon mitgeholt; nach patience ms zählt, was zuerst fertig ist.
// fits: Reicht die Auswahl allein? merge(picked, mix): was sonst gespielt wird.
async function pickOrMix(picking, askMix, { fits, merge, ask = 500, patience = 1500 }) {
  const ready = picking.catch(() => []);
  let picked = await Promise.race([ready, pause(ask)]);
  if (picked && fits(picked)) return picked;
  const mix = askMix();
  mix.catch(() => {});
  const withMix = async (list) => merge(list, await mix.catch((err) => {
    if (list.length) return [];
    throw err;
  }));
  picked ||= await Promise.race([ready, pause(Math.max(0, patience - ask))]);
  if (picked) return fits(picked) ? picked : withMix(picked);
  const late = ready.then((list) => (fits(list) ? list : withMix(list)));
  const early = mix.then((rows) => {
    const list = merge([], rows);
    return list.length ? list : late;
  }, () => late);
  return Promise.race([late, early]);
}

const leadArtist = (item) => foldText(creditedArtists(item)[0]?.name);
const RADIO_SHORT = 25; // so viele Titel hat ein Radio, bevor es wegen Eintönigkeit aufhören darf
const OTHERS = 5; // so viele Titel müssen von anderen Künstlern sein als dem häufigsten

function varied(list) {
  const counts = new Map();
  for (const item of list) counts.set(leadArtist(item), (counts.get(leadArtist(item)) || 0) + 1);
  return list.length >= FEW_TRACKS && list.length - Math.max(...counts.values()) >= OTHERS;
}

// Sind alle anderen Künstler aufgebraucht, käme hinten nur noch einer
function withoutTail(list) {
  let end = list.length;
  while (end > RADIO_SHORT && leadArtist(list[end - 1]) === leadArtist(list[end - 2])) end -= 1;
  return list.slice(0, end);
}

// Wovon das Radio ausgeht, in der Form des Players; opening: der Titel, mit dem es beginnt
async function radioSeed(id, lookup) {
  const item = await lookup(`Items/${id}`);
  const seed = (one) => ({ ...toTrack(one), genreItems: one.GenreItems });
  if (item.Type === 'Audio') return { tracks: [seed(item)], opening: [item] };
  if (item.Type === 'MusicArtist') return { tracks: [{ id, name: '', artists: [{ id, name: item.Name }], genreItems: item.GenreItems }], opening: [] };
  const list = item.Type === 'Playlist' ? await items(lookup, `Playlists/${id}/Items`, { fields: 'Genres', limit: 300 }) : await items(lookup, 'Items', { ...AUDIO, parentId: id, limit: 300 });
  return { tracks: list.filter(({ Type }) => Type === 'Audio').map(seed), opening: [] };
}

// Titel für ein Radio zu einem Titel, Album, Künstler oder einer Playlist (Jellyfin-Einträge, bei einem Titel er selbst
// zuerst). Titel des Albums dürfen vorkommen. Scheitert auch der Mix, kommt dessen Fehler.
export function radioTracks(id, lookup, related, { limit = 80, ...times } = {}) {
  const pick = async () => {
    const { tracks, opening } = await radioSeed(id, lookup);
    if (!tracks.length) return [];
    const found = await matchingTracks(tracks, lookup, related, limit - opening.length, opening.map(toTrack));
    return found.length ? withoutTail([...opening, ...found]) : [];
  };
  // Zu wenig oder nur ein Künstler: Jellyfins Mix dazwischen streuen
  const merge = (picked, rows) => {
    if (!picked.length || !rows.length) return picked.length ? picked : rows;
    const [first, ...rest] = picked;
    const candidate = (score) => (item) => ({ item, score, artist: leadArtist(item), album: item.AlbumId });
    return withoutTail([first, ...pickPlaylistTracks([...rest.map(candidate(0.75)), ...rows.map(candidate(0.5))], [first], { limit: limit - 1 })]);
  };
  return pickOrMix(pick(), () => items(lookup, `Items/${id}/InstantMix`, { limit }), { fits: varied, merge, ...times });
}

// Empfehlungen für Smart Shuffle (Jellyfin-Einträge). tracks: alle Titel der Playlist in der Form des Players, auch
// lokale und die von Spotify. Nichts davon kommt noch einmal, auch nicht in anderer Fassung.
export function smartSuggestions(id, tracks, lookup, related, { limit = 60, ...times } = {}) {
  const merge = (_, rows) => {
    const have = tracks.map(asItem);
    const isNew = newPlaylistTracks(have);
    const songs = new Set(have.map(versionKey).filter(Boolean));
    return rows.filter((item) => isNew(item) && !songs.has(versionKey(item)));
  };
  return pickOrMix(matchingTracks(tracks, lookup, related, limit), () => items(lookup, `Items/${id}/InstantMix`, { limit }), { fits: (list) => list.length > 0, merge, ...times });
}

export async function similarArtists(artist, top, lookup) {
  const name = foldText(artist.Name);
  const safeItems = (path, params) => items(lookup, path, params).catch(() => []);
  const [similar, sample] = await Promise.all([
    safeItems(`Artists/${artist.Id}/Similar`, { fields: 'Genres', limit: 30 }),
    safeItems('Items', { ...AUDIO, artistIds: artist.Id, sortBy: 'Random', limit: 60, enableImages: false, enableUserData: false }),
  ]);
  const tracks = oneVersion([...new Map([...top, ...sample].map((item) => [item.Id, item])).values()]);
  const byAlbum = new Map(sample.filter((track) => itemGenres(track).size).map((track) => [track.AlbumId || track.Id, track]));
  const genres = genreProfile([artist, ...byAlbum.values()]);
  const styles = mainStyles(genres);
  const specific = styles.length > 0 && styles.every((genre) => !genre.broad);
  const styleQueries = styles.filter((genre) => genre.ids.size).slice(0, 3);
  const partners = new Map();
  for (const track of tracks) {
    const credits = creditedArtists(track);
    if (!credits.some((credit) => credit.id === artist.Id || foldText(credit.name) === name)) continue;
    for (const credit of credits) {
      const key = foldText(credit.name);
      if (credit.id === artist.Id || key === name) continue;
      const partner = partners.get(key) || { id: credit.id, count: 0 };
      partner.id ||= credit.id;
      partner.count += 1;
      partners.set(key, partner);
    }
  }
  const partnerIds = [...new Set([...partners.values()].sort((a, b) => b.count - a.count).map(({ id }) => id).filter(Boolean))].slice(0, 15);
  const [collaborators, ...byStyle] = await Promise.all([
    partnerIds.length ? safeItems('Items', { ...GENRES, ids: partnerIds.join(','), includeItemTypes: 'MusicArtist', recursive: true }) : [],
    ...styleQueries.map(({ ids }) => safeItems('Artists/AlbumArtists', { ...GENRES, genreIds: [...ids].join(','), limit: 30 })),
  ]);
  const known = new Set([...similar, ...collaborators, ...byStyle.flat()].map((item) => foldText(item.Name)));
  const candidates = new Map();
  const add = (item, jellyfinRank = 0, style) => {
    const key = foldText(item.Name);
    if (!item.Id || item.Id === artist.Id || !key || key === name || isVariousArtists(item.Name) || groupedArtist(item.Name, (part) => known.has(foldText(part)))) return;
    const existing = candidates.get(item.Id);
    const keys = new Set([...(existing?.keys || []), ...itemGenres(item).keys()]);
    if (style) keys.add(style.key);
    candidates.set(item.Id, { item, key, keys, jellyfinRank: existing?.jellyfinRank || jellyfinRank });
  };
  byStyle.forEach((list, i) => list.forEach((item) => add(item, 0, styleQueries[i])));
  similar.forEach((item, index) => add(item, 1 / (1 + index / 5)));
  collaborators.forEach((item) => add(item));

  const ranked = [];
  for (const { item, key, keys, jellyfinRank } of candidates.values()) {
    const shared = partners.get(key)?.count || 0;
    const fit = genreMatch(genres, keys, specific);
    if (!shared && !fit && !(jellyfinRank && (!genres.size || (!specific && !keys.size)))) continue;
    ranked.push({ item, key, score: (shared ? 1 + Math.log1p(shared) : 0) + fit + 0.2 * jellyfinRank });
  }
  ranked.sort((a, b) => b.score - a.score || Number(Boolean(b.item.ImageTags?.Primary)) - Number(Boolean(a.item.ImageTags?.Primary)));
  const seen = new Set();
  return ranked.filter(({ key }) => {
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  }).map(({ item }) => item).slice(0, 10);
}
