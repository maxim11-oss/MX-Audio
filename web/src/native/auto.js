import { registerPlugin } from '@capacitor/core';
import { jf } from '../api.js';
import { toTrack } from '../player/track.js';
import { createAutoLibrary } from './autoLibrary.js';
import { jellyfinSession } from './files.js';

// Android Auto (android/…/AutoBrowserService.java, AutoPlugin.java): liefert dem Auto die Bibliothek (autoLibrary.js),
// führt seine Befehle aus und spiegelt den laufenden Titel. Nur in der Android-App geladen (native/android.js).
//   startAuto({ run })   run(action, details) wie bei den Knöpfen der Benachrichtigung (mediaFocus.js)
//   setAutoPlayer(playTracks)   aus dem Player, für „diesen Titel abspielen“ und die Sprachsuche
//   autoNow(track, artwork)  autoState({ playing, hasTrack, position })

const Auto = registerPlugin('Auto');
const quiet = (promise) => promise?.catch?.(() => {});

const library = createAutoLibrary({ jf, toTrack, signedIn: () => Boolean(jellyfinSession()), say: (message) => quiet(Auto.say({ message })) });
export const setAutoPlayer = library.setPlayer;

export function startAuto({ run }) {
  const children = Auto.addListener('children', async ({ requestId, parentId }) => {
    const items = await library.childrenOf(parentId);
    quiet(Auto.children({ requestId, items }));
  });
  const command = Auto.addListener('command', ({ action, value, search, seekTime }) => {
    if (action === 'playFromMediaId') quiet(library.playId(value));
    else if (action === 'playFromSearch') quiet(library.search({ ...search, query: value }));
    else if (['play', 'pause', 'nexttrack', 'previoustrack', 'seekto'].includes(action)) run(action, { seekTime });
  });
  // War das Auto vor der App da, steht dort noch „Öffne MX Audio auf dem Handy“: jetzt neu fragen lassen
  quiet(Promise.all([children, command]).then(() => Auto.started()));
}

export function autoNow(text, artwork) {
  quiet(Auto.setNow({ ...text, artwork: artwork?.startsWith('data:') ? artwork : null }));
}

export function autoState({ playing, hasTrack, position }) {
  quiet(Auto.setState({ playing: Boolean(playing), hasTrack: Boolean(hasTrack), positionMs: Math.max(0, Math.round((position || 0) * 1000)) }));
}
