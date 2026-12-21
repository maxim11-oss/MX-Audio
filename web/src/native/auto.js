import { registerPlugin } from '@capacitor/core';
import { jf } from '../api.js';
import { toTrack } from '../player/track.js';
import { ROOT, folderEntries, holdsTracks, originFor, parseId, queryFor, trackEntries } from '../autoTree.js';

// Android Auto (android/…/AutoBrowserService.java, AutoPlugin.java): liefert dem Auto die Bibliothek, führt seine
// Befehle aus und spiegelt den laufenden Titel. Nur in der Android-App geladen (native/android.js).
//   startAuto({ run })   run(action, details) wie bei den Knöpfen der Benachrichtigung (mediaFocus.js)
//   setAutoPlayer(playTracks)   aus dem Player, für „diesen Titel abspielen“ und die Sprachsuche
//   autoNow(track, artwork)  autoState({ playing, hasTrack, position })

const Auto = registerPlugin('Auto');
const quiet = (promise) => promise?.catch?.(() => {});

let playTracks = null;
export const setAutoPlayer = (play) => {
  playTracks = play;
};

// Zuletzt gezeigte Listen mit ihren Titeln, damit ein Tipp genau diese Reihe spielt (Kennung → { tracks, name })
const lists = new Map();
const names = new Map(); // playlist:<id> / album:<id> → Name, für die Kopfzeile im Player

async function load(id) {
  const query = queryFor(id);
  if (!query) return [];
  const data = await jf(...query);
  return data?.Items || [];
}

async function childrenOf(parentId) {
  if (parentId === 'root') return ROOT;
  const at = parseId(parentId);
  if (!at) return [];
  const items = await load(parentId);
  if (at.kind === 'playlists' || at.kind === 'albums') {
    const kind = at.kind === 'playlists' ? 'playlist' : 'album';
    items.forEach((item) => names.set(`${kind}:${item.Id}`, item.Name || ''));
    return folderEntries(kind, items);
  }
  if (!holdsTracks(parentId)) return [];
  const tracks = items.filter((item) => item.Type === 'Audio' || item.MediaType === 'Audio').map(toTrack);
  lists.set(parentId, tracks);
  if (lists.size > 20) lists.delete(lists.keys().next().value);
  return trackEntries(parentId, tracks);
}

async function playFromId(mediaId) {
  const at = parseId(mediaId);
  if (at?.kind !== 'play' || !playTracks) return;
  // Nach einem Neustart der App kennt sie die Liste noch nicht: neu laden
  let tracks = lists.get(at.list);
  if (!tracks) {
    await childrenOf(at.list);
    tracks = lists.get(at.list) || [];
  }
  if (!tracks[at.index]) return;
  playTracks(tracks, at.index, { shuffle: false, from: originFor(at.list, names.get(at.list)) });
}

// „Hey Google, spiel … auf MX Audio“: die besten Treffer; ohne Suchwort die Lieblingssongs gemischt
async function playFromSearch(query) {
  if (!playTracks) return;
  const text = String(query || '').trim();
  if (!text) {
    const tracks = (await load('favorites')).map(toTrack);
    if (tracks.length) playTracks(tracks, 0, { shuffle: true, from: originFor('favorites') });
    return;
  }
  const data = await jf('Items', { searchTerm: text, includeItemTypes: 'Audio', recursive: true, limit: 30 });
  const tracks = (data?.Items || []).map(toTrack);
  if (tracks.length) playTracks(tracks, 0, { shuffle: false, from: { label: 'Suche', name: text } });
}

export function startAuto({ run }) {
  quiet(
    Auto.addListener('children', async ({ requestId, parentId }) => {
      const items = await childrenOf(parentId).catch(() => []);
      quiet(Auto.children({ requestId, items }));
    })
  );
  quiet(
    Auto.addListener('command', ({ action, value, seekTime }) => {
      if (action === 'playFromMediaId') quiet(playFromId(value));
      else if (action === 'playFromSearch') quiet(playFromSearch(value));
      else if (['play', 'pause', 'nexttrack', 'previoustrack', 'seekto'].includes(action)) run(action, { seekTime });
    })
  );
}

export function autoNow(text, artwork) {
  quiet(Auto.setNow({ ...text, artwork: artwork?.startsWith('data:') ? artwork : null }));
}

export function autoState({ playing, hasTrack, position }) {
  quiet(Auto.setState({ playing: Boolean(playing), hasTrack: Boolean(hasTrack), positionMs: Math.max(0, Math.round((position || 0) * 1000)) }));
}
