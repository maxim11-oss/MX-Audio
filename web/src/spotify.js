import { api } from './api.js';
import { quiet } from './quiet.js';

// Spotify in MX Audio: Abfragen an Spotifys Web-API und der Player, der die Musik im eigenen Fenster
// abspielt (Web Playback SDK). Der Ton ist geschützt und läuft an Klangregler und Anzeige vorbei.

let cached = null;
let pending = null;
// Der Zugang gilt eine Stunde; der eingebaute Server stellt rechtzeitig einen neuen aus
export function token() {
  if (cached && cached.until > Date.now()) return Promise.resolve(cached.token);
  pending ??= api('/spotify/token')
    .then((data) => {
      cached = { token: data.token, until: Date.now() + (data.expiresIn - 60) * 1000 };
      return cached.token;
    })
    .finally(() => {
      pending = null;
    });
  return pending;
}

const fail = (message, status) => Object.assign(new Error(message), { status });
function describe(status) {
  if (status === 403) return 'Spotify erlaubt das für dieses Konto nicht.';
  if (status === 404) return 'Das gibt es bei Spotify nicht (mehr).';
  if (status === 429) return 'Spotify bremst gerade. Warte kurz und versuch es erneut.';
  return `Spotify meldet einen Fehler (${status}).`;
}

// Eine Abfrage an Spotifys Web-API; path ist der Teil nach /v1 oder die ganze Adresse einer Folgeseite
export async function sp(path, { method = 'GET', query, body } = {}) {
  const url = path.startsWith('https://') ? path : `https://api.spotify.com/v1${path}${query ? `?${new URLSearchParams(query)}` : ''}`;
  const send = async () => {
    const headers = { Authorization: `Bearer ${await token()}` };
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    try {
      return await fetch(url, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(20000) });
    } catch {
      throw fail(navigator.onLine === false ? 'Keine Verbindung zum Netzwerk.' : 'Spotify ist nicht erreichbar.', 0);
    }
  };
  let res = await send();
  if (res.status === 401) {
    cached = null;
    res = await send();
  }
  if (!res.ok) throw fail(describe(res.status), res.status);
  return res.json().catch(() => null);
}

// Alle Seiten einer Liste; onPage bekommt nach jeder Seite, was bisher da ist
export async function spAll(path, query, { max = 5000, onPage } = {}) {
  const items = [];
  let next = `https://api.spotify.com/v1${path}?${new URLSearchParams(query)}`;
  while (next && items.length < max) {
    const page = await sp(next);
    items.push(...(page?.items || []));
    onPage?.(items, page?.total ?? items.length);
    next = page?.next;
  }
  return items;
}

// Ein Spotify-Titel in der Form, die Listen und Player kennen: die Felder eines Jellyfin-Eintrags (Id, Name,
// Album) für die Titelliste und die des Players (id, name, artist …) in einem. imageId ist die Bildadresse.
export function toItem(track, album = track?.album) {
  if (!track?.uri || track.type !== 'track' || track.is_local) return null;
  const artist = (track.artists || []).map((a) => a.name).join(', ');
  return {
    spotify: true,
    Id: track.uri,
    Name: track.name,
    Album: album?.name || '',
    IndexNumber: track.track_number,
    ParentIndexNumber: track.disc_number,
    id: track.uri,
    name: track.name,
    artist,
    mainArtist: track.artists?.[0]?.name || '',
    album: album?.name || '',
    albumId: null,
    artistId: null,
    spotifyAlbum: album?.id || null,
    imageId: album?.images?.[0]?.url || null,
    durationMs: track.duration_ms || 0,
    favorite: false,
    hasLyrics: false,
    gainDb: null,
  };
}

// Welche Titel bei den Lieblingssongs liegen: trägt favorite nach, höchstens 40 je Abfrage
export async function markSaved(items) {
  const out = [...items];
  for (let i = 0; i < out.length; i += 40) {
    const part = out.slice(i, i + 40);
    const saved = await sp('/me/library/contains', { query: { uris: part.map((item) => item.id).join(',') } }).catch(() => null);
    if (!Array.isArray(saved)) break;
    saved.forEach((yes, n) => {
      if (yes) out[i + n] = { ...out[i + n], favorite: true };
    });
  }
  return out;
}
export const setSaved = (uri, saved) => sp('/me/library', { method: saved ? 'PUT' : 'DELETE', query: { uris: uri } });

const PROBLEMS = {
  initialization_error: 'Dieses Programm kann geschützte Musik nicht abspielen (Widevine fehlt).',
  authentication_error: 'Die Spotify-Anmeldung ist abgelaufen. Verbinde Spotify neu.',
  account_error: 'Spotify lässt die Wiedergabe nur mit Premium zu.',
  playback_error: 'Spotify konnte den Titel nicht abspielen.',
};

let player = null;
let device = null;
let connecting = null;
let volume = 1;
const listeners = new Set();
const emit = (event) => listeners.forEach((listener) => listener(event));
// Meldet jeden neuen Stand des Players ({ state }) und jeden Fehler ({ error })
export function onState(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function loadSdk() {
  return new Promise((resolve, reject) => {
    if (window.Spotify?.Player) return resolve();
    window.onSpotifyWebPlaybackSDKReady = resolve;
    const script = document.createElement('script');
    script.src = 'https://sdk.scdn.co/spotify-player.js';
    script.onerror = () => {
      script.remove();
      reject(new Error('Spotifys Player lässt sich nicht laden. Besteht eine Internetverbindung?'));
    };
    document.head.append(script);
  });
}

// Meldet MX Audio bei Spotify als Abspielgerät an; liefert dessen Kennung
function connect() {
  if (device) return Promise.resolve(device);
  connecting ??= (async () => {
    await loadSdk();
    const created = new window.Spotify.Player({
      name: 'MX Audio',
      volume,
      getOAuthToken: (give) => token().then(give, () => give('')),
    });
    const ready = new Promise((resolve, reject) => {
      created.addListener('ready', ({ device_id: id }) => {
        device = id;
        resolve(id);
      });
      created.addListener('not_ready', () => {
        device = null;
      });
      for (const kind of Object.keys(PROBLEMS)) {
        created.addListener(kind, () => {
          emit({ error: PROBLEMS[kind] });
          reject(new Error(PROBLEMS[kind]));
        });
      }
      setTimeout(() => reject(new Error('Spotifys Player meldet sich nicht.')), 20000);
    });
    // Scheitert schon das Verbinden, wartet niemand mehr auf diese Meldung
    ready.catch(() => {});
    created.addListener('player_state_changed', (state) => emit({ state }));
    player = created;
    try {
      if (!(await created.connect())) throw new Error('Spotifys Player lässt sich nicht verbinden.');
      return await ready;
    } catch (err) {
      created.disconnect();
      player = null;
      throw err;
    }
  })().finally(() => {
    connecting = null;
  });
  return connecting;
}

// Spielt einen Titel auf dem Gerät "MX Audio". Kurz nach dem Anmelden kennt Spotify das Gerät oft noch nicht
// (Fehler 404): dann ein paar Versuche mit wachsendem Abstand, zuletzt mit frisch angemeldetem Gerät.
let wanted = 0;
export async function play(uri, positionMs = 0) {
  const mine = ++wanted;
  const start = async () => sp('/me/player/play', { method: 'PUT', query: { device_id: await connect() }, body: { uris: [uri], position_ms: Math.max(0, Math.round(positionMs)) } });
  const waits = [800, 1500, 2500, 0];
  for (let attempt = 0; ; attempt++) {
    try {
      return await start();
    } catch (err) {
      // Inzwischen ist ein anderer Titel gewünscht: Dieser Versuch zählt nicht mehr
      if (mine !== wanted) return undefined;
      if (err.status === 403) throw fail(PROBLEMS.account_error, 403);
      if ((err.status !== 404 && err.status !== 502) || attempt >= waits.length) throw err.status === 404 ? fail('Spotify findet MX Audio nicht als Abspielgerät. Versuch es gleich noch einmal.', 404) : err;
      if (waits[attempt]) await new Promise((resolve) => setTimeout(resolve, waits[attempt]));
      else {
        player?.disconnect();
        player = null;
        device = null;
      }
      if (mine !== wanted) return undefined;
    }
  }
}

export const pause = () => player?.pause().catch(quiet('Spotify'));
export const resume = () => player?.resume().catch(quiet('Spotify'));
export const seek = (ms) => player?.seek(Math.max(0, Math.round(ms))).catch(quiet('Spotify'));
export function setVolume(value) {
  volume = value;
  player?.setVolume(value).catch(quiet('Spotify'));
}
// Nach dem Trennen des Kontos: Gerät abmelden und den Zugang vergessen
export function disconnect() {
  player?.disconnect();
  player = null;
  device = null;
  cached = null;
}
