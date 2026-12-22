import { FULL, LIMIT, ROOT, failureEntry, folderEntries, holdsTracks, originFor, parseId, queryFor, retryTarget, trackEntries } from '../autoTree.js';
import { topResult } from '../searchRank.js';
import { foldText } from '../searchText.js';

// Android Auto: Listen für das Auto laden und Titel daraus abspielen, ohne Plugin (Tests in test/autoLibrary.test.js).
//   jf(pfad, parameter)   Jellyfin-Abfrage      toTrack(item)   Jellyfin-Titel → Player
//   signedIn()            ist jemand angemeldet
//   say(text)             kurze Meldung auf dem Bildschirm im Auto
// playId und search geben true zurück, wenn etwas spielt.
export function createAutoLibrary({ jf, toTrack, signedIn, say }) {
  let playTracks = null;
  let early = null; // Sprachsuche, die die App erst geöffnet hat: Der Player ist noch nicht da
  // Zuletzt gezeigte Listen mit ihren Titeln, damit ein Tipp genau diese Reihe spielt (Kennung → Titel)
  const lists = new Map();
  const names = new Map(); // playlist:<id> / album:<id> → Name, für die Kopfzeile im Player

  const isAudio = (item) => item.Type === 'Audio' || item.MediaType === 'Audio';
  async function load(id, limit) {
    const query = queryFor(id, limit);
    if (!query) return [];
    const data = await jf(...query);
    return data?.Items || [];
  }
  const loadTracks = async (id, limit) => (await load(id, limit)).filter(isAudio).map(toTrack);

  async function entriesOf(id) {
    if (id === 'root') return ROOT;
    const at = parseId(id);
    if (!at) return [];
    if (at.kind === 'playlists' || at.kind === 'albums') {
      const kind = at.kind === 'playlists' ? 'playlist' : 'album';
      const items = await load(id);
      items.forEach((item) => names.set(`${kind}:${item.Id}`, item.Name || ''));
      return folderEntries(kind, items);
    }
    if (!holdsTracks(id)) return [];
    const tracks = await loadTracks(id);
    lists.delete(id);
    lists.set(id, tracks);
    if (lists.size > 20) lists.delete(lists.keys().next().value);
    return trackEntries(id, tracks);
  }

  // Lässt sich eine Liste nicht laden, steht dort warum, statt „keine Einträge“
  async function childrenOf(parentId) {
    const id = retryTarget(parentId);
    if (id !== 'root' && !signedIn()) return [failureEntry(id, false)];
    try {
      return await entriesOf(id);
    } catch {
      return [failureEntry(id, true)];
    }
  }

  // Das Auto zeigt höchstens LIMIT Titel. Gespielt wird die ganze Liste, sonst wäre bei großen Playlists nach 200 Schluss
  async function whole(id, shown) {
    if (shown.length < LIMIT || !FULL[parseId(id)?.kind]) return shown;
    const all = await loadTracks(id, FULL[parseId(id).kind]).catch(() => []);
    return all.length > shown.length ? all : shown;
  }

  async function playId(mediaId) {
    const at = parseId(mediaId);
    if (at?.kind !== 'play' || !playTracks) return false;
    try {
      // Nach einem Neustart der App kennt sie die Liste noch nicht: neu laden
      const shown = lists.get(at.list) || (await loadTracks(at.list));
      const wanted = shown[at.index];
      if (!wanted) {
        say('Dieser Titel ist nicht mehr da');
        return false;
      }
      const all = await whole(at.list, shown);
      const index = all[at.index]?.id === wanted.id ? at.index : all.findIndex((t) => t.id === wanted.id);
      const found = index >= 0;
      playTracks(found ? all : shown, found ? index : at.index, { shuffle: false, from: originFor(at.list, names.get(at.list)) });
      return true;
    } catch {
      say('Deine Musik ist gerade nicht erreichbar');
      return false;
    }
  }

  const find = async (includeItemTypes, searchTerm, limit) => (await jf('Items', { searchTerm, includeItemTypes, recursive: true, limit }))?.Items || [];

  // Der beste Treffer entscheidet, was spielt: ein Künstler mit seinen meistgehörten Titeln, ein Album, eine Playlist
  // oder die gefundenen Titel. focus: was die Sprachsuche verstanden hat ('artist' | 'album' | 'playlist' | 'song')
  async function hit(text, focus, by) {
    const want = (kind) => !focus || focus === kind;
    const none = Promise.resolve([]);
    const [artists, albums, playlists, songs] = await Promise.all([
      want('artist') ? find('MusicArtist', text, 20) : none,
      want('album') ? find('MusicAlbum', text, 20) : none,
      want('playlist') ? find('Playlist', text, 20) : none,
      want('song') ? find('Audio', text, 30) : none,
    ]);
    // „Titel von Künstler“: Treffer dieses Künstlers zuerst
    const from = (item) => [item.AlbumArtist, ...(item.Artists || [])].some((name) => foldText(name) === foldText(by));
    const sorted = (items) => (by ? [...items.filter(from), ...items.filter((item) => !from(item))] : items);
    const top = topResult(text, { artists, albums: sorted(albums), songs: sorted(songs), playlists });
    if (!top) return null;
    if (top.kind === 'song') {
      const rest = sorted(songs).filter((item) => item.Id !== top.item.Id);
      return { tracks: [top.item, ...rest].map(toTrack), from: { label: 'Suche', name: text } };
    }
    if (top.kind === 'artist') {
      const query = { artistIds: top.item.Id, includeItemTypes: 'Audio', recursive: true, sortBy: 'PlayCount,SortName', sortOrder: 'Descending', limit: LIMIT };
      const tracks = ((await jf('Items', query))?.Items || []).map(toTrack);
      return { tracks, from: { label: 'Künstler', name: top.item.Name || text } };
    }
    const list = `${top.kind}:${top.item.Id}`;
    return { tracks: await loadTracks(list, FULL[top.kind]), from: originFor(list, top.item.Name) };
  }

  // „Hey Google, spiel … auf MX Audio“. request: { query, focus, artist, album, title, playlist }; ohne Suchwort die
  // Lieblingssongs gemischt
  async function search(request) {
    if (!playTracks) {
      early = request || {};
      return false;
    }
    const { query = '', focus = '', artist = '', album = '', title = '', playlist = '' } = request || {};
    const text = String(query).trim();
    try {
      if (!text) {
        const tracks = await loadTracks('favorites', FULL.favorites);
        if (tracks.length) playTracks(tracks, 0, { shuffle: true, from: originFor('favorites') });
        else say('Du hast noch keine Lieblingssongs');
        return tracks.length > 0;
      }
      const named = { artist, album, song: title, playlist }[focus];
      let found = named ? await hit(named, focus, focus === 'artist' ? '' : artist) : null;
      if (!found?.tracks.length) found = await hit(text, '', '');
      // Der Künstler hat eigene Alben, aber keine Titel mit seiner Kennung: dann eben die Titel mit diesem Wort
      if (!found?.tracks.length) found = await hit(text, 'song', '');
      if (!found?.tracks.length) {
        say(`Nichts gefunden zu „${text}“`);
        return false;
      }
      playTracks(found.tracks, 0, { shuffle: false, from: found.from });
      return true;
    } catch {
      say(signedIn() ? 'Deine Musik ist gerade nicht erreichbar' : 'Melde dich in MX Audio auf dem Handy an');
      return false;
    }
  }

  function setPlayer(play) {
    playTracks = play;
    const request = early;
    early = null;
    if (play && request) search(request);
  }

  return { setPlayer, childrenOf, playId, search };
}
