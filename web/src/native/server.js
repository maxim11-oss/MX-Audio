// Der Server-Teil von MX Audio, wie er auf dem Handy läuft: dieselben Module aus server/, aber ohne eigenen
// HTTP-Server. Node-Bausteine ersetzt Vite durch die kleinen Gegenstücke in ./node (siehe vite.config.js);
// Anfragen ins Netz gehen über das native HTTP von Capacitor und kennen deshalb keine CORS-Grenzen.
import './polyfills.js';
import { Store } from '../../../server/store.js';
import { createMusic } from '../../../server/music.js';
import { createRequests } from '../../../server/requests.js';
import { createLastfm } from '../../../server/lastfm.js';
import { createPins } from '../../../server/pins.js';
import { createTaste } from '../../../server/taste.js';
import { accountList } from '../../../server/accountList.js';
import { createCredits } from '../../../server/credits.js';
import { createDna } from '../../../server/dna.js';
import { createSpotify } from '../../../server/spotify.js';
import { createWishlists } from '../../../server/wishlists.js';
import { createVideos } from '../../../server/videos.js';
import { createRelated } from '../../../server/related.js';
import { createDiscover } from '../../../server/discover.js';
import { createResponse } from './node/express.js';
import { DATA_DIR } from './files.js';
import { listStorage } from './listStorage.js';

const store = new Store(DATA_DIR);
const credits = createCredits(DATA_DIR);
// Gleiche Regel wie isTablet() in tablet.js (kürzere Bildschirmseite ab 600 px); hier ohne Import, weil tablet.js
// über api.js wieder hierher führt
const device = Math.min(window.screen.width, window.screen.height) >= 600 ? 'Tablet' : 'Handy';
const music = createMusic(store, '', credits, device, createDna(DATA_DIR, credits), { listStorage: listStorage() });
credits.start(music.library);
const requests = createRequests(store, { url: '', apiKey: '' }, music.social, music.library);
requests.start();
// Ohne openExternal melden Import und Wiedergabe, dass Spotify nur am PC geht
const spotify = createSpotify(store, null);
const lastfm = createLastfm(store, { suggestedUser: '', libraryArtists: music.libraryArtists, social: music.social });
const videos = createVideos(DATA_DIR);

const mounts = [
  ['/videos', videos.router],
  ['/related', createRelated(DATA_DIR).router],
  ['/discover', createDiscover(DATA_DIR, music).router],
  ['/music', music.router],
  ['/requests', requests.router],
  ['/lastfm', lastfm.router],
  ['/pins', createPins(music.social)],
  ['/taste', createTaste(music.social)],
  ['/library', accountList(music.social, 'library', 'items')],
  ['/import/lists', createWishlists(store, music.social).router],
  ['/import', spotify.router],
  ['/spotify', spotify.account],
];

// path wie bei fetch('/api' + path), also mit Abfrage, etwa /music/jf/Items?userId=me
export function handle(method, path, body) {
  return new Promise((resolve) => {
    const url = new URL(path, 'http://app');
    const res = createResponse(resolve);
    if (url.pathname === '/desktop') return res.json({ available: false });
    const mount = mounts.find(([prefix]) => url.pathname === prefix || url.pathname.startsWith(`${prefix}/`));
    if (!mount) return res.status(404).json({ error: 'Unbekannte Anfrage.' });
    const query = {};
    for (const [key, value] of url.searchParams) query[key] = key in query ? [].concat(query[key], value) : value;
    const req = {
      method,
      path: url.pathname.slice(mount[0].length) || '/',
      query,
      params: {},
      body: body === undefined ? undefined : JSON.parse(JSON.stringify(body)),
      headers: {},
    };
    mount[1].handle(req, res, (err) => {
      if (res.finished) return;
      if (err) {
        console.error(err);
        res.status(500).json({ error: 'In der App ist ein Fehler aufgetreten.' });
      } else res.status(404).json({ error: 'Unbekannte Anfrage.' });
    });
  });
}
